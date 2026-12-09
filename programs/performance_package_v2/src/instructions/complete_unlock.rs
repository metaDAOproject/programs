use anchor_lang::prelude::*;

use crate::{
    CommonFields, PackageStatus, PerformancePackage, PerformancePackageError, UnlockCompletedEvent,
    PERFORMANCE_PACKAGE_SEED,
};

#[event_cpi]
#[derive(Accounts)]
pub struct CompleteUnlock<'info> {
    #[account(
        mut,
        seeds = [PERFORMANCE_PACKAGE_SEED, performance_package.create_key.as_ref()],
        bump = performance_package.bump
    )]
    pub performance_package: Account<'info, PerformancePackage>,

    pub signer: Signer<'info>,
}

impl CompleteUnlock<'_> {
    pub fn validate(&self) -> Result<()> {
        PerformancePackage::assert_migrated(&self.performance_package.to_account_info())?;

        let pp = &self.performance_package;

        // Signer must be authority or recipient
        require!(
            self.signer.key() == pp.authority || self.signer.key() == pp.recipient,
            PerformancePackageError::Unauthorized
        );

        // Must be in Unlocking status
        require!(
            pp.status == PackageStatus::Unlocking,
            PerformancePackageError::NotUnlocking
        );

        // Check if min_duration has passed (for Time oracle, always true)
        require!(
            pp.oracle_reader.can_end(),
            PerformancePackageError::OracleMinDurationNotReached
        );

        Ok(())
    }

    pub fn handle(ctx: Context<Self>) -> Result<()> {
        let pp = &mut ctx.accounts.performance_package;

        // Record end snapshot (no-op for Time oracle, reads AMM for FutarchyTwap)
        pp.oracle_reader.record_end(ctx.remaining_accounts)?;

        // Compute oracle value
        let oracle_value = pp.oracle_reader.compute_value()?;

        // Calculate cumulative rewards based on oracle value
        let cumulative_rewards = pp.reward_function.calculate(oracle_value)?;

        // Unlocked rewards never decrease, and nothing is minted until the recipient withdraws
        let amount_unlocked = cumulative_rewards.saturating_sub(pp.total_rewards_unlocked);
        pp.total_rewards_unlocked += amount_unlocked;

        // Reset oracle state for next cycle
        pp.oracle_reader.reset();

        // Transition back to Locked status
        pp.status = PackageStatus::Locked;

        // Increment sequence number
        pp.seq_num += 1;

        let clock = Clock::get()?;

        emit_cpi!(UnlockCompletedEvent {
            common: CommonFields {
                slot: clock.slot,
                unix_timestamp: clock.unix_timestamp,
                performance_package_seq_num: pp.seq_num,
            },
            performance_package: pp.key(),
            oracle_value,
            recipient: pp.recipient,
            amount_unlocked,
            total_rewards_unlocked: pp.total_rewards_unlocked,
            pp_created_at_timestamp: pp.created_at_timestamp,
        });

        Ok(())
    }
}
