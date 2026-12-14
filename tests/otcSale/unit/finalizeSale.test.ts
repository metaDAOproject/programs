import { OtcSaleClient } from "@metadaoproject/programs";
import { Keypair, PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { assert } from "chai";
import { expectError } from "../../utils.js";
import {
  SALE_PRICE,
  SALE_TERMS,
  setAccountVersion,
  setupOpenSale,
  setupSale,
} from "../utils.js";

// The size of the suite's allocation: 640,000 tokens, which cost 800,000 USDC at 1.25.
const BASE_AMOUNT = new BN(640_000 * 10 ** 6);
// What the suite pays into it: 600,000 USDC, which buys 480,000 tokens.
const QUOTE_FUNDED = new BN(600_000 * 10 ** 6);
const BASE_SOLD = new BN(480_000 * 10 ** 6);

export default function suite() {
  let otcSaleClient: OtcSaleClient;
  let baseMint: PublicKey;
  let quoteMint: PublicKey;
  let authority: Keypair;
  let otcSale: PublicKey;
  let recipient: PublicKey;
  let allocation: PublicKey;

  function setAllocation(baseAmount: BN) {
    return otcSaleClient
      .setAllocationIx({
        baseAmount,
        authority: authority.publicKey,
        otcSale,
        recipient,
      })
      .signers([authority]);
  }

  // Pays USDC from the test wallet into the suite's allocation.
  function fund(quoteAmount: BN) {
    return otcSaleClient.fundIx({
      quoteAmount,
      otcSale,
      recipient,
      quoteMint,
    });
  }

  // Opens a sale with the given terms and pays 600,000 USDC into one allocation of 640,000 tokens. The funding window has just opened.
  async function setupFundedSale(
    ctx: Mocha.Context,
    terms: Partial<typeof SALE_TERMS> = {},
  ) {
    ({ baseMint, quoteMint, authority, otcSale } = await setupOpenSale(
      ctx,
      terms,
    ));

    recipient = Keypair.generate().publicKey;
    allocation = otcSaleClient.getAllocationAddress({ otcSale, recipient });
    await setAllocation(BASE_AMOUNT).rpc();
    await fund(QUOTE_FUNDED).rpc();
  }

  before(async function () {
    otcSaleClient = this.otcSale;
  });

  it("succeeds with both minimums met exactly and moves no funds", async function () {
    await setupFundedSale(this, {
      minBaseAmount: BASE_SOLD,
      minQuoteAmount: QUOTE_FUNDED,
    });
    await this.advanceBySeconds(SALE_TERMS.fundingWindowSeconds);

    await otcSaleClient.finalizeSaleIx({ otcSale }).rpc();

    const baseBought = otcSaleClient.getBaseBought({
      baseAmount: BASE_AMOUNT,
      quoteFunded: QUOTE_FUNDED,
      price: SALE_PRICE,
    });
    assert.equal(baseBought.toString(), BASE_SOLD.toString());

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(storedSale.state.succeeded);
    assert.equal(storedSale.totalBaseSold.toString(), baseBought.toString());
    assert.equal(
      storedSale.totalQuoteFunded.toString(),
      QUOTE_FUNDED.toString(),
    );
    assert.equal(
      storedSale.totalBaseAllocated.toString(),
      BASE_AMOUNT.toString(),
    );
    assert.equal(storedSale.isSellerSettled, false);
    assert.equal(storedSale.seqNum.toString(), "4");

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(
      storedAllocation.quoteFunded.toString(),
      QUOTE_FUNDED.toString(),
    );
    assert.equal(storedAllocation.isSettled, false);

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(
      baseVaultBalance.toString(),
      SALE_TERMS.maxBaseAmount.toString(),
    );

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), QUOTE_FUNDED.toString());
  });

  it("fails with tokens sold one short and moves no funds", async function () {
    await setupFundedSale(this, {
      minBaseAmount: BASE_SOLD.addn(1),
      minQuoteAmount: QUOTE_FUNDED,
    });
    await this.advanceBySeconds(SALE_TERMS.fundingWindowSeconds);

    await otcSaleClient.finalizeSaleIx({ otcSale }).rpc();

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(storedSale.state.failed);
    assert.equal(storedSale.totalBaseSold.toString(), BASE_SOLD.toString());
    assert.equal(
      storedSale.totalQuoteFunded.toString(),
      QUOTE_FUNDED.toString(),
    );
    assert.equal(storedSale.isSellerSettled, false);
    assert.equal(storedSale.seqNum.toString(), "4");

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(
      storedAllocation.quoteFunded.toString(),
      QUOTE_FUNDED.toString(),
    );
    assert.equal(storedAllocation.isSettled, false);

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(
      baseVaultBalance.toString(),
      SALE_TERMS.maxBaseAmount.toString(),
    );

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), QUOTE_FUNDED.toString());
  });

  it("fails with USDC one short", async function () {
    await setupFundedSale(this, {
      minBaseAmount: BASE_SOLD,
      minQuoteAmount: QUOTE_FUNDED.addn(1),
    });
    await this.advanceBySeconds(SALE_TERMS.fundingWindowSeconds);

    await otcSaleClient.finalizeSaleIx({ otcSale }).rpc();

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(storedSale.state.failed);
    assert.equal(storedSale.totalBaseSold.toString(), BASE_SOLD.toString());
    assert.equal(
      storedSale.totalQuoteFunded.toString(),
      QUOTE_FUNDED.toString(),
    );
  });

  it("succeeds with both minimums at zero and nothing sold", async function () {
    ({ baseMint, quoteMint, otcSale } = await setupOpenSale(this, {
      minBaseAmount: new BN(0),
      minQuoteAmount: new BN(0),
    }));
    await this.advanceBySeconds(SALE_TERMS.fundingWindowSeconds);

    await otcSaleClient.finalizeSaleIx({ otcSale }).rpc();

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(storedSale.state.succeeded);
    assert.equal(storedSale.totalBaseAllocated.toString(), "0");
    assert.equal(storedSale.totalBaseSold.toString(), "0");
    assert.equal(storedSale.totalQuoteFunded.toString(), "0");
    assert.equal(storedSale.seqNum.toString(), "2");

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(
      baseVaultBalance.toString(),
      SALE_TERMS.maxBaseAmount.toString(),
    );

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), "0");
  });

  it("accepts a call long after the funding deadline", async function () {
    await setupFundedSale(this);
    await this.advanceBySeconds(2 * SALE_TERMS.fundingWindowSeconds);

    await otcSaleClient.finalizeSaleIx({ otcSale }).rpc();

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(storedSale.state.succeeded);
  });

  it("leaves a succeeded sale that set_allocation and fund reject", async function () {
    await setupFundedSale(this);
    await this.advanceBySeconds(SALE_TERMS.fundingWindowSeconds);
    await otcSaleClient.finalizeSaleIx({ otcSale }).rpc();

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(storedSale.state.succeeded);

    const resize = expectError(
      "SaleNotOpen",
      "Should have rejected a resize on a sale that succeeded",
    );

    await setAllocation(BASE_SOLD).rpc().then(resize[0], resize[1]);

    const payment = expectError(
      "SaleNotOpen",
      "Should have rejected a payment into a sale that succeeded",
    );

    await fund(new BN(100_000 * 10 ** 6))
      .rpc()
      .then(payment[0], payment[1]);
  });

  it("leaves a failed sale that set_allocation and fund reject", async function () {
    await setupFundedSale(this, { minQuoteAmount: QUOTE_FUNDED.addn(1) });
    await this.advanceBySeconds(SALE_TERMS.fundingWindowSeconds);
    await otcSaleClient.finalizeSaleIx({ otcSale }).rpc();

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(storedSale.state.failed);

    const resize = expectError(
      "SaleNotOpen",
      "Should have rejected a resize on a sale that failed",
    );

    await setAllocation(BASE_SOLD).rpc().then(resize[0], resize[1]);

    const payment = expectError(
      "SaleNotOpen",
      "Should have rejected a payment into a sale that failed",
    );

    await fund(new BN(100_000 * 10 ** 6))
      .rpc()
      .then(payment[0], payment[1]);
  });

  it("rejects a call one second before the funding deadline", async function () {
    await setupFundedSale(this);
    await this.advanceBySeconds(SALE_TERMS.fundingWindowSeconds - 1);

    const callbacks = expectError(
      "FundingDeadlineNotReached",
      "Should have rejected a call in the last second of funding",
    );

    await otcSaleClient
      .finalizeSaleIx({ otcSale })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale that is awaiting its price", async function () {
    ({ otcSale } = await setupSale(this));

    const callbacks = expectError(
      "SaleNotOpen",
      "Should have rejected a sale whose price is not locked",
    );

    await otcSaleClient
      .finalizeSaleIx({ otcSale })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a second call", async function () {
    await setupFundedSale(this);
    await this.advanceBySeconds(SALE_TERMS.fundingWindowSeconds);
    await otcSaleClient.finalizeSaleIx({ otcSale }).rpc();

    const callbacks = expectError(
      "SaleNotOpen",
      "Should have rejected a sale that is already decided",
    );

    await otcSaleClient
      .finalizeSaleIx({ otcSale })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale account with another version", async function () {
    await setupFundedSale(this);
    await this.advanceBySeconds(SALE_TERMS.fundingWindowSeconds);
    await setAccountVersion(this, otcSale, 1);

    const callbacks = expectError(
      "InvalidSaleVersion",
      "Should have rejected a sale at version 1",
    );

    await otcSaleClient
      .finalizeSaleIx({ otcSale })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });
}
