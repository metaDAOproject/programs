import { OtcSaleClient, getOtcSaleAddr } from "@metadaoproject/programs";
import { Keypair, PublicKey } from "@solana/web3.js";
import * as token from "@solana/spl-token";
import BN from "bn.js";
import { assert } from "chai";
import { getAccount } from "../../litesvm/index.js";
import { expectError } from "../../utils.js";
import { DAY_IN_SECONDS, SALE_TERMS, setupDao } from "../utils.js";

type InitializeSaleParams = Parameters<OtcSaleClient["initializeSaleIx"]>[0];

const SELLER_BALANCE = 2_000_000 * 10 ** 6;

export default function suite() {
  let otcSaleClient: OtcSaleClient;
  let baseMint: PublicKey;
  let quoteMint: PublicKey;
  let dao: PublicKey;
  let seller: Keypair;
  let authority: PublicKey;
  let otcSale: PublicKey;

  // Builds the instruction for the suite's seller, DAO and mints at nonce 0, with the starting terms unless overridden.
  function initializeSale(overrides: Partial<InitializeSaleParams> = {}) {
    return otcSaleClient
      .initializeSaleIx({
        ...SALE_TERMS,
        nonce: new BN(0),
        authority,
        seller: seller.publicKey,
        dao,
        baseMint,
        quoteMint,
        ...overrides,
      })
      .signers([seller]);
  }

  before(async function () {
    otcSaleClient = this.otcSale;
  });

  beforeEach(async function () {
    ({ baseMint, quoteMint, dao } = await setupDao(this));

    seller = Keypair.generate();
    authority = Keypair.generate().publicKey;
    await this.mintTo(baseMint, seller.publicKey, this.payer, SELLER_BALANCE);

    otcSale = otcSaleClient.getOtcSaleAddress({
      seller: seller.publicKey,
      baseMint,
      quoteMint,
      nonce: new BN(0),
    });
  });

  it("stores the terms and moves the tokens into escrow", async function () {
    const nonce = new BN(7);
    const [otcSaleWithNonce, pdaBump] = getOtcSaleAddr({
      seller: seller.publicKey,
      baseMint,
      quoteMint,
      nonce,
    });

    await initializeSale({ nonce, burnUnsold: true }).rpc();

    const storedSale = await otcSaleClient.fetchOtcSale(otcSaleWithNonce);

    assert.equal(storedSale.version, 0);
    assert.ok(storedSale.seller.equals(seller.publicKey));
    assert.ok(storedSale.baseMint.equals(baseMint));
    assert.ok(storedSale.quoteMint.equals(quoteMint));
    assert.ok(storedSale.dao.equals(dao));
    assert.ok(storedSale.authority.equals(authority));
    assert.equal(storedSale.nonce.toString(), nonce.toString());
    assert.equal(storedSale.pdaBump, pdaBump);

    assert.equal(
      storedSale.minBaseAmount.toString(),
      SALE_TERMS.minBaseAmount.toString(),
    );
    assert.equal(
      storedSale.maxBaseAmount.toString(),
      SALE_TERMS.maxBaseAmount.toString(),
    );
    assert.equal(
      storedSale.minQuoteAmount.toString(),
      SALE_TERMS.minQuoteAmount.toString(),
    );
    assert.equal(storedSale.minPremiumBps, SALE_TERMS.minPremiumBps);
    assert.equal(
      storedSale.minPrice.toString(),
      SALE_TERMS.minPrice.toString(),
    );
    assert.equal(
      storedSale.minTwapWindowSeconds,
      SALE_TERMS.minTwapWindowSeconds,
    );
    assert.equal(
      storedSale.maxTwapWindowSeconds,
      SALE_TERMS.maxTwapWindowSeconds,
    );
    assert.equal(
      storedSale.fundingWindowSeconds,
      SALE_TERMS.fundingWindowSeconds,
    );
    assert.equal(storedSale.burnUnsold, true);

    assert.equal(storedSale.price.toString(), "0");
    assert.equal(storedSale.priceLockedAtTimestamp.toString(), "0");
    assert.equal(storedSale.twapEndAggregator.toString(), "0");
    assert.equal(storedSale.totalBaseAllocated.toString(), "0");
    assert.equal(storedSale.totalQuoteFunded.toString(), "0");
    assert.equal(storedSale.totalBaseSold.toString(), "0");
    assert.equal(storedSale.numAllocations, 0);
    assert.isDefined(storedSale.state.awaitingPrice);
    assert.equal(storedSale.isSellerSettled, false);
    assert.equal(storedSale.seqNum.toString(), "0");

    const baseVault = await getAccount(
      this.banksClient,
      token.getAssociatedTokenAddressSync(baseMint, otcSaleWithNonce, true),
    );
    assert.ok(baseVault.owner.equals(otcSaleWithNonce));
    assert.equal(
      baseVault.amount.toString(),
      SALE_TERMS.maxBaseAmount.toString(),
    );

    const quoteVault = await getAccount(
      this.banksClient,
      token.getAssociatedTokenAddressSync(quoteMint, otcSaleWithNonce, true),
    );
    assert.ok(quoteVault.owner.equals(otcSaleWithNonce));
    assert.equal(quoteVault.amount.toString(), "0");

    const sellerBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(
      sellerBalance.toString(),
      new BN(SELLER_BALANCE).sub(SALE_TERMS.maxBaseAmount).toString(),
    );
  });

  it("records the first oracle reading and the time", async function () {
    // Two swaps, two minutes apart, leave the oracle with a running total and an observation that has moved off its starting value.
    await this.advanceBySeconds(120);
    await this.futarchy
      .spotSwapIx({
        dao,
        baseMint,
        quoteMint,
        swapType: "buy",
        inputAmount: new BN(10_000 * 10 ** 6),
      })
      .rpc();
    await this.advanceBySeconds(120);
    await this.futarchy
      .spotSwapIx({
        dao,
        baseMint,
        quoteMint,
        swapType: "buy",
        inputAmount: new BN(10_000 * 10 ** 6),
      })
      .rpc();
    await this.advanceBySeconds(30);

    await initializeSale().rpc();

    const storedDao = await this.futarchy.getDao(dao);
    const oracle = storedDao.amm.state.spot.spot.oracle;
    assert.isTrue(oracle.aggregator.gtn(0));
    assert.isTrue(oracle.lastObservation.gt(oracle.initialObservation));

    const clock = await this.banksClient.getClock();
    const now = new BN(clock.unixTimestamp.toString());
    const expectedReading = oracle.aggregator.add(
      oracle.lastObservation.mul(now.sub(oracle.lastUpdatedTimestamp)),
    );

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(
      storedSale.twapStartAggregator.toString(),
      expectedReading.toString(),
    );
    assert.equal(storedSale.createdAtTimestamp.toString(), now.toString());
  });

  it("runs two sales of one token with different nonces, and sales of two tokens with the same nonce", async function () {
    const other = await setupDao(this);
    await this.mintTo(
      other.baseMint,
      seller.publicKey,
      this.payer,
      SELLER_BALANCE,
    );

    await initializeSale().rpc();
    await initializeSale({ nonce: new BN(1) }).rpc();
    await initializeSale({ dao: other.dao, baseMint: other.baseMint }).rpc();

    const firstSale = await otcSaleClient.getOtcSale({
      seller: seller.publicKey,
      baseMint,
      quoteMint,
      nonce: new BN(0),
    });
    assert.ok(firstSale.baseMint.equals(baseMint));
    assert.equal(firstSale.nonce.toString(), "0");

    const secondSale = await otcSaleClient.getOtcSale({
      seller: seller.publicKey,
      baseMint,
      quoteMint,
      nonce: new BN(1),
    });
    assert.ok(secondSale.baseMint.equals(baseMint));
    assert.equal(secondSale.nonce.toString(), "1");

    const otherTokenSale = await otcSaleClient.getOtcSale({
      seller: seller.publicKey,
      baseMint: other.baseMint,
      quoteMint,
      nonce: new BN(0),
    });
    assert.ok(otherTokenSale.baseMint.equals(other.baseMint));
    assert.ok(otherTokenSale.dao.equals(other.dao));
    assert.equal(otherTokenSale.nonce.toString(), "0");

    const sellerBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(sellerBalance.toString(), "0");
  });

  it("accepts both minimums at zero and a negative premium", async function () {
    await initializeSale({
      minBaseAmount: new BN(0),
      minQuoteAmount: new BN(0),
      minPremiumBps: -500,
    }).rpc();

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.minBaseAmount.toString(), "0");
    assert.equal(storedSale.minQuoteAmount.toString(), "0");
    assert.equal(storedSale.minPremiumBps, -500);
  });

  it("accepts terms at their limits", async function () {
    await initializeSale({
      minBaseAmount: new BN(1),
      maxBaseAmount: new BN(1),
      minPremiumBps: -10_000,
      minTwapWindowSeconds: DAY_IN_SECONDS,
      maxTwapWindowSeconds: DAY_IN_SECONDS + 1,
      fundingWindowSeconds: 1,
    }).rpc();

    await initializeSale({
      nonce: new BN(1),
      maxTwapWindowSeconds: 30 * DAY_IN_SECONDS,
      fundingWindowSeconds: 30 * DAY_IN_SECONDS,
    }).rpc();

    const lowestSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(lowestSale.minBaseAmount.toString(), "1");
    assert.equal(lowestSale.maxBaseAmount.toString(), "1");
    assert.equal(lowestSale.minPremiumBps, -10_000);
    assert.equal(lowestSale.minTwapWindowSeconds, DAY_IN_SECONDS);
    assert.equal(lowestSale.maxTwapWindowSeconds, DAY_IN_SECONDS + 1);
    assert.equal(lowestSale.fundingWindowSeconds, 1);

    const highestSale = await otcSaleClient.getOtcSale({
      seller: seller.publicKey,
      baseMint,
      quoteMint,
      nonce: new BN(1),
    });
    assert.equal(highestSale.maxTwapWindowSeconds, 30 * DAY_IN_SECONDS);
    assert.equal(highestSale.fundingWindowSeconds, 30 * DAY_IN_SECONDS);
  });

  it("lets the seller pay for the accounts itself", async function () {
    await this.mintTo(
      baseMint,
      this.payer.publicKey,
      this.payer,
      SELLER_BALANCE,
    );

    await otcSaleClient
      .initializeSaleIx({
        ...SALE_TERMS,
        nonce: new BN(0),
        authority,
        seller: this.payer.publicKey,
        dao,
        baseMint,
        quoteMint,
      })
      .rpc();

    const storedSale = await otcSaleClient.getOtcSale({
      seller: this.payer.publicKey,
      baseMint,
      quoteMint,
      nonce: new BN(0),
    });
    assert.ok(storedSale.seller.equals(this.payer.publicKey));
  });

  it("accepts vaults that already exist", async function () {
    await this.createTokenAccount(baseMint, otcSale);
    await this.createTokenAccount(quoteMint, otcSale);

    await initializeSale().rpc();

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(
      baseVaultBalance.toString(),
      SALE_TERMS.maxBaseAmount.toString(),
    );
  });

  it("keeps the version and the search fields at fixed offsets", async function () {
    await initializeSale().rpc();

    const account = await this.banksClient.getAccount(otcSale);
    const data = Buffer.from(account.data);

    assert.equal(data.length, 336);
    assert.equal(data.readUInt16LE(8), 0);
    assert.ok(new PublicKey(data.subarray(10, 42)).equals(seller.publicKey));
    assert.ok(new PublicKey(data.subarray(42, 74)).equals(baseMint));
  });

  it("rejects a max base amount of zero", async function () {
    const callbacks = expectError(
      "ZeroMaxBaseAmount",
      "Should have rejected an escrow of zero",
    );

    await initializeSale({
      minBaseAmount: new BN(0),
      maxBaseAmount: new BN(0),
    })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a min base amount above the max base amount", async function () {
    const callbacks = expectError(
      "MinBaseAmountAboveMax",
      "Should have rejected a minimum above the escrow",
    );

    await initializeSale({
      minBaseAmount: SALE_TERMS.maxBaseAmount.addn(1),
    })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a premium under -10,000", async function () {
    const callbacks = expectError(
      "MinPremiumTooLow",
      "Should have rejected a premium under -10,000",
    );

    await initializeSale({ minPremiumBps: -10_001 })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a shortest TWAP window under the floor", async function () {
    const callbacks = expectError(
      "MinTwapWindowTooShort",
      "Should have rejected a shortest window under one day",
    );

    await initializeSale({ minTwapWindowSeconds: DAY_IN_SECONDS - 1 })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a longest TWAP window over the cap", async function () {
    const callbacks = expectError(
      "MaxTwapWindowTooLong",
      "Should have rejected a longest window over 30 days",
    );

    await initializeSale({ maxTwapWindowSeconds: 30 * DAY_IN_SECONDS + 1 })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a longest TWAP window that is not above the shortest", async function () {
    const callbacks = expectError(
      "MaxTwapWindowNotAboveMin",
      "Should have rejected equal shortest and longest windows",
    );

    await initializeSale({
      maxTwapWindowSeconds: SALE_TERMS.minTwapWindowSeconds,
    })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a funding window of zero", async function () {
    const callbacks = expectError(
      "ZeroFundingWindow",
      "Should have rejected a funding window of zero",
    );

    await initializeSale({ fundingWindowSeconds: 0 })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a funding window over the cap", async function () {
    const callbacks = expectError(
      "FundingWindowTooLong",
      "Should have rejected a funding window over 30 days",
    );

    await initializeSale({ fundingWindowSeconds: 30 * DAY_IN_SECONDS + 1 })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a quote mint that is not USDC", async function () {
    const otherQuoteMint = await this.createMint(this.payer.publicKey, 6);
    const other = await setupDao(this, { quoteMint: otherQuoteMint });
    await this.mintTo(
      other.baseMint,
      seller.publicKey,
      this.payer,
      SELLER_BALANCE,
    );

    const callbacks = expectError(
      "InvalidQuoteMint",
      "Should have rejected a quote mint that is not USDC",
    );

    await initializeSale({
      dao: other.dao,
      baseMint: other.baseMint,
      quoteMint: otherQuoteMint,
    })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a DAO for another token", async function () {
    const other = await setupDao(this);

    const callbacks = expectError(
      "DaoMintMismatch",
      "Should have rejected a DAO with another base mint",
    );

    await initializeSale({ dao: other.dao })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a DAO with another quote mint", async function () {
    const otherQuoteMint = await this.createMint(this.payer.publicKey, 6);
    const other = await setupDao(this, { quoteMint: otherQuoteMint });
    await this.mintTo(
      other.baseMint,
      seller.publicKey,
      this.payer,
      SELLER_BALANCE,
    );

    const callbacks = expectError(
      "DaoMintMismatch",
      "Should have rejected a DAO with another quote mint",
    );

    await initializeSale({ dao: other.dao, baseMint: other.baseMint })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a DAO account that futarchy does not own", async function () {
    const callbacks = expectError(
      "AccountOwnedByWrongProgram",
      "Should have rejected a token mint in place of the DAO",
    );

    await initializeSale({ dao: baseMint })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a futarchy account that is not a DAO", async function () {
    const [ammPosition] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("amm_position"),
        dao.toBuffer(),
        this.payer.publicKey.toBuffer(),
      ],
      this.futarchy.getProgramId(),
    );

    const callbacks = expectError(
      "AccountDiscriminatorMismatch",
      "Should have rejected a liquidity position in place of the DAO",
    );

    await initializeSale({ dao: ammPosition })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a seller without enough tokens", async function () {
    await initializeSale({ maxBaseAmount: new BN(SELLER_BALANCE + 1) })
      .rpc()
      .then(
        () => assert.fail("Should have rejected a seller short of tokens"),
        (e) => assert.include(e.message, "custom program error: 0x1"),
      );
  });

  it("rejects a second sale with the same seller, mints and nonce", async function () {
    await initializeSale().rpc();

    await initializeSale()
      .rpc()
      .then(
        () => assert.fail("Should have rejected a repeated nonce"),
        (e) => assert.include(e.message, "custom program error: 0x0"),
      );
  });
}
