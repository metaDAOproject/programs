use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{self, Burn, Mint, Token, TokenAccount, Transfer},
};

use crate::{
    error::OtcSaleError,
    events::{CommonFields, SellerSettledEvent},
    state::{OtcSale, SaleState, OTC_SALE_VERSION, SEED_OTC_SALE},
};

#[event_cpi]
#[derive(Accounts)]
pub struct SettleSeller<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,

    #[account(
        mut,
        constraint = otc_sale.version == OTC_SALE_VERSION @ OtcSaleError::InvalidSaleVersion,
        has_one = seller @ OtcSaleError::InvalidSeller,
        has_one = base_mint @ OtcSaleError::InvalidBaseMint,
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

    /// CHECK: The wallet that escrowed the tokens. It receives the USDC and the unsold tokens and does not sign.
    pub seller: UncheckedAccount<'info>,

    /// Writable because burning unsold tokens lowers its supply.
    #[account(mut)]
    pub base_mint: Box<Account<'info, Mint>>,

    pub quote_mint: Box<Account<'info, Mint>>,

    #[account(
        mut,
        associated_token::mint = base_mint,
        associated_token::authority = otc_sale,
    )]
    pub base_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        associated_token::mint = quote_mint,
        associated_token::authority = otc_sale,
    )]
    pub quote_vault: Box<Account<'info, TokenAccount>>,

    /// Receives the unsold tokens. Left out when the sale burns them.
    #[account(
        init_if_needed,
        payer = payer,
        associated_token::mint = base_mint,
        associated_token::authority = seller,
    )]
    pub seller_base_account: Option<Box<Account<'info, TokenAccount>>>,

    #[account(
        init_if_needed,
        payer = payer,
        associated_token::mint = quote_mint,
        associated_token::authority = seller,
    )]
    pub seller_quote_account: Box<Account<'info, TokenAccount>>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

impl SettleSeller<'_> {
    pub fn validate(&self) -> Result<()> {
        let otc_sale = &self.otc_sale;

        require!(
            otc_sale.state == SaleState::Succeeded || otc_sale.state == SaleState::Failed,
            OtcSaleError::SaleNotFinal
        );
        require!(
            !otc_sale.is_seller_settled,
            OtcSaleError::SellerAlreadySettled
        );

        if otc_sale.burn_unsold {
            require!(
                self.seller_base_account.is_none(),
                OtcSaleError::UnexpectedSellerBaseAccount
            );
        } else {
            require!(
                self.seller_base_account.is_some(),
                OtcSaleError::MissingSellerBaseAccount
            );
        }

        Ok(())
    }

    pub fn handle(ctx: Context<Self>) -> Result<()> {
        let clock = Clock::get()?;
        let otc_sale = &mut ctx.accounts.otc_sale;

        let (base_unsold, quote_raised) = match otc_sale.state {
            SaleState::Succeeded => (
                otc_sale.max_base_amount - otc_sale.total_base_sold,
                otc_sale.total_quote_funded,
            ),
            // Nothing was sold: the whole escrow is unsold, and the USDC in the vault is there for the refunds.
            SaleState::Failed => (otc_sale.max_base_amount, 0),
            // `validate` has already rejected every other state.
            _ => return err!(OtcSaleError::SaleNotFinal),
        };

        otc_sale.is_seller_settled = true;

        let signer_seeds: &[&[&[u8]]] = &[&[
            SEED_OTC_SALE,
            otc_sale.seller.as_ref(),
            otc_sale.base_mint.as_ref(),
            otc_sale.quote_mint.as_ref(),
            &otc_sale.nonce.to_le_bytes(),
            &[otc_sale.pda_bump],
        ]];

        let (base_returned, base_burned) = if otc_sale.burn_unsold {
            token::burn(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.to_account_info(),
                    Burn {
                        mint: ctx.accounts.base_mint.to_account_info(),
                        from: ctx.accounts.base_vault.to_account_info(),
                        authority: otc_sale.to_account_info(),
                    },
                    signer_seeds,
                ),
                base_unsold,
            )?;

            (0, base_unsold)
        } else {
            // `validate` has checked that the account was passed.
            let seller_base_account = ctx.accounts.seller_base_account.as_ref().unwrap();

            token::transfer(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.to_account_info(),
                    Transfer {
                        from: ctx.accounts.base_vault.to_account_info(),
                        to: seller_base_account.to_account_info(),
                        authority: otc_sale.to_account_info(),
                    },
                    signer_seeds,
                ),
                base_unsold,
            )?;

            (base_unsold, 0)
        };

        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.quote_vault.to_account_info(),
                    to: ctx.accounts.seller_quote_account.to_account_info(),
                    authority: otc_sale.to_account_info(),
                },
                signer_seeds,
            ),
            quote_raised,
        )?;

        otc_sale.seq_num += 1;

        emit_cpi!(SellerSettledEvent {
            common: CommonFields::new(&clock, otc_sale.seq_num),
            otc_sale: otc_sale.key(),
            seller: otc_sale.seller,
            base_returned,
            base_burned,
            quote_amount: quote_raised,
        });

        Ok(())
    }
}
