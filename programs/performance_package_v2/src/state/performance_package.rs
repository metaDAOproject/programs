use anchor_lang::prelude::*;
use futarchy::state::{Dao, PoolState};

use crate::{PerformancePackageError, MAX_MIN_DURATION, MAX_TRANCHES};

/// Lifecycle state for the performance package.
#[derive(AnchorSerialize, AnchorDeserialize, Debug, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum PackageStatus {
    /// Ready to start (or waiting for min_unlock_timestamp)
    Locked,
    /// Unlock in progress, waiting for min_duration
    Unlocking,
}

/// Oracle reader that knows how to read from an external oracle account.
/// Extracts a `value: u128` for reward calculations.
#[derive(AnchorSerialize, AnchorDeserialize, Debug, Clone, PartialEq, Eq, InitSpace)]
pub enum OracleReader {
    /// Reads current timestamp from Clock::get()
    /// No state needed - just reads current time on demand
    Time,
    /// Reads accumulator from Futarchy AMM, computes TWAP
    /// Two snapshots: start (on start_unlock) and end (on complete_unlock)
    /// TWAP = (end_value - start_value) / (end_time - start_time)
    FutarchyTwap {
        /// The Futarchy DAO account to read (contains embedded AMM)
        amm: Pubkey,
        /// Minimum seconds between start and end
        min_duration: u32,
        /// Start snapshot (recorded on start_unlock)
        start_value: u128,
        start_time: i64,
        /// End snapshot (recorded on complete_unlock)
        end_value: u128,
        end_time: i64,
    },
}

/// Reads the effective aggregator value from a Futarchy DAO account.
/// Extrapolates the aggregator to the current timestamp using the last observation.
fn read_futarchy_aggregator(
    remaining_accounts: &[AccountInfo],
    expected_amm: &Pubkey,
) -> Result<(u128, i64)> {
    // Get the DAO account from remaining_accounts
    let dao_account = remaining_accounts
        .first()
        .ok_or(PerformancePackageError::OracleMissingAccount)?;

    // Verify the account key matches the configured amm
    require_keys_eq!(
        dao_account.key(),
        *expected_amm,
        PerformancePackageError::OracleInvalidAccount
    );

    // Deserialize the Dao account
    let dao_data = dao_account.try_borrow_data()?;
    let dao = Dao::try_deserialize(&mut &dao_data[..])
        .map_err(|_| PerformancePackageError::OracleParseError)?;

    // Read the spot oracle
    let oracle = match &dao.amm.state {
        PoolState::Spot { spot } | PoolState::Futarchy { spot, .. } => &spot.oracle,
    };

    // Ensure the oracle's start delay has passed before reading the aggregator.
    // During the delay period, the aggregator stays at zero while the observation
    // tracks price changes. Reading it during or right after the delay would
    // produce an artificially low effective aggregator, distorting the TWAP.
    let clock = Clock::get()?;
    let twap_start_timestamp = oracle.created_at_timestamp + oracle.start_delay_seconds as i64;
    require_gte!(
        clock.unix_timestamp,
        twap_start_timestamp,
        PerformancePackageError::OracleInvalidState
    );
    // Ensure at least one update_twap has occurred after the start delay.
    // Without this, the aggregator is still zero and the effective_aggregator
    // projection below would include phantom accumulation over the start delay
    // period (time_since_update measured from creation, not from first real update).
    require_gte!(
        oracle.last_updated_timestamp,
        twap_start_timestamp,
        PerformancePackageError::OracleInvalidState
    );
    let time_since_update = clock
        .unix_timestamp
        .saturating_sub(oracle.last_updated_timestamp) as u128;
    let effective_aggregator = oracle
        .aggregator
        .wrapping_add(oracle.last_observation.wrapping_mul(time_since_update));

    Ok((effective_aggregator, clock.unix_timestamp))
}

