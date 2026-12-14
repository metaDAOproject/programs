use anchor_lang::prelude::*;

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
