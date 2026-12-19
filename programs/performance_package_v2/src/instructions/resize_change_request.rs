use anchor_lang::error::ErrorCode;
use anchor_lang::prelude::*;
use anchor_lang::{system_program, Discriminator};

use crate::{ChangeRequest, OldChangeRequest};

#[derive(Accounts)]
pub struct ResizeChangeRequest<'info> {
    /// CHECK: owner and discriminator are checked in `validate`
    #[account(mut)]
    pub change_request: UncheckedAccount<'info>,
    #[account(mut)]
    pub payer: Signer<'info>,
    pub system_program: Program<'info, System>,
}

impl ResizeChangeRequest<'_> {
    pub fn validate(&self) -> Result<()> {
        require_keys_eq!(
            *self.change_request.owner,
            crate::ID,
            ErrorCode::AccountOwnedByWrongProgram
        );

        let data = self.change_request.try_borrow_data()?;
        require_gte!(data.len(), 8, ErrorCode::AccountDiscriminatorNotFound);
        require!(
            &data[..8] == ChangeRequest::DISCRIMINATOR,
            ErrorCode::AccountDiscriminatorMismatch
        );

        Ok(())
    }

    pub fn handle(ctx: Context<Self>) -> Result<()> {
        let change_request = &ctx.accounts.change_request;

        // Already migrated; idempotent so the migration script can be re-run.
        if change_request.data_len() == ChangeRequest::SIZE {
            return Ok(());
        }

        require_eq!(
            change_request.data_len(),
            ChangeRequest::OLD_SIZE,
            ErrorCode::AccountDidNotDeserialize
        );

        let old = OldChangeRequest::deserialize(&mut &change_request.try_borrow_data()?[8..])?;

        let new = ChangeRequest {
            performance_package: old.performance_package,
            proposer: old.proposer,
            pp_created_at_timestamp: old.pp_created_at_timestamp,
            proposed_at: old.proposed_at,
            pda_nonce: old.pda_nonce,
            bump: old.bump,
            new_recipient: old.new_recipient,
            new_oracle_reader: old.new_oracle_reader,
            new_reward_function: old.new_reward_function,
            new_unlock_terms: None,
        };

        change_request.resize(ChangeRequest::SIZE)?;

        let lamports_needed = Rent::get()?.minimum_balance(ChangeRequest::SIZE);
        if lamports_needed > change_request.lamports() {
            system_program::transfer(
                CpiContext::new(
                    ctx.accounts.system_program.to_account_info(),
                    system_program::Transfer {
                        from: ctx.accounts.payer.to_account_info(),
                        to: change_request.to_account_info(),
                    },
                ),
                lamports_needed - change_request.lamports(),
            )?;
        }

        new.serialize(&mut &mut change_request.try_borrow_mut_data()?[8..])?;

        Ok(())
    }
}