impl OracleReader {
    /// Validates the oracle reader configuration.
    pub fn validate(&self) -> Result<()> {
        match self {
            &OracleReader::Time => {
                // Time oracle has no configuration to validate
                Ok(())
            }
            &OracleReader::FutarchyTwap { min_duration, .. } => {
                // min_duration must be > 0 to avoid division by zero in TWAP calculation
                require_gt!(
                    min_duration,
                    0,
                    PerformancePackageError::InvalidVestingSchedule
                );
                require_gte!(
                    MAX_MIN_DURATION,
                    min_duration,
                    PerformancePackageError::MinDurationTooLarge
                );
                Ok(())
            }
        }
    }

    /// Records the start snapshot when unlock begins.
    /// For Time oracle, this is a no-op since it just reads current time on demand.
    /// For FutarchyTwap, reads the accumulator from the Dao's spot pool oracle.
    pub fn record_start(&mut self, remaining_accounts: &[AccountInfo]) -> Result<()> {
        match self {
            OracleReader::Time => {
                // No-op for Time oracle - just reads current time on demand
                Ok(())
            }
            OracleReader::FutarchyTwap {
                amm,
                start_value,
                start_time,
                ..
            } => {
                let (effective_aggregator, timestamp) =
                    read_futarchy_aggregator(remaining_accounts, amm)?;
                *start_value = effective_aggregator;
                *start_time = timestamp;
                Ok(())
            }
        }
    }

    /// Returns the start snapshot recorded by `record_start`.
    /// 0 for `Time` (no snapshot); `start_value` for `FutarchyTwap`.
    pub fn start_snapshot(&self) -> u128 {
        match self {
            OracleReader::Time => 0,
            OracleReader::FutarchyTwap { start_value, .. } => *start_value,
        }
    }

    /// Records the end snapshot when unlock completes.
    /// For Time oracle, this is a no-op since it just reads current time on demand.
    /// For FutarchyTwap, reads the accumulator from the Dao's spot pool oracle.
    pub fn record_end(&mut self, remaining_accounts: &[AccountInfo]) -> Result<()> {
        match self {
            OracleReader::Time => {
                // No-op for Time oracle - just reads current time on demand
                Ok(())
            }
            OracleReader::FutarchyTwap {
                amm,
                end_value,
                end_time,
                ..
            } => {
                let (effective_aggregator, timestamp) =
                    read_futarchy_aggregator(remaining_accounts, amm)?;
                *end_value = effective_aggregator;
                *end_time = timestamp;

                Ok(())
            }
        }
    }

    /// Checks if the minimum duration has passed and unlock can be completed.
    /// For Time oracle, always returns true (no min_duration concept).
    /// For FutarchyTwap, checks if min_duration seconds have passed since start_time.
    pub fn can_end(&self) -> bool {
        match self {
            OracleReader::Time => true,
            OracleReader::FutarchyTwap {
                min_duration,
                start_time,
                ..
            } => {
                // record_start() has not been called yet
                if *start_time == 0 {
                    return false;
                }
                let clock = Clock::get();
                match clock {
                    Ok(clock) => {
                        let elapsed = clock.unix_timestamp.saturating_sub(*start_time);
                        elapsed >= *min_duration as i64
                    }
                    Err(_) => false,
                }
            }
        }
    }

    /// Computes the oracle value for reward calculation.
    /// For Time oracle, returns the current unix timestamp.
    /// For FutarchyTwap, returns the TWAP = (end_value - start_value) / (end_time - start_time).
    pub fn compute_value(&self) -> Result<u128> {
        match self {
            OracleReader::Time => {
                let clock = Clock::get()?;

                Ok(clock.unix_timestamp as u128)
            }
            OracleReader::FutarchyTwap {
                start_value,
                start_time,
                end_value,
                end_time,
                ..
            } => {
                let time_delta = end_time - start_time;

                // Ensure time_delta > 0 to avoid division by zero
                require_gt!(time_delta, 0, PerformancePackageError::OracleInvalidState);

                // Calculate TWAP: (end_value - start_value) / time_delta
                // Note: end_value should always be >= start_value since aggregator is cumulative
                // If end_value < start_value, the aggregator wrapped - rare but possible
                // wrapping_sub ensures we get the correct difference despite wrapping
                let value_delta = end_value.wrapping_sub(*start_value);

                let twap = value_delta / time_delta as u128;

                Ok(twap)
            }
        }
    }

