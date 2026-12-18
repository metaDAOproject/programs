use anchor_lang::prelude::*;
use futarchy::{Dao, PoolState, PRICE_SCALE};

use crate::MAX_BPS;

pub const SEED_OTC_SALE: &[u8] = b"otc_sale";

/// The current layout version of `OtcSale`. Goes up by one whenever the layout changes.
pub const OTC_SALE_VERSION: u16 = 0;

#[account]
#[derive(InitSpace)]
pub struct OtcSale {
    /// Layout version of this account. 0 for the layout below.
    pub version: u16,

    /// Escrowed the tokens. Raised USDC and returned tokens go to this address's token accounts.
    pub seller: Pubkey,
    /// The token being sold.
    pub base_mint: Pubkey,
    /// USDC.
    pub quote_mint: Pubkey,
    /// The futarchy DAO whose spot market prices the token.
    pub dao: Pubkey,
    /// May lock the price and set allocations.
    pub authority: Pubkey,
    /// Lets one seller run several sales of the same pair of mints.
    pub nonce: u64,
    /// PDA bump seed.
    pub pda_bump: u8,

    /// Fewest tokens sold that count as a success. Zero switches the limit off.
    pub min_base_amount: u64,
    /// Tokens in escrow, and the most that can be sold.
    pub max_base_amount: u64,
    /// Smallest raise that counts as a success. Zero switches the limit off.
    pub min_quote_amount: u64,
    /// How far above the TWAP the price must be. A negative value allows a price below the TWAP.
    pub min_premium_bps: i16,
    /// The lowest price that can be locked, whatever the TWAP says. Zero switches it off.
    pub min_price: u128,
    /// Shortest the TWAP window may run before a price can be locked.
    pub min_twap_window_seconds: u32,
    /// Longest the TWAP window may run. Past it with no price, the sale can be expired.
    pub max_twap_window_seconds: u32,
    /// How long funding stays open after the price is locked.
    pub funding_window_seconds: u32,
    /// Whether unsold tokens are burned. When false they go back to the seller.
    pub burn_unsold: bool,

    /// When the sale was initialized. The TWAP window opens here.
    pub created_at_timestamp: i64,
    /// The oracle reading taken at initialization.
    pub twap_start_aggregator: u128,

    /// The locked price. Zero until the price is locked.
    pub price: u128,
    /// When the price was locked. Zero until then. The funding window opens here.
    pub price_locked_at_timestamp: i64,
    /// The oracle reading taken at the price lock. Zero until then.
    pub twap_end_aggregator: u128,

    /// Sum of every allocation's `base_amount`.
    pub total_base_allocated: u64,
    /// Sum of every allocation's `quote_funded`.
    pub total_quote_funded: u64,
    /// Sum of the tokens every allocation has bought.
    pub total_base_sold: u64,
    /// How many allocation accounts the sale has.
    pub num_allocations: u32,
    /// Where the sale is in its lifecycle.
    pub state: SaleState,
    /// Whether the seller has been paid out.
    pub is_seller_settled: bool,
    /// Event sequence number, for indexers.
    pub seq_num: u64,
}

impl OtcSale {
    /// The average price over the TWAP window, which opened at initialization. `end_aggregator` is the oracle reading taken at `now`.
    pub fn twap(&self, end_aggregator: u128, now: i64) -> u128 {
        let window_seconds = (now - self.created_at_timestamp) as u128;

        end_aggregator.wrapping_sub(self.twap_start_aggregator) / window_seconds
    }

    /// The lowest price the TWAP allows: `twap` moved by `min_premium_bps`.
    pub fn twap_floor(&self, twap: u128) -> u128 {
        let premium_multiplier = (MAX_BPS as i32 + self.min_premium_bps as i32) as u128;

        twap * premium_multiplier / MAX_BPS as u128
    }

    /// When funding closes, which is known once the price is locked. Allocations and payments stop at this second, and the sale can be finalized from it.
    pub fn funding_deadline(&self) -> i64 {
        self.price_locked_at_timestamp + self.funding_window_seconds as i64
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Debug, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum SaleState {
    /// Tokens are in escrow and the TWAP window is running. No USDC is accepted.
    AwaitingPrice,
    /// The price is locked. Allocations can be set and paid until the funding deadline.
    Open,
    /// Both minimums were met. Recipients claim tokens.
    Succeeded,
    /// A minimum was missed, or no price was locked in time. Recipients are refunded.
    Failed,
}

/// Reads the running total of the DAO's spot oracle as of `now`. The time since the oracle's last update counts at its last observation.
pub fn read_oracle(dao: &Dao, now: i64) -> u128 {
    let oracle = match &dao.amm.state {
        PoolState::Spot { spot } | PoolState::Futarchy { spot, .. } => &spot.oracle,
    };

    let seconds_since_update = now.saturating_sub(oracle.last_updated_timestamp).max(0) as u128;

    oracle
        .aggregator
        .wrapping_add(oracle.last_observation.wrapping_mul(seconds_since_update))
}

/// The USDC owed for `base_amount` tokens at `price`, rounded up. `None` when it does not fit in a `u64`.
pub fn quote_owed(base_amount: u64, price: u128) -> Option<u64> {
    let quote_amount = (base_amount as u128)
        .checked_mul(price)?
        .div_ceil(PRICE_SCALE);

    u64::try_from(quote_amount).ok()
}

/// The tokens `quote_funded` USDC has bought at `price`, rounded down and never more than `base_amount`. `price` must be above zero, which it is once it is locked.
pub fn base_bought(base_amount: u64, quote_funded: u64, price: u128) -> u64 {
    let base_paid_for = quote_funded as u128 * PRICE_SCALE / price;

    base_paid_for.min(base_amount as u128) as u64
}
