// `#[error_code]` does not compile on an enum without variants, so the attribute is added together with the first variant.
pub enum OtcSaleError {}