    /// Resets the oracle state for the next unlock cycle.
    /// For Time oracle, this is a no-op (no state to reset).
    /// For FutarchyTwap, clears the start and end snapshots.
    pub fn reset(&mut self) {
        match self {
            OracleReader::Time => {}
            OracleReader::FutarchyTwap {
                start_value,
                start_time,
                end_value,
                end_time,
                ..
            } => {
                *start_value = 0;
                *start_time = 0;
                *end_value = 0;
                *end_time = 0;
            }
        }
    }

    /// The futarchy Dao this reader prices from; `None` for `Time`.
    pub fn futarchy_dao(&self) -> Option<Pubkey> {
        match self {
            OracleReader::Time => None,
            OracleReader::FutarchyTwap { amm, .. } => Some(*amm),
        }
    }
}

impl RewardFunction {
    /// Validates the reward function configuration.
    pub fn validate(&self) -> Result<()> {
        match self {
            RewardFunction::CliffLinear {
                cliff_value,
                end_value,
                cliff_amount,
                total_amount,
            } => {
                // end_value must be greater than or equal to cliff_value
                require_gte!(
                    end_value,
                    cliff_value,
                    PerformancePackageError::InvalidVestingSchedule
                );

                // total_amount must be greater than or equal to cliff_amount
                require_gte!(
                    total_amount,
                    cliff_amount,
                    PerformancePackageError::InvalidVestingSchedule
                );
            }
            RewardFunction::Threshold { tranches } => {
                // Must have at least one tranche
                require!(
                    !tranches.is_empty(),
                    PerformancePackageError::InvalidTranches
                );

                // Tranches must be sorted by threshold ascending
                // and cumulative_amount must be non-decreasing
                for window in tranches.windows(2) {
                    let prev = &window[0];
                    let curr = &window[1];
                    require_gt!(
                        curr.threshold,
                        prev.threshold,
                        PerformancePackageError::InvalidTranches
                    );
                    require_gte!(
                        curr.cumulative_amount,
                        prev.cumulative_amount,
                        PerformancePackageError::InvalidTranches
                    );
                }
            }
        }
        Ok(())
    }

    /// Calculates the cumulative rewards earned for a given oracle value.
    /// Returns total tokens deserved so far (cumulative, not incremental).
    pub fn calculate(&self, value: u128) -> Result<u64> {
        match self {
            &RewardFunction::CliffLinear {
                cliff_value,
                end_value,
                cliff_amount,
                total_amount,
            } => {
                // Before cliff: 0 rewards
                if value < cliff_value {
                    return Ok(0);
                }

                // At or after end: full rewards
                if value >= end_value {
                    return Ok(total_amount);
                }

                // Between cliff and end: cliff_amount + linear_portion
                // linear_portion = (value - cliff_value) * (total_amount - cliff_amount) / (end_value - cliff_value)

                // Value progress is zero if value is less than cliff_value
                let value_progress = value.saturating_sub(cliff_value);
                let value_range = end_value - cliff_value;

                // If there's no linear range, it's only a cliff
                if value_range == 0 {
                    return Ok(cliff_amount);
                }

                let linear_amount = (total_amount - cliff_amount) as u128;

                // Calculate: cliff_amount + (value_progress * linear_amount / value_range)
                let linear_portion = u64::try_from(value_progress * linear_amount / value_range)
                    .map_err(|_| PerformancePackageError::RewardCalculationOverflow)?;

                let result = cliff_amount + linear_portion;

                Ok(result)
            }
            RewardFunction::Threshold { tranches } => {
                // Find the highest threshold that value meets
                let mut cumulative = 0u64;
                for tranche in tranches.iter() {
                    if value >= tranche.threshold {
                        cumulative = tranche.cumulative_amount;
                    } else {
                        break;
                    }
                }
                Ok(cumulative)
            }
        }
    }
}

