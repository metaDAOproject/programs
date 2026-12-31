use super::*;

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct AdminUnlockParams {
    /// Quote atoms per base atom, scaled by PRICE_SCALE.
    pub price: u128,
}

#[derive(Accounts)]
#[event_cpi]
pub struct AdminUnlock<'info> {
    #[account(mut)]
    pub performance_package: Account<'info, PerformancePackage>,
    pub admin: Signer<'info>,
}

impl AdminUnlock<'_> {
    pub fn validate(&self) -> Result<()> {
        PerformancePackage::assert_migrated(&self.performance_package.to_account_info())?;
        admin::validate(self.admin.key())
    }

    pub fn handle(ctx: Context<Self>, params: AdminUnlockParams) -> Result<()> {
        let performance_package = &mut ctx.accounts.performance_package;
        let clock = Clock::get()?;

        require_gte!(
            clock.unix_timestamp,
            performance_package.min_unlock_timestamp,
            PriceBasedPerformancePackageError::UnlockTimestampNotReached
        );

        // The admin price replaces the TWAP, including any observation in progress.
        let token_amount = performance_package.finish_unlock(params.price)?;

        emit_cpi!(AdminUnlockCompleted {
            common: CommonFields::new(&clock, performance_package.seq_num),
            performance_package: performance_package.key(),
            admin: ctx.accounts.admin.key(),
            recipient: performance_package.recipient,
            price: params.price,
            token_amount,
        });

        Ok(())
    }
}
