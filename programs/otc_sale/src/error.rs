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
    #[msg("The sale account's version is not the one this program reads")]
    InvalidSaleVersion,
    #[msg("Signer is not the sale's authority")]
    InvalidAuthority,
    #[msg("The DAO is not the sale's DAO")]
    InvalidDao,
    #[msg("The sale is not awaiting its price")]
    SaleNotAwaitingPrice,
    #[msg("The min TWAP window has not passed")]
    MinTwapWindowNotPassed,
    #[msg("The max TWAP window has passed")]
    MaxTwapWindowPassed,
    #[msg("Price must be above zero")]
    ZeroPrice,
    #[msg("Price is below the TWAP floor")]
    PriceBelowTwapFloor,
    #[msg("Price is below the min price")]
    PriceBelowMinPrice,
    #[msg("The cost of the whole escrow at this price does not fit in a u64")]
    PriceTooHigh,
    #[msg("The whole escrow at this price raises less than the min quote amount")]
    MinQuoteAmountUnreachable,
    #[msg("The max TWAP window has not passed")]
    MaxTwapWindowNotPassed,
    #[msg("The allocation account's version is not the one this program reads")]
    InvalidAllocationVersion,
    #[msg("The sale is not open")]
    SaleNotOpen,
    #[msg("The funding deadline has been reached")]
    FundingDeadlineReached,
    #[msg("An allocation cannot be sized below what has been paid into it")]
    AllocationBelowFunded,
    #[msg("Allocations cannot total more than the max base amount")]
    TotalBaseAllocatedAboveMax,
    #[msg("Quote amount must be above zero")]
    ZeroQuoteAmount,
    #[msg("A payment cannot be more than the allocation still owes")]
    QuoteAmountAboveOwed,
    #[msg("The funding deadline has not been reached")]
    FundingDeadlineNotReached,
    #[msg("The base mint is not the sale's base mint")]
    InvalidBaseMint,
    #[msg("The recipient is not the allocation's recipient")]
    InvalidRecipient,
    #[msg("The sale has not succeeded")]
    SaleNotSucceeded,
    #[msg("The allocation is already settled")]
    AllocationAlreadySettled,
    #[msg("The sale has not failed")]
    SaleNotFailed,
    #[msg("The seller is not the sale's seller")]
    InvalidSeller,
    #[msg("The sale has not succeeded or failed")]
    SaleNotFinal,
    #[msg("The seller is already settled")]
    SellerAlreadySettled,
    #[msg("Unsold tokens go back to the seller, so the seller's base token account is needed")]
    MissingSellerBaseAccount,
    #[msg("Unsold tokens are burned, so the seller's base token account must be left out")]
    UnexpectedSellerBaseAccount,
}
