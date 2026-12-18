use anchor_lang::prelude::*;

use crate::{
    error::OtcSaleError,
    events::{CommonFields, SaleFinalizedEvent},
    state::{OtcSale, SaleState, OTC_SALE_VERSION, SEED_OTC_SALE},
};

#[event_cpi]
#[derive(Accounts)]
pub struct FinalizeSale<'info> {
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

impl FinalizeSale<'_> {
    pub fn validate(&self) -> Result<()> {
        let otc_sale = &self.otc_sale;
        let now = Clock::get()?.unix_timestamp;

        require!(otc_sale.state == SaleState::Open, OtcSaleError::SaleNotOpen);
        require_gte!(
            now,
            otc_sale.funding_deadline(),
            OtcSaleError::FundingDeadlineNotReached
        );

        Ok(())
    }

    pub fn handle(ctx: Context<Self>) -> Result<()> {
        let clock = Clock::get()?;
        let otc_sale = &mut ctx.accounts.otc_sale;

        let are_minimums_met = otc_sale.total_base_sold >= otc_sale.min_base_amount
            && otc_sale.total_quote_funded >= otc_sale.min_quote_amount;

        otc_sale.state = if are_minimums_met {
            SaleState::Succeeded
        } else {
            SaleState::Failed
        };

        otc_sale.seq_num += 1;

        emit_cpi!(SaleFinalizedEvent {
            common: CommonFields::new(&clock, otc_sale.seq_num),
            otc_sale: otc_sale.key(),
            state: otc_sale.state,
            total_base_sold: otc_sale.total_base_sold,
            total_quote_funded: otc_sale.total_quote_funded,
        });

        Ok(())
    }
}
