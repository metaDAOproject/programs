use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{self, Mint, Token, TokenAccount, Transfer},
};
use futarchy::Dao;

use crate::{
    error::OtcSaleError,
    events::{CommonFields, SaleInitializedEvent},
    state::{read_oracle, OtcSale, SaleState, OTC_SALE_VERSION, SEED_OTC_SALE},
    usdc_mint, MAX_BPS, MAX_FUNDING_WINDOW_SECONDS, MAX_TWAP_WINDOW_SECONDS,
    MIN_TWAP_WINDOW_SECONDS,
};

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct InitializeSaleArgs {
    pub nonce: u64,
    pub authority: Pubkey,
    pub min_base_amount: u64,
    pub max_base_amount: u64,
    pub min_quote_amount: u64,
    pub min_premium_bps: i16,
    pub min_price: u128,
    pub min_twap_window_seconds: u32,
    pub max_twap_window_seconds: u32,
    pub funding_window_seconds: u32,
    pub burn_unsold: bool,
}

#[event_cpi]
#[derive(Accounts)]
#[instruction(args: InitializeSaleArgs)]
pub struct InitializeSale<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,

    pub seller: Signer<'info>,

    pub base_mint: Box<Account<'info, Mint>>,

    #[account(address = usdc_mint::id() @ OtcSaleError::InvalidQuoteMint)]
    pub quote_mint: Box<Account<'info, Mint>>,

    /// The futarchy DAO whose spot market prices the token.
    #[account(
        has_one = base_mint @ OtcSaleError::DaoMintMismatch,
        has_one = quote_mint @ OtcSaleError::DaoMintMismatch,
    )]
    pub dao: Box<Account<'info, Dao>>,

    #[account(mut, token::mint = base_mint, token::authority = seller)]
    pub seller_base_account: Box<Account<'info, TokenAccount>>,

    #[account(
        init,
        payer = payer,
        space = 8 + OtcSale::INIT_SPACE,
        seeds = [
            SEED_OTC_SALE,
            seller.key().as_ref(),
            base_mint.key().as_ref(),
            quote_mint.key().as_ref(),
            args.nonce.to_le_bytes().as_ref(),
        ],
        bump
    )]
    pub otc_sale: Box<Account<'info, OtcSale>>,

    #[account(
        init_if_needed,
        payer = payer,
        associated_token::mint = base_mint,
        associated_token::authority = otc_sale,
    )]
    pub base_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        init_if_needed,
        payer = payer,
        associated_token::mint = quote_mint,
        associated_token::authority = otc_sale,
    )]
    pub quote_vault: Box<Account<'info, TokenAccount>>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

impl InitializeSale<'_> {
    pub fn validate(&self, args: &InitializeSaleArgs) -> Result<()> {
        require_gt!(args.max_base_amount, 0, OtcSaleError::ZeroMaxBaseAmount);
        require_gte!(
            args.max_base_amount,
            args.min_base_amount,
            OtcSaleError::MinBaseAmountAboveMax
        );

        require_gte!(
            args.min_premium_bps,
            -MAX_BPS,
            OtcSaleError::MinPremiumTooLow
        );

        require_gte!(
            args.min_twap_window_seconds,
            MIN_TWAP_WINDOW_SECONDS,
            OtcSaleError::MinTwapWindowTooShort
        );
        require_gt!(
            args.max_twap_window_seconds,
            args.min_twap_window_seconds,
            OtcSaleError::MaxTwapWindowNotAboveMin
        );
        require_gte!(
            MAX_TWAP_WINDOW_SECONDS,
            args.max_twap_window_seconds,
            OtcSaleError::MaxTwapWindowTooLong
        );

        require_gt!(
            args.funding_window_seconds,
            0,
            OtcSaleError::ZeroFundingWindow
        );
        require_gte!(
            MAX_FUNDING_WINDOW_SECONDS,
            args.funding_window_seconds,
            OtcSaleError::FundingWindowTooLong
        );

        Ok(())
    }

    pub fn handle(ctx: Context<Self>, args: InitializeSaleArgs) -> Result<()> {
        let clock = Clock::get()?;

        let twap_start_aggregator = read_oracle(&ctx.accounts.dao, clock.unix_timestamp);

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.seller_base_account.to_account_info(),
                    to: ctx.accounts.base_vault.to_account_info(),
                    authority: ctx.accounts.seller.to_account_info(),
                },
            ),
            args.max_base_amount,
        )?;

        ctx.accounts.otc_sale.set_inner(OtcSale {
            version: OTC_SALE_VERSION,
            seller: ctx.accounts.seller.key(),
            base_mint: ctx.accounts.base_mint.key(),
            quote_mint: ctx.accounts.quote_mint.key(),
            dao: ctx.accounts.dao.key(),
            authority: args.authority,
            nonce: args.nonce,
            pda_bump: ctx.bumps.otc_sale,
            min_base_amount: args.min_base_amount,
            max_base_amount: args.max_base_amount,
            min_quote_amount: args.min_quote_amount,
            min_premium_bps: args.min_premium_bps,
            min_price: args.min_price,
            min_twap_window_seconds: args.min_twap_window_seconds,
            max_twap_window_seconds: args.max_twap_window_seconds,
            funding_window_seconds: args.funding_window_seconds,
            burn_unsold: args.burn_unsold,
            created_at_timestamp: clock.unix_timestamp,
            twap_start_aggregator,
            price: 0,
            price_locked_at_timestamp: 0,
            twap_end_aggregator: 0,
            total_base_allocated: 0,
            total_quote_funded: 0,
            total_base_sold: 0,
            num_allocations: 0,
            state: SaleState::AwaitingPrice,
            is_seller_settled: false,
            seq_num: 0,
        });

        emit_cpi!(SaleInitializedEvent {
            common: CommonFields::new(&clock, ctx.accounts.otc_sale.seq_num),
            otc_sale: ctx.accounts.otc_sale.key(),
            seller: ctx.accounts.seller.key(),
            authority: args.authority,
            dao: ctx.accounts.dao.key(),
            base_mint: ctx.accounts.base_mint.key(),
            quote_mint: ctx.accounts.quote_mint.key(),
            nonce: args.nonce,
            min_base_amount: args.min_base_amount,
            max_base_amount: args.max_base_amount,
            min_quote_amount: args.min_quote_amount,
            min_premium_bps: args.min_premium_bps,
            min_price: args.min_price,
            min_twap_window_seconds: args.min_twap_window_seconds,
            max_twap_window_seconds: args.max_twap_window_seconds,
            funding_window_seconds: args.funding_window_seconds,
            burn_unsold: args.burn_unsold,
            twap_start_aggregator,
            pda_bump: ctx.bumps.otc_sale,
        });

        Ok(())
    }
}
