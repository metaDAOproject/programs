use anchor_lang::prelude::*;

#[error_code]
pub enum OtcSaleError {
    #[msg("Max base amount must be above zero")]
    ZeroMaxBaseAmount,
    #[msg("Min base amount cannot be above max base amount")]
    MinBaseAmountAboveMax,
    #[msg("Min premium cannot be below -10,000 basis points")]
    MinPremiumTooLow,
    #[msg("Min TWAP window is shorter than the program allows")]
    MinTwapWindowTooShort,
    #[msg("Max TWAP window must be longer than the min TWAP window")]
    MaxTwapWindowNotAboveMin,
    #[msg("Max TWAP window is longer than the program allows")]
    MaxTwapWindowTooLong,
    #[msg("Funding window must be above zero")]
    ZeroFundingWindow,
    #[msg("Funding window is longer than the program allows")]
    FundingWindowTooLong,
    #[msg("Quote mint must be USDC")]
    InvalidQuoteMint,
    #[msg("The DAO's mints are not the sale's mints")]
    DaoMintMismatch,
}
