use anchor_lang::prelude::*;

pub const PERFORMANCE_PACKAGE_SEED: &[u8] = b"performance_package";
pub const CHANGE_REQUEST_SEED: &[u8] = b"change_request";

pub const MAX_TRANCHES: usize = 10;

#[constant]
pub const MAX_MIN_DURATION: u32 = 60 * 60 * 24 * 365; // 365 days in seconds

/// Scale of oracle prices: quote atoms per base atom, times 1e12
#[constant]
pub const PRICE_SCALE: u128 = 1_000_000_000_000u128;
