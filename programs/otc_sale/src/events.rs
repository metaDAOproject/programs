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