/// A threshold tranche for step-based rewards.
#[derive(AnchorSerialize, AnchorDeserialize, Debug, Clone, PartialEq, Eq, InitSpace)]
pub struct ThresholdTranche {
    /// Oracle value threshold
    pub threshold: u128,
    /// Total tokens at this tranche (cumulative, not incremental)
    pub cumulative_amount: u64,
}

/// Reward function that calculates cumulative rewards from oracle values.
/// Returns total tokens deserved so far (not incremental).
#[derive(AnchorSerialize, AnchorDeserialize, Debug, Clone, PartialEq, Eq, InitSpace)]
pub enum RewardFunction {
    /// Cliff + Linear: cliff_amount at cliff_value, then linear accrual to total_amount at end_value
    /// Works with any oracle value (e.g., time, price, or other metrics)
    /// For no-cliff behavior, set cliff_amount = 0
    CliffLinear {
        cliff_value: u128,
        end_value: u128,
        cliff_amount: u64,
        /// Total amount including cliff
        total_amount: u64,
    },
    /// Threshold-based tranches (similar to v1)
    /// Each tranche: if value >= threshold, cumulative reward = amount
    Threshold {
        /// Must be sorted by threshold ascending
        #[max_len(MAX_TRANCHES)]
        tranches: Vec<ThresholdTranche>,
    },
}

/// The main account representing a performance package.
/// Acts as the `authorized_minter` in mint_governor.
/// Seeds: `["performance_package", create_key]`
#[account]
#[derive(InitSpace, Debug)]
pub struct PerformancePackage {
    /// Token mint controlled by mint_governor
    pub mint: Pubkey,
    /// MintGovernor account
    pub mint_governor: Pubkey,
    /// MintAuthority PDA for this PP
    pub mint_authority: Pubkey,

    /// Usually the DAO multisig vault - can modify PP
    pub authority: Pubkey,
    /// Usually the team multisig - receives minted tokens
    pub recipient: Pubkey,

    /// Stores start/end snapshots for oracle calculations
    pub oracle_reader: OracleReader,
    /// How to calculate rewards
    pub reward_function: RewardFunction,

    /// Locked or Unlocking state
    pub status: PackageStatus,
    /// Can't start unlock before this time
    pub min_unlock_timestamp: i64,
    /// Timestamp when this PP was created; used to invalidate stale ChangeRequests
    pub created_at_timestamp: i64,

    /// Cumulative tokens minted to the recipient by withdrawals and the close payout
    pub total_rewards_paid_out: u64,
    /// Event sequence number
    pub seq_num: u64,

    /// Used for PDA derivation
    pub create_key: Pubkey,
    /// PDA bump
    pub bump: u8,

    /// Cumulative tokens unlocked by complete_unlock; withdrawals mint against it
    pub total_rewards_unlocked: u64,
    /// `None` means uncapped, and so do expired limits
    pub withdrawal_policy: Option<WithdrawalPolicy>,
}

impl PerformancePackage {
    /// Account size since 0.7.1 (634 bytes)
    pub const SIZE: usize = 8 + Self::INIT_SPACE;
    /// Account size before 0.7.1 (564 bytes)
    pub const OLD_SIZE: usize = 8 + OldPerformancePackage::INIT_SPACE;

    /// Ensure the package has been resized to the current layout.
    pub fn assert_migrated(info: &AccountInfo) -> Result<()> {
        require_eq!(
            info.data_len(),
            Self::SIZE,
            PerformancePackageError::AccountNotMigrated
        );
        Ok(())
    }

