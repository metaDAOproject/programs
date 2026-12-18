import {
  OtcSaleAccount,
  OtcSaleClient,
  PriceMath,
} from "@metadaoproject/programs";
import { Keypair, PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { assert } from "chai";
import { expectError } from "../../utils.js";
import {
  DAY_IN_SECONDS,
  SALE_TERMS,
  setAccountVersion,
  setupDao,
  setupSale,
} from "../utils.js";

type LockPriceParams = Parameters<OtcSaleClient["lockPriceIx"]>[0];

const ONE_BUCK_PRICE = PriceMath.getAmmPrice(1, 6, 6);
const PRICE = PriceMath.getAmmPrice(1.25, 6, 6);

function twapFloor(twap: BN, minPremiumBps: number): BN {
  return twap.muln(10_000 + minPremiumBps).divn(10_000);
}

// The TWAP a locked sale was checked against, worked out from its two readings and its two times.
function storedTwap(sale: OtcSaleAccount): BN {
  return sale.twapEndAggregator
    .sub(sale.twapStartAggregator)
    .div(sale.priceLockedAtTimestamp.sub(sale.createdAtTimestamp));
}

export default function suite() {
  let otcSaleClient: OtcSaleClient;
  let baseMint: PublicKey;
  let quoteMint: PublicKey;
  let dao: PublicKey;
  let authority: Keypair;
  let otcSale: PublicKey;

  // Starts a sale with the given terms and points the suite at it.
  async function startSale(
    ctx: Mocha.Context,
    terms: Partial<typeof SALE_TERMS> = {},
  ) {
    ({ baseMint, quoteMint, dao, authority, otcSale } = await setupSale(
      ctx,
      terms,
    ));
  }

  // Builds the instruction for the suite's sale, DAO and authority, at a price of 1.25 unless overridden.
  function lockPrice(overrides: Partial<LockPriceParams> = {}) {
    return otcSaleClient
      .lockPriceIx({
        price: PRICE,
        authority: authority.publicKey,
        otcSale,
        dao,
        ...overrides,
      })
      .signers([authority]);
  }

  // Buys the token on the DAO's spot market with 10,000 USDC, which lifts its price by about a fifth.
  async function buyOnSpot(ctx: Mocha.Context) {
    await ctx.futarchy
      .spotSwapIx({
        dao,
        baseMint,
        quoteMint,
        swapType: "buy",
        inputAmount: new BN(10_000 * 10 ** 6),
      })
      .rpc();
  }

  before(async function () {
    otcSaleClient = this.otcSale;
  });

  beforeEach(async function () {
    await startSale(this);
  });

  it("stores the price, the time and the second oracle reading, and opens the sale", async function () {
    const saleBeforeLock = await otcSaleClient.fetchOtcSale(otcSale);
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds);

    await lockPrice().rpc();

    const storedDao = await this.futarchy.getDao(dao);
    const oracle = storedDao.amm.state.spot.spot.oracle;
    const clock = await this.banksClient.getClock();
    const now = new BN(clock.unixTimestamp.toString());
    const expectedReading = oracle.aggregator.add(
      oracle.lastObservation.mul(now.sub(oracle.lastUpdatedTimestamp)),
    );

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.price.toString(), PRICE.toString());
    assert.equal(storedSale.priceLockedAtTimestamp.toString(), now.toString());
    assert.isTrue(storedSale.twapEndAggregator.gtn(0));
    assert.equal(
      storedSale.twapEndAggregator.toString(),
      expectedReading.toString(),
    );
    assert.isDefined(storedSale.state.open);
    assert.equal(storedSale.seqNum.toString(), "1");

    assert.equal(
      storedSale.createdAtTimestamp.toString(),
      saleBeforeLock.createdAtTimestamp.toString(),
    );
    assert.equal(
      storedSale.twapStartAggregator.toString(),
      saleBeforeLock.twapStartAggregator.toString(),
    );
  });

  it("takes two readings that give the TWAP of a steady price", async function () {
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds);

    await lockPrice().rpc();

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedTwap(storedSale).toString(), ONE_BUCK_PRICE.toString());
  });

  it("takes two readings that give the TWAP across a price move", async function () {
    // The oracle records the price from before each swap. The first buy moves the price, and the second, a day later, makes the oracle record the move.
    await this.advanceBySeconds(DAY_IN_SECONDS);
    await buyOnSpot(this);
    await this.advanceBySeconds(DAY_IN_SECONDS);
    await buyOnSpot(this);
    await this.advanceBySeconds(DAY_IN_SECONDS);

    const storedDao = await this.futarchy.getDao(dao);
    const oracle = storedDao.amm.state.spot.spot.oracle;
    assert.isTrue(oracle.lastObservation.gt(oracle.initialObservation));

    const saleBeforeLock = await otcSaleClient.fetchOtcSale(otcSale);
    const clock = await this.banksClient.getClock();
    const now = new BN(clock.unixTimestamp.toString());

    // The oracle held its first observation until the second buy, and has held the new one since.
    const expectedTwap = oracle.initialObservation
      .mul(oracle.lastUpdatedTimestamp.sub(saleBeforeLock.createdAtTimestamp))
      .add(oracle.lastObservation.mul(now.sub(oracle.lastUpdatedTimestamp)))
      .div(now.sub(saleBeforeLock.createdAtTimestamp));
    assert.isTrue(expectedTwap.gt(ONE_BUCK_PRICE));

    const expectedFloor = twapFloor(expectedTwap, SALE_TERMS.minPremiumBps);

    const callbacks = expectError(
      "PriceBelowTwapFloor",
      "Should have rejected a price under the floor of the moved TWAP",
    );

    await lockPrice({ price: expectedFloor.subn(1) })
      .rpc()
      .then(callbacks[0], callbacks[1]);

    await lockPrice({ price: expectedFloor }).rpc();

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedTwap(storedSale).toString(), expectedTwap.toString());
  });

  it("accepts a lock at exactly the shortest TWAP window", async function () {
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds);

    await lockPrice().rpc();

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(
      storedSale.priceLockedAtTimestamp
        .sub(storedSale.createdAtTimestamp)
        .toNumber(),
      SALE_TERMS.minTwapWindowSeconds,
    );
    assert.isDefined(storedSale.state.open);
  });

  it("accepts a lock at exactly the longest TWAP window", async function () {
    await this.advanceBySeconds(SALE_TERMS.maxTwapWindowSeconds);

    await lockPrice().rpc();

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(
      storedSale.priceLockedAtTimestamp
        .sub(storedSale.createdAtTimestamp)
        .toNumber(),
      SALE_TERMS.maxTwapWindowSeconds,
    );
    assert.isDefined(storedSale.state.open);
  });

  it("accepts a price exactly at the TWAP floor", async function () {
    const price = twapFloor(ONE_BUCK_PRICE, SALE_TERMS.minPremiumBps);
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds);

    await lockPrice({ price }).rpc();

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.price.toString(), price.toString());
    assert.isTrue(storedSale.price.gt(storedSale.minPrice));
    assert.isDefined(storedSale.state.open);
  });

  it("accepts a price below the TWAP with a negative premium, down to the min price", async function () {
    await startSale(this, { minPremiumBps: -2_000 });
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds);

    await lockPrice({ price: SALE_TERMS.minPrice }).rpc();

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.price.toString(), SALE_TERMS.minPrice.toString());
    assert.isTrue(storedSale.price.lt(storedTwap(storedSale)));
    assert.isDefined(storedSale.state.open);
  });

  it("accepts a price exactly at a TWAP floor that a negative premium puts below the TWAP", async function () {
    await startSale(this, { minPremiumBps: -2_000, minPrice: new BN(0) });
    const price = twapFloor(ONE_BUCK_PRICE, -2_000);
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds);

    await lockPrice({ price }).rpc();

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.price.toString(), price.toString());
    assert.isTrue(storedSale.price.lt(storedTwap(storedSale)));
    assert.isDefined(storedSale.state.open);
  });

  it("accepts a price at which the whole escrow raises exactly the min quote amount", async function () {
    await startSale(this, { minQuoteAmount: new BN(1_250_000 * 10 ** 6) });
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds);

    await lockPrice().rpc();

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(storedSale.state.open);
  });

  it("accepts the highest price at which the cost of the whole escrow fits", async function () {
    // The escrow is 10^12 token atoms and a price counts USDC atoms per 10^12 of them, so the escrow costs exactly the price.
    const price = new BN(2).pow(new BN(64)).subn(1);
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds);

    await lockPrice({ price }).rpc();

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.price.toString(), price.toString());
    assert.isDefined(storedSale.state.open);
  });

  it("rejects a signer that is not the authority", async function () {
    const impostor = Keypair.generate();
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds);

    const callbacks = expectError(
      "InvalidAuthority",
      "Should have rejected a signer that is not the authority",
    );

    await otcSaleClient
      .lockPriceIx({
        price: PRICE,
        authority: impostor.publicKey,
        otcSale,
        dao,
      })
      .signers([impostor])
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a lock before the shortest TWAP window", async function () {
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds - 1);

    const callbacks = expectError(
      "MinTwapWindowNotPassed",
      "Should have rejected a lock one second early",
    );

    await lockPrice().rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a lock after the longest TWAP window", async function () {
    await this.advanceBySeconds(SALE_TERMS.maxTwapWindowSeconds + 1);

    const callbacks = expectError(
      "MaxTwapWindowPassed",
      "Should have rejected a lock one second late",
    );

    await lockPrice().rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a price of zero", async function () {
    // With both floors and the min quote amount at zero, nothing else stands in the way of a price of zero.
    await startSale(this, {
      minPremiumBps: -10_000,
      minPrice: new BN(0),
      minQuoteAmount: new BN(0),
    });
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds);

    const callbacks = expectError(
      "ZeroPrice",
      "Should have rejected a price of zero",
    );

    await lockPrice({ price: new BN(0) })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a price below the TWAP floor", async function () {
    const price = twapFloor(ONE_BUCK_PRICE, SALE_TERMS.minPremiumBps).subn(1);
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds);

    const callbacks = expectError(
      "PriceBelowTwapFloor",
      "Should have rejected a price just under the TWAP floor",
    );

    await lockPrice({ price }).rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a price below a TWAP floor that a negative premium puts below the TWAP", async function () {
    await startSale(this, { minPremiumBps: -2_000, minPrice: new BN(0) });
    const price = twapFloor(ONE_BUCK_PRICE, -2_000).subn(1);
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds);

    const callbacks = expectError(
      "PriceBelowTwapFloor",
      "Should have rejected a price just under the lowered TWAP floor",
    );

    await lockPrice({ price }).rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a price below the min price, even above the TWAP floor", async function () {
    await startSale(this, { minPremiumBps: -2_000 });
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds);

    const callbacks = expectError(
      "PriceBelowMinPrice",
      "Should have rejected a price just under the min price",
    );

    await lockPrice({ price: SALE_TERMS.minPrice.subn(1) })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a price at which the whole escrow raises less than the min quote amount", async function () {
    await startSale(this, {
      minQuoteAmount: new BN(1_250_000 * 10 ** 6 + 1),
    });
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds);

    const callbacks = expectError(
      "MinQuoteAmountUnreachable",
      "Should have rejected a price that leaves the min quote amount out of reach",
    );

    await lockPrice().rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a price at which the cost of the whole escrow does not fit", async function () {
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds);

    const costAboveU64 = expectError(
      "PriceTooHigh",
      "Should have rejected a cost one above the largest u64",
    );

    await lockPrice({ price: new BN(2).pow(new BN(64)) })
      .rpc()
      .then(costAboveU64[0], costAboveU64[1]);

    const costAboveU128 = expectError(
      "PriceTooHigh",
      "Should have rejected the largest price there is",
    );

    await lockPrice({ price: new BN(2).pow(new BN(128)).subn(1) })
      .rpc()
      .then(costAboveU128[0], costAboveU128[1]);
  });

  it("rejects a different DAO", async function () {
    const other = await setupDao(this);
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds);

    const callbacks = expectError(
      "InvalidDao",
      "Should have rejected a DAO that is not the sale's",
    );

    await lockPrice({ dao: other.dao }).rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a second lock", async function () {
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds);
    await lockPrice().rpc();

    const callbacks = expectError(
      "SaleNotAwaitingPrice",
      "Should have rejected a second lock",
    );

    await lockPrice({ price: PRICE.addn(1) })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale account with another version", async function () {
    await setAccountVersion(this, otcSale, 1);
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds);

    const callbacks = expectError(
      "InvalidSaleVersion",
      "Should have rejected a sale at version 1",
    );

    await lockPrice().rpc().then(callbacks[0], callbacks[1]);
  });
}
