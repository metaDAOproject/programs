use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};
use mint_governor::{
    cpi::{accounts::MintTokens, mint_tokens},
    program::MintGovernor as MintGovernorProgram,
    MintTokensArgs,
};

use crate::{
    CommonFields, PackageStatus, PerformancePackage, PerformancePackageClosedEvent,
    PerformancePackageError, PERFORMANCE_PACKAGE_SEED,
};

pub mod admin {
    use anchor_lang::solana_program::pubkey::declare_id;

    // MetaDAO operational multisig
    declare_id!("6awyHMshBGVjJ3ozdSJdyyDE1CTAXUwrpNMaRGMsb4sf");
}

#[event_cpi]
#[derive(Accounts)]
pub struct ClosePerformancePackage<'info> {
    #[account(
        mut,
        seeds = [PERFORMANCE_PACKAGE_SEED, performance_package.create_key.as_ref()],
        bump = performance_package.bump,
        has_one = recipient,
        has_one = mint,
        has_one = mint_governor @ PerformancePackageError::InvalidMintGovernor,
        has_one = mint_authority @ PerformancePackageError::InvalidMintAuthority,
        close = rent_destination
    )]
    pub performance_package: Box<Account<'info, PerformancePackage>>,

    pub admin: Signer<'info>,

    /// CHECK: Receives closed account rent
    #[account(mut)]
    pub rent_destination: UncheckedAccount<'info>,

    /// CHECK: Pinned to the package's recipient by `has_one`
    pub recipient: UncheckedAccount<'info>,

    /// Any token account owned by the recipient; receives the withdrawable balance
    #[account(mut, token::mint = mint, token::authority = recipient)]
    pub recipient_token_account: Box<Account<'info, TokenAccount>>,

    #[account(mut)]
    pub mint: Box<Account<'info, Mint>>,

    /// CHECK: Pinned to the package's mint governor by `has_one`, and validated by the mint governor program when it mints
    #[account(mut)]
    pub mint_governor: UncheckedAccount<'info>,

    /// CHECK: Pinned to the package's mint authority by `has_one`, and validated by the mint governor program when it mints
    #[account(mut)]
    pub mint_authority: UncheckedAccount<'info>,

    pub token_program: Program<'info, Token>,

    pub mint_governor_program: Program<'info, MintGovernorProgram>,

    /// CHECK: The mint governor's event authority, pinned by its seeds
    #[account(seeds = [b"__event_authority"], bump, seeds::program = mint_governor_program)]
    pub mint_governor_event_authority: UncheckedAccount<'info>,
}

impl ClosePerformancePackage<'_> {
    pub fn validate(&self) -> Result<()> {
        PerformancePackage::assert_migrated(&self.performance_package.to_account_info())?;

        #[cfg(feature = "production")]
        require_keys_eq!(
            self.admin.key(),
            admin::ID,
            PerformancePackageError::InvalidAdmin
        );

        // Status must be Locked (cannot close while unlocking)
        require!(
            self.performance_package.status == PackageStatus::Locked,
            PerformancePackageError::NotLocked
        );

        Ok(())
    }

    pub fn handle(ctx: Context<Self>) -> Result<()> {
        let pp = &ctx.accounts.performance_package;

        // Everything unlocked and not yet withdrawn is owed, whatever the withdrawal limits say
        let owed = pp.withdrawable()?;

        // A mint with no authority can never mint again, so what is owed stays unpaid and the package still closes
        let amount_minted = if ctx.accounts.mint.mint_authority.is_none() {
            0
        } else {
            owed
        };
        let amount_unpaid = owed - amount_minted;

        // With nothing to mint the mint governor is never called, so the package closes even after its mint authority was removed
        if amount_minted > 0 {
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
                        event_authority: ctx
                            .accounts
                            .mint_governor_event_authority
                            .to_account_info(),
                        program: ctx.accounts.mint_governor_program.to_account_info(),
                    },
                    signer_seeds,
                ),
                MintTokensArgs {
                    amount: amount_minted,
                },
            )?;
        }

        let pp = &mut ctx.accounts.performance_package;

        pp.total_rewards_paid_out += amount_minted;
        pp.seq_num += 1;

        let clock = Clock::get()?;

        emit_cpi!(PerformancePackageClosedEvent {
            common: CommonFields {
                slot: clock.slot,
                unix_timestamp: clock.unix_timestamp,
                performance_package_seq_num: pp.seq_num,
            },
            performance_package: pp.key(),
            total_rewards_paid_out: pp.total_rewards_paid_out,
            pp_created_at_timestamp: pp.created_at_timestamp,
            amount_minted,
            amount_unpaid,
        });

        // The performance_package account is closed automatically via the `close = rent_destination` constraint

        Ok(())
    }
}
