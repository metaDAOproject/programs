use anchor_lang::prelude::*;
use futarchy::Dao;

use crate::{
    error::OtcSaleError,
    events::{CommonFields, PriceLockedEvent},
    state::{quote_owed, read_oracle, OtcSale, SaleState, OTC_SALE_VERSION, SEED_OTC_SALE},
};

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct LockPriceArgs {
    pub price: u128,
}

#[event_cpi]
#[derive(Accounts)]
pub struct LockPrice<'info> {
    pub authority: Signer<'info>,

    #[account(
        mut,
        constraint = otc_sale.version == OTC_SALE_VERSION @ OtcSaleError::InvalidSaleVersion,
        has_one = authority @ OtcSaleError::InvalidAuthority,
        has_one = dao @ OtcSaleError::InvalidDao,
        seeds = [
            SEED_OTC_SALE,
            otc_sale.seller.as_ref(),
            otc_sale.base_mint.as_ref(),
            otc_sale.quote_mint.as_ref(),
            otc_sale.nonce.to_le_bytes().as_ref(),
        ],
        bump = otc_sale.pda_bump,
    )]
    pub otc_sale: Box<Account<'info, OtcSale>>,

    /// The futarchy DAO whose spot market prices the token.
    pub dao: Box<Account<'info, Dao>>,
}

impl LockPrice<'_> {
    pub fn validate(&self, args: &LockPriceArgs) -> Result<()> {
        let otc_sale = &self.otc_sale;
        let now = Clock::get()?.unix_timestamp;

        require!(
            otc_sale.state == SaleState::AwaitingPrice,
            OtcSaleError::SaleNotAwaitingPrice
        );

        let window_seconds = now - otc_sale.created_at_timestamp;
        require_gte!(
            window_seconds,
            otc_sale.min_twap_window_seconds as i64,
            OtcSaleError::MinTwapWindowNotPassed
        );
        require_gte!(
            otc_sale.max_twap_window_seconds as i64,
            window_seconds,
            OtcSaleError::MaxTwapWindowPassed
        );

        require_gt!(args.price, 0, OtcSaleError::ZeroPrice);

        let twap = otc_sale.twap(read_oracle(&self.dao, now), now);
        require_gte!(
            args.price,
            otc_sale.twap_floor(twap),
            OtcSaleError::PriceBelowTwapFloor
        );
        require_gte!(
            args.price,
            otc_sale.min_price,
            OtcSaleError::PriceBelowMinPrice
        );

        // Selling the whole escrow at this price must reach the smallest raise.
        let max_quote_amount =
            quote_owed(otc_sale.max_base_amount, args.price).ok_or(OtcSaleError::PriceTooHigh)?;
        require_gte!(
            max_quote_amount,
            otc_sale.min_quote_amount,
            OtcSaleError::MinQuoteAmountUnreachable
        );

        Ok(())
    }

    pub fn handle(ctx: Context<Self>, args: LockPriceArgs) -> Result<()> {
        let clock = Clock::get()?;
        let otc_sale = &mut ctx.accounts.otc_sale;

        let twap_end_aggregator = read_oracle(&ctx.accounts.dao, clock.unix_timestamp);
        let twap = otc_sale.twap(twap_end_aggregator, clock.unix_timestamp);

        otc_sale.price = args.price;
        otc_sale.price_locked_at_timestamp = clock.unix_timestamp;
        otc_sale.twap_end_aggregator = twap_end_aggregator;
        otc_sale.state = SaleState::Open;

        otc_sale.seq_num += 1;

        emit_cpi!(PriceLockedEvent {
            common: CommonFields::new(&clock, otc_sale.seq_num),
            otc_sale: otc_sale.key(),
            price: args.price,
            twap,
            twap_end_aggregator,
        });

        Ok(())
    }
}
