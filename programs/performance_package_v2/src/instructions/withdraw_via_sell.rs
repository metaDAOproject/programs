use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{Mint, Token, TokenAccount},
};
use futarchy::{
    cpi::{accounts::SpotSwap, spot_swap},
    program::Futarchy,
    Dao, SpotSwapParams, SwapType,
};
use mint_governor::{
    cpi::{accounts::MintTokens, mint_tokens},
    program::MintGovernor as MintGovernorProgram,
    state::{MintAuthority, MintGovernor},
    MintTokensArgs,
};

use crate::{
    quote_value_at_price, valuation_price, CommonFields, PerformancePackage,
    PerformancePackageError, TokensSoldEvent, PERFORMANCE_PACKAGE_SEED,
};

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct WithdrawViaSellArgs {
    pub amount: u64,
    /// The fewest quote atoms the sale may pay the recipient
    pub min_quote_out: u64,
}

#[event_cpi]
#[derive(Accounts)]
pub struct WithdrawViaSell<'info> {
    #[account(
        mut,
        seeds = [PERFORMANCE_PACKAGE_SEED, performance_package.create_key.as_ref()],
        bump = performance_package.bump,
        has_one = recipient @ PerformancePackageError::Unauthorized,
        has_one = mint,
        has_one = mint_governor @ PerformancePackageError::InvalidMintGovernor,
        has_one = mint_authority @ PerformancePackageError::InvalidMintAuthority
    )]
    pub performance_package: Box<Account<'info, PerformancePackage>>,

    /// The futarchy Dao named by the package's oracle reader; its spot pool buys the tokens
    #[account(
        mut,
        constraint = performance_package.oracle_reader.futarchy_dao() == Some(dao.key()) @ PerformancePackageError::OracleInvalidAccount,
        constraint = dao.base_mint == performance_package.mint @ PerformancePackageError::OracleMintMismatch
    )]
    pub dao: Box<Account<'info, Dao>>,

    #[account(mut)]
    pub mint_governor: Box<Account<'info, MintGovernor>>,

    #[account(mut)]
    pub mint_authority: Box<Account<'info, MintAuthority>>,

    #[account(mut)]
    pub mint: Box<Account<'info, Mint>>,

    #[account(address = dao.quote_mint)]
    pub quote_mint: Box<Account<'info, Mint>>,

    #[account(mut, address = dao.amm.amm_base_vault)]
    pub amm_base_vault: Box<Account<'info, TokenAccount>>,

    #[account(mut, address = dao.amm.amm_quote_vault)]
    pub amm_quote_vault: Box<Account<'info, TokenAccount>>,

    /// The recipient's ATA the tokens are minted into and sold from - created if needed
    #[account(
        init_if_needed,
        payer = payer,
        associated_token::mint = mint,
        associated_token::authority = recipient
    )]
    pub recipient_token_account: Box<Account<'info, TokenAccount>>,

    /// The recipient's quote ATA the pool pays the proceeds into - created if needed
    #[account(
        init_if_needed,
        payer = payer,
        associated_token::mint = quote_mint,
        associated_token::authority = recipient
    )]
    pub recipient_quote_account: Box<Account<'info, TokenAccount>>,

    /// Only the recipient can withdraw; they are the trader in the sale
    pub recipient: Signer<'info>,

    /// Payer for creating the ATAs if needed
    #[account(mut)]
    pub payer: Signer<'info>,

    pub mint_governor_program: Program<'info, MintGovernorProgram>,

    /// CHECK: The mint governor's event authority, pinned by its seeds
    #[account(seeds = [b"__event_authority"], bump, seeds::program = mint_governor_program)]
    pub mint_governor_event_authority: UncheckedAccount<'info>,

    pub futarchy_program: Program<'info, Futarchy>,

    /// CHECK: Futarchy's event authority, pinned by its seeds
    #[account(seeds = [b"__event_authority"], bump, seeds::program = futarchy_program)]
    pub futarchy_event_authority: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

