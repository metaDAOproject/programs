use anchor_lang::prelude::*;

pub const MAX_TRANCHES: usize = 10;

/// Scale of oracle prices: quote atoms per base atom, times 1e12
#[constant]
pub const PRICE_SCALE: u128 = 1_000_000_000_000u128;

/// Shared by the burn and admin unlock instructions.
pub mod admin {
    use crate::PriceBasedPerformancePackageError;
    use anchor_lang::prelude::*;
    use anchor_lang::solana_program::pubkey::declare_id;

    // MetaDAO multisig
    #[cfg(not(feature = "devnet"))]
    declare_id!("6awyHMshBGVjJ3ozdSJdyyDE1CTAXUwrpNMaRGMsb4sf");

    // Devnet ops multisig vault
    #[cfg(feature = "devnet")]
    declare_id!("49jW7UkPtmNGee9Ck8jUvP5z7ugYBeRbz9L3GV6YTNXG");

    pub fn validate(signer: Pubkey) -> Result<()> {
        if cfg!(feature = "production") {
            require_keys_eq!(signer, ID, PriceBasedPerformancePackageError::InvalidAdmin);
        }
        Ok(())
    }
}
