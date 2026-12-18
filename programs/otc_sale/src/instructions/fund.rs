use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::{
    error::OtcSaleError,
    events::{AllocationFundedEvent, CommonFields},
    state::{
        base_bought, quote_owed, Allocation, OtcSale, SaleState, ALLOCATION_VERSION,
        OTC_SALE_VERSION, SEED_ALLOCATION, SEED_OTC_SALE,
    },
};

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct FundArgs {
    pub quote_amount: u64,
}

#[event_cpi]
#[derive(Accounts)]
pub struct Fund<'info> {
    pub funder: Signer<'info>,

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

    #[account(
        mut,
        constraint = allocation.version == ALLOCATION_VERSION @ OtcSaleError::InvalidAllocationVersion,
        seeds = [SEED_ALLOCATION, otc_sale.key().as_ref(), allocation.recipient.as_ref()],
        bump = allocation.pda_bump,
    )]
    pub allocation: Box<Account<'info, Allocation>>,

    #[account(
        mut,
        associated_token::mint = otc_sale.quote_mint,
        associated_token::authority = otc_sale,
    )]
    pub quote_vault: Box<Account<'info, TokenAccount>>,

    #[account(mut, token::mint = otc_sale.quote_mint, token::authority = funder)]
    pub funder_quote_account: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

impl Fund<'_> {
    pub fn validate(&self, args: &FundArgs) -> Result<()> {
        let otc_sale = &self.otc_sale;
        let allocation = &self.allocation;
        let now = Clock::get()?.unix_timestamp;

        require!(otc_sale.state == SaleState::Open, OtcSaleError::SaleNotOpen);
        require_gt!(
            otc_sale.funding_deadline(),
            now,
            OtcSaleError::FundingDeadlineReached
        );

        require_gt!(args.quote_amount, 0, OtcSaleError::ZeroQuoteAmount);

        // An allocation is never larger than the escrow, and the cost of the whole escrow fits in a u64.
        let quote_still_owed =
            quote_owed(allocation.base_amount, otc_sale.price).unwrap() - allocation.quote_funded;
        require_gte!(
            quote_still_owed,
            args.quote_amount,
            OtcSaleError::QuoteAmountAboveOwed
        );

        Ok(())
    }

    pub fn handle(ctx: Context<Self>, args: FundArgs) -> Result<()> {
        let clock = Clock::get()?;

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.funder_quote_account.to_account_info(),
                    to: ctx.accounts.quote_vault.to_account_info(),
                    authority: ctx.accounts.funder.to_account_info(),
                },
            ),
            args.quote_amount,
        )?;

        let otc_sale = &mut ctx.accounts.otc_sale;
        let allocation = &mut ctx.accounts.allocation;

        let base_bought_before = base_bought(
            allocation.base_amount,
            allocation.quote_funded,
            otc_sale.price,
        );

        allocation.quote_funded += args.quote_amount;
        otc_sale.total_quote_funded += args.quote_amount;

        let base_bought_after = base_bought(
            allocation.base_amount,
            allocation.quote_funded,
            otc_sale.price,
        );
        otc_sale.total_base_sold =
            otc_sale.total_base_sold - base_bought_before + base_bought_after;

        otc_sale.seq_num += 1;

        emit_cpi!(AllocationFundedEvent {
            common: CommonFields::new(&clock, otc_sale.seq_num),
            otc_sale: otc_sale.key(),
            allocation: allocation.key(),
            recipient: allocation.recipient,
            funder: ctx.accounts.funder.key(),
            quote_amount: args.quote_amount,
            quote_funded: allocation.quote_funded,
            total_quote_funded: otc_sale.total_quote_funded,
            total_base_sold: otc_sale.total_base_sold,
        });

        Ok(())
    }
}