    /// Tokens that have unlocked but have not yet been minted to the recipient.
    pub fn withdrawable(&self) -> Result<u64> {
        let withdrawable = self
            .total_rewards_unlocked
            .checked_sub(self.total_rewards_paid_out)
            .ok_or(PerformancePackageError::InvariantViolated)?;
        Ok(withdrawable)
    }

    /// The policy whose limits are still in force at `now`, if any.
    pub fn active_policy(&mut self, now: i64) -> Option<&mut WithdrawalPolicy> {
        self.withdrawal_policy
            .as_mut()
            .filter(|policy| now < policy.limits.end_timestamp)
    }

    /// Replace the withdrawal policy as a whole. `None` removes it.
    pub fn replace_withdrawal_policy(&mut self, limits: Option<LimitsParams>, now: i64) {
        let current = self.active_policy(now).map(|policy| {
            // Roll policy window to ensure we're using the correct window
            policy.roll_if_new_window(now);
            *policy
        });

        self.withdrawal_policy = limits.map(|new_limits| match current {
            // If the window size is the same, keep the same window and usage
            Some(current) if current.limits.window_seconds == new_limits.window_seconds => {
                WithdrawalPolicy {
                    limits: new_limits.into_limits(current.limits.start_timestamp),
                    usage: current.usage,
                }
            }
            // If the window size is different, start a new window NOW and keep the current usage
            Some(current) => WithdrawalPolicy {
                limits: new_limits.into_limits(now),
                usage: WindowUsage {
                    window_index: 0,
                    ..current.usage
                },
            },
            None => WithdrawalPolicy::new(new_limits.into_limits(now)),
        });
    }
}

/// The 0.7.0 layout, decoded by the resize before an account is migrated
#[derive(AnchorSerialize, AnchorDeserialize, InitSpace)]
pub struct OldPerformancePackage {
    pub mint: Pubkey,
    pub mint_governor: Pubkey,
    pub mint_authority: Pubkey,
    pub authority: Pubkey,
    pub recipient: Pubkey,
    pub oracle_reader: OracleReader,
    pub reward_function: RewardFunction,
    pub status: PackageStatus,
    pub min_unlock_timestamp: i64,
    pub created_at_timestamp: i64,
    pub total_rewards_paid_out: u64,
    pub seq_num: u64,
    pub create_key: Pubkey,
    pub bump: u8,
}

/// The agreed limits together with the usage they are enforced against
#[derive(AnchorSerialize, AnchorDeserialize, Debug, Clone, Copy, PartialEq, Eq, InitSpace)]
pub struct WithdrawalPolicy {
    pub limits: WithdrawalLimits,
    pub usage: WindowUsage,
}

impl WithdrawalPolicy {
    /// Fresh limits with nothing withdrawn yet
    pub fn new(limits: WithdrawalLimits) -> Self {
        Self {
            limits,
            usage: WindowUsage::default(),
        }
    }

    /// Reset the counters if `now` falls in a later window than the last withdrawal.
    pub fn roll_if_new_window(&mut self, now: i64) {
        let window_index = (now - self.limits.start_timestamp) / self.limits.window_seconds as i64;

        if window_index != self.usage.window_index {
            self.usage = WindowUsage {
                window_index,
                tokens_used: 0,
                quote_used: 0,
            };
        }
    }

    /// Ensure `amount` more base tokens fit under the window's token cap.
    pub fn assert_tokens_fit(&self, amount: u64) -> Result<()> {
        let tokens_used = self
            .usage
            .tokens_used
            .checked_add(amount)
            .ok_or(PerformancePackageError::TokenWindowLimitExceeded)?;

        require_gte!(
            self.limits.max_tokens_per_window,
            tokens_used,
            PerformancePackageError::TokenWindowLimitExceeded
        );

        Ok(())
    }

