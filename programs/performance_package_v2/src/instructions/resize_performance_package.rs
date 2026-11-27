use anchor_lang::error::ErrorCode;
use anchor_lang::prelude::*;
use anchor_lang::{system_program, Discriminator};

use crate::{OldPerformancePackage, PerformancePackage};

#[derive(Accounts)]
pub struct ResizePerformancePackage<'info> {
    /// CHECK: owner and discriminator are checked in `validate`
    #[account(mut)]
    pub performance_package: UncheckedAccount<'info>,
    #[account(mut)]
    pub payer: Signer<'info>,
    pub system_program: Program<'info, System>,
}

impl ResizePerformancePackage<'_> {
    pub fn validate(&self) -> Result<()> {
        require_keys_eq!(
            *self.performance_package.owner,
            crate::ID,
            ErrorCode::AccountOwnedByWrongProgram
        );

        let data = self.performance_package.try_borrow_data()?;
        require_gte!(data.len(), 8, ErrorCode::AccountDiscriminatorNotFound);
        require!(
            &data[..8] == PerformancePackage::DISCRIMINATOR,
            ErrorCode::AccountDiscriminatorMismatch
        );

        Ok(())
    }

    pub fn handle(ctx: Context<Self>) -> Result<()> {
        let performance_package = &ctx.accounts.performance_package;

        // Already migrated; idempotent so the migration script can be re-run.
        if performance_package.data_len() == PerformancePackage::SIZE {
            return Ok(());
        }

        require_eq!(
            performance_package.data_len(),
            PerformancePackage::OLD_SIZE,
            ErrorCode::AccountDidNotDeserialize
        );

        let old =
            OldPerformancePackage::deserialize(&mut &performance_package.try_borrow_data()?[8..])?;

        let new = PerformancePackage {
            mint: old.mint,
            mint_governor: old.mint_governor,
            mint_authority: old.mint_authority,
            authority: old.authority,
            recipient: old.recipient,
            oracle_reader: old.oracle_reader,
            reward_function: old.reward_function,
            status: old.status,
            min_unlock_timestamp: old.min_unlock_timestamp,
            created_at_timestamp: old.created_at_timestamp,
            total_rewards_paid_out: old.total_rewards_paid_out,
            seq_num: old.seq_num,
            create_key: old.create_key,
            bump: old.bump,
            // Before 0.7.1 every unlocked token was minted to the recipient at once.
            total_rewards_unlocked: old.total_rewards_paid_out,
            withdrawal_policy: None,
        };

        performance_package.resize(PerformancePackage::SIZE)?;

        let lamports_needed = Rent::get()?.minimum_balance(PerformancePackage::SIZE);
        if lamports_needed > performance_package.lamports() {
            system_program::transfer(
                CpiContext::new(
                    ctx.accounts.system_program.to_account_info(),
                    system_program::Transfer {
                        from: ctx.accounts.payer.to_account_info(),
                        to: performance_package.to_account_info(),
                    },
                ),
                lamports_needed - performance_package.lamports(),
            )?;
        }

        new.serialize(&mut &mut performance_package.try_borrow_mut_data()?[8..])?;

        Ok(())
    }
}
