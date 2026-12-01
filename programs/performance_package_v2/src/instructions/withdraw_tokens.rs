use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{Mint, Token, TokenAccount},
};
use mint_governor::{
    cpi::{accounts::MintTokens, mint_tokens},
    program::MintGovernor as MintGovernorProgram,
    state::{MintAuthority, MintGovernor},
    MintTokensArgs,
};

use crate::{
    quote_value_at_price, read_dao, valuation_price, CappedWithdrawal, CommonFields,
    PerformancePackage, PerformancePackageError, TokensWithdrawnEvent, PERFORMANCE_PACKAGE_SEED,
};

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct WithdrawTokensArgs {
    pub amount: u64,
    /// The most the withdrawal may be valued at, in quote atoms, while withdrawal limits are active
    pub max_quote_value: u64,
}

#[event_cpi]
#[derive(Accounts)]
pub struct WithdrawTokens<'info> {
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

    /// CHECK: Read as a futarchy `Dao` only while a withdrawal policy is active
    pub dao: Option<UncheckedAccount<'info>>,

    #[account(mut)]
    pub mint_governor: Box<Account<'info, MintGovernor>>,

    #[account(mut)]
    pub mint_authority: Box<Account<'info, MintAuthority>>,

    #[account(mut)]
    pub mint: Box<Account<'info, Mint>>,

    /// The recipient's ATA the tokens are minted into - created if needed
    #[account(
        init_if_needed,
        payer = payer,
        associated_token::mint = mint,
        associated_token::authority = recipient
    )]
    pub recipient_token_account: Box<Account<'info, TokenAccount>>,

    /// Only the recipient can withdraw
    pub recipient: Signer<'info>,

    /// Payer for creating the ATA if needed
    #[account(mut)]
    pub payer: Signer<'info>,

    pub mint_governor_program: Program<'info, MintGovernorProgram>,

    /// CHECK: The mint governor's event authority, pinned by its seeds
    #[account(seeds = [b"__event_authority"], bump, seeds::program = mint_governor_program)]
    pub mint_governor_event_authority: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

impl WithdrawTokens<'_> {
    pub fn validate(&self, args: &WithdrawTokensArgs) -> Result<()> {
        PerformancePackage::assert_migrated(&self.performance_package.to_account_info())?;

        require_gt!(args.amount, 0);

        Ok(())
    }

    pub fn handle(ctx: Context<Self>, args: WithdrawTokensArgs) -> Result<()> {
        let WithdrawTokensArgs {
            amount,
            max_quote_value,
        } = args;
        let clock = Clock::get()?;
        let now = clock.unix_timestamp;
        let pp = &mut ctx.accounts.performance_package;

        require_gte!(
            pp.withdrawable()?,
            amount,
            PerformancePackageError::InsufficientWithdrawableBalance
        );

        // Reading the Dao borrows the whole package, so the policy is updated on a copy and stored back
        let capped = match pp.active_policy(now).copied() {
            Some(mut policy) => {
                require!(
                    policy.limits.withdrawal_mode.allows_tokens(),
                    PerformancePackageError::WithdrawTokensDisabled
                );

                policy.roll_if_new_window(now);
                policy.assert_tokens_fit(amount)?;

                let dao_info = ctx
                    .accounts
                    .dao
                    .as_ref()
                    .ok_or(PerformancePackageError::OracleMissingAccount)?;
                let dao = read_dao(dao_info, pp)?;
                let price = valuation_price(&dao)?;
                let quote_value = quote_value_at_price(amount, price)?;
                // Ensure the withdrawal is not valued above the recipient's maximum.
                require_gte!(
                    max_quote_value,
                    quote_value,
                    PerformancePackageError::MaxQuoteValueExceeded
                );
                policy.assert_quote_fits(quote_value)?;

                policy.record_withdrawal(amount, quote_value);
                pp.withdrawal_policy = Some(policy);

                Some(CappedWithdrawal {
                    price,
                    quote_value,
                    usage: policy.usage,
                })
            }
            // No active policy means no limits apply, so the Dao is not read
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

        let pp = &mut ctx.accounts.performance_package;

        pp.total_rewards_paid_out += amount;
        pp.seq_num += 1;

        emit_cpi!(TokensWithdrawnEvent {
            common: CommonFields {
                slot: clock.slot,
                unix_timestamp: clock.unix_timestamp,
                performance_package_seq_num: pp.seq_num,
            },
            performance_package: pp.key(),
            recipient: pp.recipient,
            amount,
            capped,
            pp_created_at_timestamp: pp.created_at_timestamp,
        });

        Ok(())
    }
}