    /// Ensure `quote_value` more quote atoms fit under the window's quote cap.
    pub fn assert_quote_fits(&self, quote_value: u64) -> Result<()> {
        let quote_used = self
            .usage
            .quote_used
            .checked_add(quote_value)
            .ok_or(PerformancePackageError::QuoteWindowLimitExceeded)?;

        require_gte!(
            self.limits.max_quote_per_window,
            quote_used,
            PerformancePackageError::QuoteWindowLimitExceeded
        );

        Ok(())
    }

    /// Count a withdrawal that passed both cap checks against the window.
    pub fn record_withdrawal(&mut self, amount: u64, quote_value: u64) {
        self.usage.tokens_used += amount;
        self.usage.quote_used += quote_value;
    }
}

/// Usage in the window the last withdrawal fell in
#[derive(
    AnchorSerialize, AnchorDeserialize, Debug, Clone, Copy, PartialEq, Eq, InitSpace, Default,
)]
pub struct WindowUsage {
    /// `(now - limits.start_timestamp) / limits.window_seconds` at the last withdrawal
    pub window_index: i64,
    pub tokens_used: u64,
    pub quote_used: u64,
}

#[derive(AnchorSerialize, AnchorDeserialize, Debug, Clone, Copy, PartialEq, Eq, InitSpace)]
pub struct WithdrawalLimits {
    /// Anchor for window boundaries; set by the program when limits take effect or `window_seconds` changes
    pub start_timestamp: i64,
    /// Caps apply while `now < end_timestamp`
    pub end_timestamp: i64,
    /// Duration of the window in seconds
    pub window_seconds: u32,
    /// Max base tokens withdrawn per window
    pub max_tokens_per_window: u64,
    /// Max quote value withdrawn per window, in quote atoms
    pub max_quote_per_window: u64,
    /// Which withdrawal routes the recipient may use while the caps are active
    pub withdrawal_mode: WithdrawalMode,
}

#[derive(AnchorSerialize, AnchorDeserialize, Debug, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum WithdrawalMode {
    Tokens,
    Sell,
    Both,
}

impl WithdrawalMode {
    pub fn allows_tokens(&self) -> bool {
        matches!(self, WithdrawalMode::Tokens | WithdrawalMode::Both)
    }

    pub fn allows_sell(&self) -> bool {
        matches!(self, WithdrawalMode::Sell | WithdrawalMode::Both)
    }
}

/// What the two parties agree on; the program supplies `start_timestamp`
#[derive(AnchorSerialize, AnchorDeserialize, Debug, Clone, Copy, PartialEq, Eq, InitSpace)]
pub struct LimitsParams {
    pub end_timestamp: i64,
    pub window_seconds: u32,
    pub max_tokens_per_window: u64,
    pub max_quote_per_window: u64,
    pub withdrawal_mode: WithdrawalMode,
}

impl LimitsParams {
    /// Ensure the caps are non-zero, the end is ahead of `now`, and the window is at least one second.
    pub fn validate(&self, now: i64) -> Result<()> {
        require_gt!(
            self.max_tokens_per_window,
            0,
            PerformancePackageError::InvalidWithdrawalLimits
        );
        require_gt!(
            self.max_quote_per_window,
            0,
            PerformancePackageError::InvalidWithdrawalLimits
        );
        require_gt!(
            self.end_timestamp,
            now,
            PerformancePackageError::InvalidWithdrawalLimits
        );
        require_gte!(
            self.window_seconds,
            1,
            PerformancePackageError::InvalidWithdrawalLimits
        );

        Ok(())
    }

    /// Anchor the window boundaries at `start_timestamp`.
    pub fn into_limits(self, start_timestamp: i64) -> WithdrawalLimits {
        WithdrawalLimits {
            start_timestamp,
            end_timestamp: self.end_timestamp,
            window_seconds: self.window_seconds,
            max_tokens_per_window: self.max_tokens_per_window,
            max_quote_per_window: self.max_quote_per_window,
            withdrawal_mode: self.withdrawal_mode,
        }
    }
}
