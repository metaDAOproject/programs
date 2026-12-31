use crate::{ChangeType, WindowUsage};
use anchor_lang::prelude::*;

#[derive(AnchorSerialize, AnchorDeserialize)]
pub struct CommonFields {
    pub slot: u64,
    pub unix_timestamp: i64,
    pub performance_package_seq_num: u64,
}

impl CommonFields {
    pub fn new(clock: &Clock, performance_package_seq_num: u64) -> Self {
        Self {
            slot: clock.slot,
            unix_timestamp: clock.unix_timestamp,
            performance_package_seq_num,
        }
    }
}

#[event]
pub struct PerformancePackageInitialized {
    pub common: CommonFields,
    pub performance_package: Pubkey,
    // TODO: see CU gain of not including this
    // pub performance_package_data: PerformancePackage,
}

#[event]
pub struct UnlockStarted {
    pub common: CommonFields,
    pub performance_package: Pubkey,
    pub start_aggregator: u128,
    pub start_timestamp: i64,
}

#[event]
pub struct UnlockCompleted {
    pub common: CommonFields,
    pub performance_package: Pubkey,
    pub token_amount: u64,
    pub recipient: Pubkey,
    pub twap_price: u128,
}

#[event]
pub struct AdminUnlockCompleted {
    pub common: CommonFields,
    pub performance_package: Pubkey,
    pub admin: Pubkey,
    pub recipient: Pubkey,
    /// Price supplied by the admin, in the same units as tranche thresholds.
    pub price: u128,
    /// Newly unlocked tokens, excluding any previously unlocked tranches.
    pub token_amount: u64,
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

#[event]
pub struct TokensWithdrawn {
    pub common: CommonFields,
    pub performance_package: Pubkey,
    pub recipient: Pubkey,
    pub amount: u64,
    /// `None` when no limits were active
    pub capped: Option<CappedWithdrawal>,
}

#[event]
pub struct TokensSold {
    pub common: CommonFields,
    pub performance_package: Pubkey,
    pub recipient: Pubkey,
    pub amount: u64,
    pub quote_received: u64,
    pub min_quote_out: u64,
    /// Window usage after this sale; `None` when no limits were active
    pub capped: Option<WindowUsage>,
}

#[event]
pub struct ChangeProposed {
    pub common: CommonFields,
    pub locker: Pubkey,
    pub change_request: Pubkey,
    pub proposer: Pubkey,
    pub change_type: ChangeType,
}

#[event]
pub struct ChangeExecuted {
    pub common: CommonFields,
    pub performance_package: Pubkey,
    pub change_request: Pubkey,
    pub executor: Pubkey,
    pub change_type: ChangeType,
}

#[event]
pub struct PerformancePackageAuthorityChanged {
    pub common: CommonFields,
    pub locker: Pubkey,
    pub old_authority: Pubkey,
    pub new_authority: Pubkey,
}
