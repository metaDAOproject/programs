use anchor_lang::prelude::*;

use super::{LimitsParams, OracleReader, RewardFunction};
use crate::PerformancePackageError;

/// Temporary account for two-party approval flow.
/// Seeds: `["change_request", performance_package, proposer, pda_nonce.to_le_bytes()]`
#[account]
#[derive(InitSpace, Debug)]
pub struct ChangeRequest {
    /// The performance package this change applies to
    pub performance_package: Pubkey,
    /// The proposer's pubkey at proposal time
    pub proposer: Pubkey,
    /// PP's created_at_timestamp at proposal time; used to detect stale CRs after close/recreate
    pub pp_created_at_timestamp: i64,
    /// When the change was proposed
    pub proposed_at: i64,
    /// For unique PDA derivation (allows multiple concurrent proposals)
    pub pda_nonce: u32,
    pub bump: u8,

    /// New recipient address (if changing)
    pub new_recipient: Option<Pubkey>,
    /// New oracle configuration (if changing)
    pub new_oracle_reader: Option<OracleReader>,
    /// New reward function (if changing)
    pub new_reward_function: Option<RewardFunction>,
    /// New cliff and withdrawal limits (if changing); `limits: None` leaves the package uncapped
    pub new_unlock_terms: Option<UnlockTerms>,
}

impl ChangeRequest {
    /// Account size since 0.7.1 (497 bytes)
    pub const SIZE: usize = 8 + Self::INIT_SPACE;
    /// Account size before 0.7.1 (458 bytes)
    pub const OLD_SIZE: usize = 8 + OldChangeRequest::INIT_SPACE;

    /// Ensure the change request has been resized to the current layout.
    pub fn assert_migrated(info: &AccountInfo) -> Result<()> {
        require_eq!(
            info.data_len(),
            Self::SIZE,
            PerformancePackageError::AccountNotMigrated
        );
        Ok(())
    }
}

/// The unlock cliff and the withdrawal limits, which change together
#[derive(AnchorSerialize, AnchorDeserialize, Debug, Clone, Copy, PartialEq, Eq, InitSpace)]
pub struct UnlockTerms {
    /// Can't start unlock before this time
    pub min_unlock_timestamp: i64,
    /// `None` leaves the package uncapped
    pub limits: Option<LimitsParams>,
}

/// The 0.7.0 layout, decoded by the resize before an account is migrated
#[derive(AnchorSerialize, AnchorDeserialize, InitSpace)]
pub struct OldChangeRequest {
    pub performance_package: Pubkey,
    pub proposer: Pubkey,
    pub pp_created_at_timestamp: i64,
    pub proposed_at: i64,
    pub pda_nonce: u32,
    pub bump: u8,
    pub new_recipient: Option<Pubkey>,
    pub new_oracle_reader: Option<OracleReader>,
    pub new_reward_function: Option<RewardFunction>,
}
