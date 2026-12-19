use anchor_lang::prelude::*;
use futarchy::state::{Dao, Pool, PoolState};

use crate::{PerformancePackage, PerformancePackageError, PRICE_SCALE};

/// Read `info` as the futarchy `Dao` named by the package's oracle reader, whose spot pool prices withdrawals of the package's mint.
pub fn read_dao(info: &AccountInfo, package: &PerformancePackage) -> Result<Dao> {
    let expected_dao = package
        .oracle_reader
        .futarchy_dao()
        .ok_or(PerformancePackageError::LimitsRequireFutarchyOracle)?;
    require_keys_eq!(
        info.key(),
        expected_dao,
        PerformancePackageError::OracleInvalidAccount
    );

    require_keys_eq!(
        *info.owner,
        Dao::owner(),
        PerformancePackageError::OracleParseError
    );
    let data = info.try_borrow_data()?;
    let dao = Dao::try_deserialize(&mut &data[..])
        .map_err(|_| PerformancePackageError::OracleParseError)?;

    require_keys_eq!(
        dao.base_mint,
        package.mint,
        PerformancePackageError::OracleMintMismatch
    );

    Ok(dao)
}

/// The higher of the spot pool's damped observation and its reserve price.
pub fn valuation_price(dao: &Dao) -> Result<u128> {
    let pool: &Pool = match &dao.amm.state {
        PoolState::Spot { spot } | PoolState::Futarchy { spot, .. } => spot,
    };

    let observation = pool.oracle.last_observation;
    require_gt!(
        observation,
        0,
        PerformancePackageError::InvalidPriceObservation
    );

    let reserve_price = if pool.base_reserves == 0 {
        0
    } else {
        (pool.quote_reserves as u128 * PRICE_SCALE) / pool.base_reserves as u128
    };

    Ok(observation.max(reserve_price))
}

/// Value `amount` base atoms at `price`, in quote atoms, rounding up.
pub fn quote_value_at_price(amount: u64, price: u128) -> Result<u64> {
    let scaled = (amount as u128)
        .checked_mul(price)
        .ok_or(PerformancePackageError::QuoteWindowLimitExceeded)?;

    let value = scaled
        .checked_add(PRICE_SCALE - 1)
        .ok_or(PerformancePackageError::QuoteWindowLimitExceeded)?
        / PRICE_SCALE;

    u64::try_from(value).map_err(|_| PerformancePackageError::QuoteWindowLimitExceeded.into())
}
