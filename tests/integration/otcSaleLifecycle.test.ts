import { OtcSaleClient, PriceMath } from "@metadaoproject/programs";
import { Keypair, PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { assert } from "chai";
import { LiteSVMProvider } from "../litesvm/index.js";
import {
  DAY_IN_SECONDS,
  SALE_PRICE,
  SALE_TERMS,
  giveUsdc,
  refillTestWalletUsdc,
  setupSale,
} from "../otcSale/utils.js";

const ONE_BUCK_PRICE = PriceMath.getAmmPrice(1, 6, 6);

// What every sale here puts in escrow: 1,000,000 tokens.
const ESCROW = SALE_TERMS.maxBaseAmount;
// The allocations of a priced sale: 400,000, 240,000 and 160,000 tokens, which cost 500,000, 300,000 and 200,000 USDC at 1.25. The other 200,000 tokens in escrow are allocated to nobody.
const ALICE_BASE_AMOUNT = new BN(400_000 * 10 ** 6);
const BOB_BASE_AMOUNT = new BN(240_000 * 10 ** 6);
const CAROL_BASE_AMOUNT = new BN(160_000 * 10 ** 6);

export default function suite() {
  let otcSaleClient: OtcSaleClient;
  let baseMint: PublicKey;
  let quoteMint: PublicKey;
  let dao: PublicKey;
  let seller: Keypair;
  let authority: Keypair;
  let otcSale: PublicKey;
  let burnUnsold: boolean;
  let alice: Keypair;
  let bob: Keypair;
  let carol: Keypair;
  // Pays towards an allocation that is not its own.
  let otherFunder: Keypair;

  // Starts a sale of 400,000 to 1,000,000 tokens for at least 600,000 USDC, with the starting terms unless overridden.
  async function startSale(
    ctx: Mocha.Context,
    terms: Partial<typeof SALE_TERMS> = {},
  ) {
    ({ baseMint, quoteMint, dao, seller, authority, otcSale } = await setupSale(
      ctx,
      terms,
    ));
    burnUnsold = terms.burnUnsold ?? SALE_TERMS.burnUnsold;
  }

  // Locks the price at 1.25 on day 4 of the TWAP window, which may run from 3 to 7 days.
  async function lockPriceOnDayFour(ctx: Mocha.Context) {
    await ctx.advanceBySeconds(4 * DAY_IN_SECONDS);
    await otcSaleClient
      .lockPriceIx({
        price: SALE_PRICE,
        authority: authority.publicKey,
        otcSale,
        dao,
      })
      .signers([authority])
      .rpc();
  }

  function setAllocation(recipient: PublicKey, baseAmount: BN) {
    return otcSaleClient
      .setAllocationIx({
        baseAmount,
        authority: authority.publicKey,
        otcSale,
        recipient,
      })
      .signers([authority]);
  }

  async function setAllocations() {
    await setAllocation(alice.publicKey, ALICE_BASE_AMOUNT).rpc();
    await setAllocation(bob.publicKey, BOB_BASE_AMOUNT).rpc();
    await setAllocation(carol.publicKey, CAROL_BASE_AMOUNT).rpc();
  }

  function getQuoteOwed(baseAmount: BN): BN {
    return otcSaleClient.getQuoteOwed({ baseAmount, price: SALE_PRICE });
  }

  // The tokens a fully paid allocation has bought.
  function getBaseBought(baseAmount: BN): BN {
    return otcSaleClient.getBaseBought({
      baseAmount,
      quoteFunded: getQuoteOwed(baseAmount),
      price: SALE_PRICE,
    });
  }

  function fund(funder: Keypair, recipient: PublicKey, quoteAmount: BN) {
    return otcSaleClient
      .fundIx({
        quoteAmount,
        otcSale,
        recipient,
        quoteMint,
        funder: funder.publicKey,
      })
      .signers([funder]);
  }

  // Moves to the funding deadline and decides the sale.
  async function finalizeSale(ctx: Mocha.Context) {
    await ctx.advanceBySeconds(SALE_TERMS.fundingWindowSeconds);
    await otcSaleClient.finalizeSaleIx({ otcSale }).rpc();
  }

  function claim(recipient: PublicKey) {
    return otcSaleClient.claimIx({ otcSale, recipient, baseMint });
  }

  function refund(recipient: PublicKey) {
    return otcSaleClient.refundIx({ otcSale, recipient, quoteMint });
  }

  function settleSeller() {
    return otcSaleClient.settleSellerIx({
      otcSale,
      seller: seller.publicKey,
      baseMint,
      quoteMint,
      burnUnsold,
    });
  }

  async function getBaseSupply(ctx: Mocha.Context): Promise<bigint> {
    const mint = await ctx.getMint(baseMint);

    return mint.supply;
  }

  async function assertVaultsEmpty(ctx: Mocha.Context) {
    const baseVaultBalance = await ctx.getTokenBalance(baseMint, otcSale);
    assert.equal(baseVaultBalance.toString(), "0");

    const quoteVaultBalance = await ctx.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), "0");
  }

  before(async function () {
    const provider = new LiteSVMProvider(this.context);
    this.otcSale = OtcSaleClient.createClient({
      provider: provider as any,
    });
    otcSaleClient = this.otcSale;
  });

  beforeEach(async function () {
    await refillTestWalletUsdc(this);

    alice = Keypair.generate();
    bob = Keypair.generate();
    carol = Keypair.generate();
    otherFunder = Keypair.generate();
  });

  it("sells 640,000 of 1,000,000 tokens for 800,000 USDC when two of three allocations are paid", async function () {
    await startSale(this);
    const supplyAtStart = await getBaseSupply(this);

    const baseVaultBalanceAtStart = await this.getTokenBalance(
      baseMint,
      otcSale,
    );
    assert.equal(baseVaultBalanceAtStart.toString(), ESCROW.toString());

    await lockPriceOnDayFour(this);

    // The token traded at 1.00 for the whole window, so 1.10 was the lowest price the sale's 10% premium allowed.
    const lockedSale = await otcSaleClient.fetchOtcSale(otcSale);
    const twap = lockedSale.twapEndAggregator
      .sub(lockedSale.twapStartAggregator)
      .div(
        lockedSale.priceLockedAtTimestamp.sub(lockedSale.createdAtTimestamp),
      );
    assert.equal(twap.toString(), ONE_BUCK_PRICE.toString());
    assert.equal(lockedSale.price.toString(), SALE_PRICE.toString());
    assert.isDefined(lockedSale.state.open);

    await setAllocations();

    const aliceOwed = getQuoteOwed(ALICE_BASE_AMOUNT);
    const bobOwed = getQuoteOwed(BOB_BASE_AMOUNT);
    assert.equal(aliceOwed.toString(), (500_000 * 10 ** 6).toString());
    assert.equal(bobOwed.toString(), (300_000 * 10 ** 6).toString());

    // Alice pays for her allocation. Bob pays a third of his and another wallet pays the rest. Carol pays nothing.
    const bobPayment = new BN(100_000 * 10 ** 6);
    const otherFunderPayment = bobOwed.sub(bobPayment);
    await giveUsdc(this, alice.publicKey, aliceOwed.toNumber());
    await giveUsdc(this, bob.publicKey, bobPayment.toNumber());
    await giveUsdc(this, otherFunder.publicKey, otherFunderPayment.toNumber());

    await fund(alice, alice.publicKey, aliceOwed).rpc();
    await fund(bob, bob.publicKey, bobPayment).rpc();
    await fund(otherFunder, bob.publicKey, otherFunderPayment).rpc();

    await finalizeSale(this);

    const aliceBought = getBaseBought(ALICE_BASE_AMOUNT);
    const bobBought = getBaseBought(BOB_BASE_AMOUNT);
    const baseSold = aliceBought.add(bobBought);
    const baseUnsold = ESCROW.sub(baseSold);
    const quoteRaised = aliceOwed.add(bobOwed);
    assert.equal(baseSold.toString(), (640_000 * 10 ** 6).toString());
    assert.equal(baseUnsold.toString(), (360_000 * 10 ** 6).toString());
    assert.equal(quoteRaised.toString(), (800_000 * 10 ** 6).toString());

    const finalizedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(finalizedSale.state.succeeded);
    assert.equal(finalizedSale.numAllocations, 3);
    assert.equal(
      finalizedSale.totalBaseAllocated.toString(),
      (800_000 * 10 ** 6).toString(),
    );
    assert.equal(finalizedSale.totalBaseSold.toString(), baseSold.toString());
    assert.equal(
      finalizedSale.totalQuoteFunded.toString(),
      quoteRaised.toString(),
    );

    await claim(alice.publicKey).rpc();
    await claim(bob.publicKey).rpc();
    await settleSeller().rpc();

    const aliceBaseBalance = await this.getTokenBalance(
      baseMint,
      alice.publicKey,
    );
    assert.equal(aliceBaseBalance.toString(), aliceBought.toString());

    const bobBaseBalance = await this.getTokenBalance(baseMint, bob.publicKey);
    assert.equal(bobBaseBalance.toString(), bobBought.toString());

    const carolBaseBalance = await this.getTokenBalance(
      baseMint,
      carol.publicKey,
    );
    assert.equal(carolBaseBalance.toString(), "0");

    const sellerBaseBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(sellerBaseBalance.toString(), baseUnsold.toString());

    const baseOutOfEscrow =
      aliceBaseBalance + bobBaseBalance + sellerBaseBalance;
    assert.equal(baseOutOfEscrow.toString(), ESCROW.toString());

    const supplyAtEnd = await getBaseSupply(this);
    assert.equal(supplyAtEnd.toString(), supplyAtStart.toString());

    const sellerQuoteBalance = await this.getTokenBalance(
      quoteMint,
      seller.publicKey,
    );
    assert.equal(sellerQuoteBalance.toString(), quoteRaised.toString());

    const aliceQuoteBalance = await this.getTokenBalance(
      quoteMint,
      alice.publicKey,
    );
    assert.equal(aliceQuoteBalance.toString(), "0");

    const bobQuoteBalance = await this.getTokenBalance(
      quoteMint,
      bob.publicKey,
    );
    assert.equal(bobQuoteBalance.toString(), "0");

    const otherFunderQuoteBalance = await this.getTokenBalance(
      quoteMint,
      otherFunder.publicKey,
    );
    assert.equal(otherFunderQuoteBalance.toString(), "0");

    await assertVaultsEmpty(this);

    const settledSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(settledSale.isSellerSettled, true);
  });

  it("refunds the one recipient who was paid for and burns the whole escrow when a sale set to burn fails", async function () {
    await startSale(this, { burnUnsold: true });
    const supplyAtStart = await getBaseSupply(this);

    await lockPriceOnDayFour(this);
    await setAllocations();

    const carolOwed = getQuoteOwed(CAROL_BASE_AMOUNT);
    assert.equal(carolOwed.toString(), (200_000 * 10 ** 6).toString());

    // Carol pays a quarter of her allocation and another wallet pays the rest. Alice and Bob pay nothing, so the sale raises 200,000 USDC of the 600,000 it needs.
    const carolPayment = new BN(50_000 * 10 ** 6);
    const otherFunderPayment = carolOwed.sub(carolPayment);
    await giveUsdc(this, carol.publicKey, carolPayment.toNumber());
    await giveUsdc(this, otherFunder.publicKey, otherFunderPayment.toNumber());

    await fund(carol, carol.publicKey, carolPayment).rpc();
    await fund(otherFunder, carol.publicKey, otherFunderPayment).rpc();

    await finalizeSale(this);

    const finalizedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(finalizedSale.state.failed);
    assert.equal(
      finalizedSale.totalBaseSold.toString(),
      CAROL_BASE_AMOUNT.toString(),
    );
    assert.equal(
      finalizedSale.totalQuoteFunded.toString(),
      carolOwed.toString(),
    );

    await refund(carol.publicKey).rpc();
    await settleSeller().rpc();

    // The refund goes to the recipient, whoever paid.
    const carolQuoteBalance = await this.getTokenBalance(
      quoteMint,
      carol.publicKey,
    );
    assert.equal(carolQuoteBalance.toString(), carolOwed.toString());

    const otherFunderQuoteBalance = await this.getTokenBalance(
      quoteMint,
      otherFunder.publicKey,
    );
    assert.equal(otherFunderQuoteBalance.toString(), "0");

    const sellerQuoteBalance = await this.getTokenBalance(
      quoteMint,
      seller.publicKey,
    );
    assert.equal(sellerQuoteBalance.toString(), "0");

    const carolBaseBalance = await this.getTokenBalance(
      baseMint,
      carol.publicKey,
    );
    assert.equal(carolBaseBalance.toString(), "0");

    const sellerBaseBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(sellerBaseBalance.toString(), "0");

    const supplyAtEnd = await getBaseSupply(this);
    const burned = supplyAtStart - supplyAtEnd;
    assert.equal(burned.toString(), ESCROW.toString());

    await assertVaultsEmpty(this);

    const settledSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(settledSale.isSellerSettled, true);
  });

  it("returns the whole escrow to the seller when no price is locked in time", async function () {
    await startSale(this);
    const supplyAtStart = await getBaseSupply(this);

    await this.advanceBySeconds(SALE_TERMS.maxTwapWindowSeconds + 1);
    await otcSaleClient.expireSaleIx({ otcSale }).rpc();

    const expiredSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(expiredSale.state.failed);
    assert.equal(expiredSale.price.toString(), "0");
    assert.equal(expiredSale.totalQuoteFunded.toString(), "0");

    await settleSeller().rpc();

    const sellerBaseBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(sellerBaseBalance.toString(), ESCROW.toString());

    const sellerQuoteBalance = await this.getTokenBalance(
      quoteMint,
      seller.publicKey,
    );
    assert.equal(sellerQuoteBalance.toString(), "0");

    const supplyAtEnd = await getBaseSupply(this);
    assert.equal(supplyAtEnd.toString(), supplyAtStart.toString());

    await assertVaultsEmpty(this);

    const settledSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(settledSale.isSellerSettled, true);
  });
}
