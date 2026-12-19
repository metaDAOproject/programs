use anchor_lang::prelude::*;

use crate::{OracleReader, RewardFunction, UnlockTerms, WindowUsage, WithdrawalLimits};

/// Common fields included in all events for consistent metadata.
#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct CommonFields {
    pub slot: u64,
    pub unix_timestamp: i64,
    pub performance_package_seq_num: u64,
}

/// Emitted by: `initialize_performance_package`
#[event]
pub struct PerformancePackageCreatedEvent {
    pub common: CommonFields,
    pub performance_package: Pubkey,
    pub mint: Pubkey,
    pub mint_governor: Pubkey,
    pub authority: Pubkey,
    pub recipient: Pubkey,
    pub create_key: Pubkey,
    pub pda_bump: u8,
    pub oracle_reader: OracleReader,
    pub reward_function: RewardFunction,
    pub min_unlock_timestamp: i64,
    pub pp_created_at_timestamp: i64,
    /// The limits the package starts under; `None` when it is created uncapped
    pub withdrawal_limits: Option<WithdrawalLimits>,
}

/// Emitted by: `start_unlock`
#[event]
pub struct UnlockStartedEvent {
    pub common: CommonFields,
    pub performance_package: Pubkey,
    pub start_time: i64,
    pub start_oracle_value: u128,
    pub pp_created_at_timestamp: i64,
}

/// Emitted by: `complete_unlock`
#[event]
pub struct UnlockCompletedEvent {
    pub common: CommonFields,
    pub performance_package: Pubkey,
    pub oracle_value: u128,
    pub recipient: Pubkey,
    /// Tokens this unlock added; they are minted when the recipient withdraws
    pub amount_unlocked: u64,
    /// Cumulative after this unlock
    pub total_rewards_unlocked: u64,
    pub pp_created_at_timestamp: i64,
}

/// Present on a withdrawal that ran under active limits
#[derive(AnchorSerialize, AnchorDeserialize, Debug, Clone, Copy)]
pub struct CappedWithdrawal {
    /// The price the withdrawal was valued at: the higher of the spot pool's observation and its reserve price
    pub price: u128,
    /// `amount` valued at that price, in quote atoms
    pub quote_value: u64,
    /// Window usage after this withdrawal
    pub usage: WindowUsage,
}

/// Emitted by: `withdraw_tokens`
#[event]
pub struct TokensWithdrawnEvent {
    pub common: CommonFields,
    pub performance_package: Pubkey,
    pub recipient: Pubkey,
    pub amount: u64,
    /// `None` when no limits were active
    pub capped: Option<CappedWithdrawal>,
    pub pp_created_at_timestamp: i64,
}

/// Emitted by: `withdraw_via_sell`
#[event]
pub struct TokensSoldEvent {
    pub common: CommonFields,
    pub performance_package: Pubkey,
    pub recipient: Pubkey,
    pub amount: u64,
    /// Quote atoms the sale paid into the recipient's quote account
    pub quote_received: u64,
    pub min_quote_out: u64,
    /// Window usage after this sale; `None` when no limits were active
    pub capped: Option<WindowUsage>,
    pub pp_created_at_timestamp: i64,
}

/// Emitted by: `change_authority`
#[event]
pub struct AuthorityChangedEvent {
    pub common: CommonFields,
    pub performance_package: Pubkey,
    pub old_authority: Pubkey,
    pub new_authority: Pubkey,
    pub pp_created_at_timestamp: i64,
}

/// Emitted by: `propose_change`
#[event]
pub struct ChangeProposedEvent {
    pub common: CommonFields,
    pub performance_package: Pubkey,
    pub change_request: Pubkey,
    pub proposer: Pubkey,
    pub pda_nonce: u32,
    pub new_recipient: Option<Pubkey>,
    pub new_oracle_reader: Option<OracleReader>,
    pub new_reward_function: Option<RewardFunction>,
    /// `PerformancePackage.created_at_timestamp` as stamped onto the ChangeRequest
    pub pp_created_at_timestamp: i64,
    /// The proposed cliff and withdrawal limits; `None` when the request leaves them alone
    pub new_unlock_terms: Option<UnlockTerms>,
}

/// Emitted by: `execute_change`
#[event]
pub struct ChangeExecutedEvent {
    pub common: CommonFields,
    pub performance_package: Pubkey,
    pub executed_by: Pubkey,
    pub new_recipient: Option<Pubkey>,
    pub new_oracle_reader: Option<OracleReader>,
    pub new_reward_function: Option<RewardFunction>,
    /// The ChangeRequest PDA that was executed (and closed) by this instruction
    pub change_request: Pubkey,
    pub pp_created_at_timestamp: i64,
    /// The cliff and withdrawal limits that were applied; `None` when the request left them alone
    pub new_unlock_terms: Option<UnlockTerms>,
}

/// Emitted by: `close_performance_package`
#[event]
pub struct PerformancePackageClosedEvent {
    pub common: CommonFields,
    pub performance_package: Pubkey,
    /// Final cumulative amount paid, including `amount_minted`
    pub total_rewards_paid_out: u64,
    pub pp_created_at_timestamp: i64,
    /// Tokens the close minted to the recipient: everything unlocked that had not been withdrawn, or nothing when the mint has no authority
    pub amount_minted: u64,
    /// Unlocked tokens the close left unpaid because the mint has no authority and can never mint again
    pub amount_unpaid: u64,
}
