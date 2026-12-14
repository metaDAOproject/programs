use anchor_lang::prelude::*;

pub const SEED_ALLOCATION: &[u8] = b"allocation";

/// The current layout version of `Allocation`. Goes up by one whenever the layout changes.
pub const ALLOCATION_VERSION: u16 = 0;

#[account]
#[derive(InitSpace)]
pub struct Allocation {
    /// Layout version of this account. 0 for the layout below.
    pub version: u16,

    /// The sale this allocation belongs to.
    pub otc_sale: Pubkey,
    /// The wallet that receives the tokens after a success, or the USDC back after a failure.
    pub recipient: Pubkey,
    /// Tokens the recipient may buy.
    pub base_amount: u64,
    /// USDC paid so far, by anyone.
    pub quote_funded: u64,
    /// Whether the tokens were claimed or the USDC refunded.
    pub is_settled: bool,
    /// PDA bump seed.
    pub pda_bump: u8,
}

impl Allocation {
    /// Whether the account was created by the instruction now running. A new account is all zeroes until its fields are written, and an allocation that already exists always names its sale.
    pub fn is_new(&self) -> bool {
        self.otc_sale == Pubkey::default()
    }
}
