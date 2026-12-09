//! Performance Package v2
//!
//! A token minting program that rewards teams based on achieved milestones.
//! Uses modular oracle readers and configurable reward functions.

use anchor_lang::prelude::*;

pub mod constants;
pub mod error;
pub mod events;
pub mod instructions;
pub mod state;

pub use constants::*;
pub use error::*;
pub use events::*;
pub use instructions::*;
pub use state::*;

#[cfg(not(feature = "no-entrypoint"))]
use solana_security_txt::security_txt;

#[cfg(not(feature = "no-entrypoint"))]
security_txt! {
    name: "performance_package_v2",
    project_url: "https://metadao.fi",
    contacts: "telegram:metaproph3t,telegram:kollan_house",
    source_code: "https://github.com/metaDAOproject/programs",
    source_release: "v0.7.1",
    policy: "The market will decide whether we pay a bug bounty.",
    acknowledgements: "DCF = (CF1 / (1 + r)^1) + (CF2 / (1 + r)^2) + ... (CFn / (1 + r)^n)"
}

declare_id!("pPV2pfrxnmstSb9j7kEeCLny5BGj6SNwCWGd6xbGGzz");

#[program]
pub mod performance_package_v2 {
    use super::*;

    #[access_control(ctx.accounts.validate(&args))]
    pub fn initialize_performance_package(
        ctx: Context<InitializePerformancePackage>,
        args: InitializePerformancePackageArgs,
    ) -> Result<()> {
        InitializePerformancePackage::handle(ctx, args)
    }

    #[access_control(ctx.accounts.validate())]
    pub fn start_unlock(ctx: Context<StartUnlock>) -> Result<()> {
        StartUnlock::handle(ctx)
    }

    #[access_control(ctx.accounts.validate())]
    pub fn complete_unlock(ctx: Context<CompleteUnlock>) -> Result<()> {
        CompleteUnlock::handle(ctx)
    }

    #[access_control(ctx.accounts.validate())]
    pub fn change_authority(ctx: Context<ChangeAuthority>) -> Result<()> {
        ChangeAuthority::handle(ctx)
    }

    #[access_control(ctx.accounts.validate(&args))]
    pub fn propose_change(ctx: Context<ProposeChange>, args: ProposeChangeArgs) -> Result<()> {
        ProposeChange::handle(ctx, args)
    }

    #[access_control(ctx.accounts.validate())]
    pub fn execute_change(ctx: Context<ExecuteChange>) -> Result<()> {
        ExecuteChange::handle(ctx)
    }

    #[access_control(ctx.accounts.validate())]
    pub fn close_performance_package(ctx: Context<ClosePerformancePackage>) -> Result<()> {
        ClosePerformancePackage::handle(ctx)
    }

    #[access_control(ctx.accounts.validate())]
    pub fn resize_performance_package(ctx: Context<ResizePerformancePackage>) -> Result<()> {
        ResizePerformancePackage::handle(ctx)
    }

    #[access_control(ctx.accounts.validate())]
    pub fn resize_change_request(ctx: Context<ResizeChangeRequest>) -> Result<()> {
        ResizeChangeRequest::handle(ctx)
    }

    #[access_control(ctx.accounts.validate(&args))]
    pub fn withdraw_tokens(ctx: Context<WithdrawTokens>, args: WithdrawTokensArgs) -> Result<()> {
        WithdrawTokens::handle(ctx, args)
    }

    #[access_control(ctx.accounts.validate(&args))]
    pub fn withdraw_via_sell(
        ctx: Context<WithdrawViaSell>,
        args: WithdrawViaSellArgs,
    ) -> Result<()> {
        WithdrawViaSell::handle(ctx, args)
    }
}