impl WithdrawViaSell<'_> {
    pub fn validate(&self, args: &WithdrawViaSellArgs) -> Result<()> {
        PerformancePackage::assert_migrated(&self.performance_package.to_account_info())?;

        require_gt!(args.amount, 0);

        Ok(())
    }

    pub fn handle(ctx: Context<Self>, args: WithdrawViaSellArgs) -> Result<()> {
        let WithdrawViaSellArgs {
            amount,
            min_quote_out,
        } = args;
        let clock = Clock::get()?;
        let now = clock.unix_timestamp;
        let pp = &mut ctx.accounts.performance_package;

        require_gte!(
            pp.withdrawable()?,
            amount,
            PerformancePackageError::InsufficientWithdrawableBalance
        );

        // The mode and the token cap are checked before the mint, so a refused sale mints nothing
        let quote_value_before_sale = match pp.active_policy(now) {
            Some(policy) => {
                require!(
                    policy.limits.withdrawal_mode.allows_sell(),
                    PerformancePackageError::WithdrawViaSellDisabled
                );

                policy.roll_if_new_window(now);
                policy.assert_tokens_fit(amount)?;

                // Value the tokens at the pool's price before the sale; the quote cap is charged at least this much
                let price = valuation_price(&ctx.accounts.dao)?;
                Some(quote_value_at_price(amount, price)?)
            }
            None => None,
        };

        let create_key = pp.create_key;
        let bump = pp.bump;
        let seeds = &[PERFORMANCE_PACKAGE_SEED, create_key.as_ref(), &[bump]];
        let signer_seeds = &[&seeds[..]];

        // The package is the authorized minter, so it signs for the mint
        mint_tokens(
            CpiContext::new_with_signer(
                ctx.accounts.mint_governor_program.to_account_info(),
                MintTokens {
                    mint_governor: ctx.accounts.mint_governor.to_account_info(),
                    mint_authority: ctx.accounts.mint_authority.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    destination_ata: ctx.accounts.recipient_token_account.to_account_info(),
                    authorized_minter: ctx.accounts.performance_package.to_account_info(),
                    token_program: ctx.accounts.token_program.to_account_info(),
                    event_authority: ctx.accounts.mint_governor_event_authority.to_account_info(),
                    program: ctx.accounts.mint_governor_program.to_account_info(),
                },
                signer_seeds,
            ),
            MintTokensArgs { amount },
        )?;

        let quote_before = ctx.accounts.recipient_quote_account.amount;

        // The recipient signed this instruction, so they sell the minted tokens as the trader
        spot_swap(
            CpiContext::new(
                ctx.accounts.futarchy_program.to_account_info(),
                SpotSwap {
                    dao: ctx.accounts.dao.to_account_info(),
                    user_base_account: ctx.accounts.recipient_token_account.to_account_info(),
                    user_quote_account: ctx.accounts.recipient_quote_account.to_account_info(),
                    amm_base_vault: ctx.accounts.amm_base_vault.to_account_info(),
                    amm_quote_vault: ctx.accounts.amm_quote_vault.to_account_info(),
                    user: ctx.accounts.recipient.to_account_info(),
                    token_program: ctx.accounts.token_program.to_account_info(),
                    event_authority: ctx.accounts.futarchy_event_authority.to_account_info(),
                    program: ctx.accounts.futarchy_program.to_account_info(),
                },
            ),
            SpotSwapParams {
                input_amount: amount,
                swap_type: SwapType::Sell,
                min_output_amount: min_quote_out,
            },
        )?;

        // The swap returns nothing, so the proceeds are read off the recipient's quote account
        ctx.accounts.recipient_quote_account.reload()?;
        let quote_received = ctx
            .accounts
            .recipient_quote_account
            .amount
            .checked_sub(quote_before)
            .ok_or(PerformancePackageError::InvariantViolated)?;

        let pp = &mut ctx.accounts.performance_package;

        // The quote cap is charged the higher of what the pool paid and the pre-sale value; a failure fails the transaction, mint and sale included
        let capped = match pp.active_policy(now) {
            Some(policy) => {
                let quote_value = quote_received.max(quote_value_before_sale.unwrap_or(0));
                policy.assert_quote_fits(quote_value)?;
                policy.record_withdrawal(amount, quote_value);

                Some(policy.usage)
            }
            None => None,
        };

        pp.total_rewards_paid_out += amount;
        pp.seq_num += 1;

        emit_cpi!(TokensSoldEvent {
            common: CommonFields {
                slot: clock.slot,
                unix_timestamp: clock.unix_timestamp,
                performance_package_seq_num: pp.seq_num,
            },
            performance_package: pp.key(),
            recipient: pp.recipient,
            amount,
            quote_received,
            min_quote_out,
            capped,
            pp_created_at_timestamp: pp.created_at_timestamp,
        });

        Ok(())
    }
}
