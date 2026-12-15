use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{self, Mint, Token, TokenAccount, Transfer},
};

use crate::{
    error::OtcSaleError,
    events::{AllocationRefundedEvent, CommonFields},
    state::{
        Allocation, OtcSale, SaleState, ALLOCATION_VERSION, OTC_SALE_VERSION, SEED_ALLOCATION,
        SEED_OTC_SALE,
    },
};

#[event_cpi]
#[derive(Accounts)]
pub struct Refund<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,

    #[account(
        mut,
        constraint = otc_sale.version == OTC_SALE_VERSION @ OtcSaleError::InvalidSaleVersion,
        has_one = quote_mint @ OtcSaleError::InvalidQuoteMint,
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
        has_one = recipient @ OtcSaleError::InvalidRecipient,
        seeds = [SEED_ALLOCATION, otc_sale.key().as_ref(), allocation.recipient.as_ref()],
        bump = allocation.pda_bump,
    )]
    pub allocation: Box<Account<'info, Allocation>>,

    /// CHECK: The wallet the allocation is for. It receives the USDC and does not sign.
    pub recipient: UncheckedAccount<'info>,

    pub quote_mint: Box<Account<'info, Mint>>,

    #[account(
        mut,
        associated_token::mint = quote_mint,
        associated_token::authority = otc_sale,
    )]
    pub quote_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        init_if_needed,
        payer = payer,
        associated_token::mint = quote_mint,
        associated_token::authority = recipient,
    )]
    pub recipient_quote_account: Box<Account<'info, TokenAccount>>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

impl Refund<'_> {
    pub fn validate(&self) -> Result<()> {
        require!(
            self.otc_sale.state == SaleState::Failed,
            OtcSaleError::SaleNotFailed
        );
        require!(
            !self.allocation.is_settled,
            OtcSaleError::AllocationAlreadySettled
        );

        Ok(())
    }

    pub fn handle(ctx: Context<Self>) -> Result<()> {
        let clock = Clock::get()?;
        let otc_sale = &mut ctx.accounts.otc_sale;
        let allocation = &mut ctx.accounts.allocation;

        // An allocation that was never paid into gets nothing back, and is settled all the same.
        let quote_refunded = allocation.quote_funded;

        allocation.is_settled = true;

        let signer_seeds: &[&[&[u8]]] = &[&[
            SEED_OTC_SALE,
            otc_sale.seller.as_ref(),
            otc_sale.base_mint.as_ref(),
            otc_sale.quote_mint.as_ref(),
            &otc_sale.nonce.to_le_bytes(),
            &[otc_sale.pda_bump],
        ]];

        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.quote_vault.to_account_info(),
                    to: ctx.accounts.recipient_quote_account.to_account_info(),
                    authority: otc_sale.to_account_info(),
                },
                signer_seeds,
            ),
            quote_refunded,
        )?;

        otc_sale.seq_num += 1;

        emit_cpi!(AllocationRefundedEvent {
            common: CommonFields::new(&clock, otc_sale.seq_num),
            otc_sale: otc_sale.key(),
            allocation: allocation.key(),
            recipient: allocation.recipient,
            quote_amount: quote_refunded,
        });

        Ok(())
    }
}
