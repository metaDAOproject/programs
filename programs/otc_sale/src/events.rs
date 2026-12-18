use anchor_lang::prelude::*;

use crate::state::SaleState;

#[derive(AnchorSerialize, AnchorDeserialize)]
pub struct CommonFields {
    pub slot: u64,
    pub unix_timestamp: i64,
    pub otc_sale_seq_num: u64,
}

impl CommonFields {
    pub fn new(clock: &Clock, otc_sale_seq_num: u64) -> Self {
        Self {
            slot: clock.slot,
            unix_timestamp: clock.unix_timestamp,
            otc_sale_seq_num,
        }
    }
}

#[event]
pub struct SaleInitializedEvent {
    pub common: CommonFields,
    pub otc_sale: Pubkey,
    pub seller: Pubkey,
    pub authority: Pubkey,
    pub dao: Pubkey,
    pub base_mint: Pubkey,
    pub quote_mint: Pubkey,
    pub nonce: u64,
    pub min_base_amount: u64,
    pub max_base_amount: u64,
    pub min_quote_amount: u64,
    pub min_premium_bps: i16,
    pub min_price: u128,
    pub min_twap_window_seconds: u32,
    pub max_twap_window_seconds: u32,
    pub funding_window_seconds: u32,
    pub burn_unsold: bool,
    pub twap_start_aggregator: u128,
    pub pda_bump: u8,
}

#[event]
pub struct PriceLockedEvent {
    pub common: CommonFields,
    pub otc_sale: Pubkey,
    pub price: u128,
    pub twap: u128,
    pub twap_end_aggregator: u128,
}

#[event]
pub struct SaleExpiredEvent {
    pub common: CommonFields,
    pub otc_sale: Pubkey,
}

#[event]
pub struct AllocationSetEvent {
    pub common: CommonFields,
    pub otc_sale: Pubkey,
    pub allocation: Pubkey,
    pub recipient: Pubkey,
    pub base_amount: u64,
    pub total_base_allocated: u64,
    pub total_base_sold: u64,
    pub num_allocations: u32,
    pub pda_bump: u8,
}

#[event]
pub struct AllocationFundedEvent {
    pub common: CommonFields,
    pub otc_sale: Pubkey,
    pub allocation: Pubkey,
    pub recipient: Pubkey,
    pub funder: Pubkey,
    pub quote_amount: u64,
    pub quote_funded: u64,
    pub total_quote_funded: u64,
    pub total_base_sold: u64,
}

#[event]
pub struct SaleFinalizedEvent {
    pub common: CommonFields,
    pub otc_sale: Pubkey,
    pub state: SaleState,
    pub total_base_sold: u64,
    pub total_quote_funded: u64,
}

#[event]
pub struct AllocationClaimedEvent {
    pub common: CommonFields,
    pub otc_sale: Pubkey,
    pub allocation: Pubkey,
    pub recipient: Pubkey,
    pub base_amount: u64,
}

#[event]
pub struct AllocationRefundedEvent {
    pub common: CommonFields,
    pub otc_sale: Pubkey,
    pub allocation: Pubkey,
    pub recipient: Pubkey,
    pub quote_amount: u64,
}

#[event]
pub struct SellerSettledEvent {
    pub common: CommonFields,
    pub otc_sale: Pubkey,
    pub seller: Pubkey,
    pub base_returned: u64,
    pub base_burned: u64,
    pub quote_amount: u64,
}
