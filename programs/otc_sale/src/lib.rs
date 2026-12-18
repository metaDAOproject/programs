//! Sells a block of a project's tokens to named buyers for USDC, at one price checked against the market's average.
use anchor_lang::prelude::*;

pub mod error;
pub mod events;
pub mod instructions;
pub mod state;

use instructions::*;

#[cfg(not(feature = "no-entrypoint"))]
use solana_security_txt::security_txt;

#[cfg(not(feature = "no-entrypoint"))]
security_txt! {
    name: "otc_sale",
    project_url: "https://metadao.fi",
    contacts: "telegram:metaproph3t,telegram:kollan_house",
    source_code: "https://github.com/metaDAOproject/programs",
    source_release: "v0.1.0",
    policy: "The market will decide whether we pay a bug bounty.",
    acknowledgements: "DCF = (CF1 / (1 + r)^1) + (CF2 / (1 + r)^2) + ... (CFn / (1 + r)^n)"
}

declare_id!("otcNuxN4CLCuv8pfudGC8F72cThgNXda4w3qJ4Gs7T4");

/// The only quote mint a sale may use.
pub mod usdc_mint {
    use anchor_lang::solana_program::pubkey::declare_id;

    #[cfg(feature = "devnet")]
    declare_id!("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");

    #[cfg(not(feature = "devnet"))]
    declare_id!("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
}

/// The lowest `min_twap_window_seconds` a sale may set: 1 day.
pub const MIN_TWAP_WINDOW_SECONDS: u32 = 24 * 60 * 60;
/// The highest `max_twap_window_seconds` a sale may set: 30 days.
pub const MAX_TWAP_WINDOW_SECONDS: u32 = 30 * 24 * 60 * 60;
/// The highest `funding_window_seconds` a sale may set: 30 days.
pub const MAX_FUNDING_WINDOW_SECONDS: u32 = 30 * 24 * 60 * 60;
/// 100% in basis points.
pub const MAX_BPS: i16 = 10_000;

#[program]
pub mod otc_sale {
    use super::*;

    #[access_control(ctx.accounts.validate(&args))]
    pub fn initialize_sale(ctx: Context<InitializeSale>, args: InitializeSaleArgs) -> Result<()> {
        InitializeSale::handle(ctx, args)
    }

    #[access_control(ctx.accounts.validate(&args))]
    pub fn lock_price(ctx: Context<LockPrice>, args: LockPriceArgs) -> Result<()> {
        LockPrice::handle(ctx, args)
    }

    #[access_control(ctx.accounts.validate())]
    pub fn expire_sale(ctx: Context<ExpireSale>) -> Result<()> {
        ExpireSale::handle(ctx)
    }

    #[access_control(ctx.accounts.validate(&args))]
    pub fn set_allocation(ctx: Context<SetAllocation>, args: SetAllocationArgs) -> Result<()> {
        SetAllocation::handle(ctx, args)
    }

    #[access_control(ctx.accounts.validate(&args))]
    pub fn fund(ctx: Context<Fund>, args: FundArgs) -> Result<()> {
        Fund::handle(ctx, args)
    }

    #[access_control(ctx.accounts.validate())]
    pub fn finalize_sale(ctx: Context<FinalizeSale>) -> Result<()> {
        FinalizeSale::handle(ctx)
    }

    #[access_control(ctx.accounts.validate())]
    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        Claim::handle(ctx)
    }

    #[access_control(ctx.accounts.validate())]
    pub fn refund(ctx: Context<Refund>) -> Result<()> {
        Refund::handle(ctx)
    }

    #[access_control(ctx.accounts.validate())]
    pub fn settle_seller(ctx: Context<SettleSeller>) -> Result<()> {
        SettleSeller::handle(ctx)
    }
}
