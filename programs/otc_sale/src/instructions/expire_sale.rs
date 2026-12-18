use anchor_lang::prelude::*;

use crate::{
    error::OtcSaleError,
    events::{CommonFields, SaleExpiredEvent},
    state::{OtcSale, SaleState, OTC_SALE_VERSION, SEED_OTC_SALE},
};

#[event_cpi]
#[derive(Accounts)]
pub struct ExpireSale<'info> {
    #[account(
        mut,
        constraint = otc_sale.version == OTC_SALE_VERSION @ OtcSaleError::InvalidSaleVersion,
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
}

impl ExpireSale<'_> {
    pub fn validate(&self) -> Result<()> {
        let otc_sale = &self.otc_sale;
        let now = Clock::get()?.unix_timestamp;

        require!(
            otc_sale.state == SaleState::AwaitingPrice,
            OtcSaleError::SaleNotAwaitingPrice
        );

        let window_seconds = now - otc_sale.created_at_timestamp;
        require_gt!(
            window_seconds,
            otc_sale.max_twap_window_seconds as i64,
            OtcSaleError::MaxTwapWindowNotPassed
        );

        Ok(())
    }

    pub fn handle(ctx: Context<Self>) -> Result<()> {
        let clock = Clock::get()?;
        let otc_sale = &mut ctx.accounts.otc_sale;

        otc_sale.state = SaleState::Failed;

        otc_sale.seq_num += 1;

        emit_cpi!(SaleExpiredEvent {
            common: CommonFields::new(&clock, otc_sale.seq_num),
            otc_sale: otc_sale.key(),
        });

        Ok(())
    }
}
