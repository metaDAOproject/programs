import { OtcSaleClient } from "@metadaoproject/programs";
import {
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  Transaction,
} from "@solana/web3.js";
import * as token from "@solana/spl-token";
import BN from "bn.js";
import { assert } from "chai";
import { createAccount } from "../../litesvm/index.js";
import { expectError } from "../../utils.js";
import {
  SALE_PRICE,
  SALE_TERMS,
  giveSol,
  giveUsdc,
  setAccountVersion,
  setupOpenSale,
  setupSale,
} from "../utils.js";

type SettleSellerParams = Parameters<OtcSaleClient["settleSellerIx"]>[0];

// The size of the suite's allocation: 640,000 tokens, which cost 800,000 USDC at 1.25.
const BASE_AMOUNT = new BN(640_000 * 10 ** 6);
// The payment that fails the suite's sale: 500,000 USDC, short of the 600,000 the sale must raise.
const FAILING_PAYMENT = new BN(500_000 * 10 ** 6);

export default function suite() {
  let otcSaleClient: OtcSaleClient;
  let baseMint: PublicKey;
  let quoteMint: PublicKey;
  let seller: Keypair;
  let authority: Keypair;
  let otcSale: PublicKey;
  let burnUnsold: boolean;
  let recipient: PublicKey;
  // What the suite's allocation costs in full, and what a sale that sold only that allocation has left.
  let quoteOwed: BN;
  let baseUnsold: BN;

  // Sets the size of the suite recipient's allocation.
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

  function claim() {
    return otcSaleClient.claimIx({ otcSale, recipient, baseMint });
  }

  function refund() {
    return otcSaleClient.refundIx({ otcSale, recipient, quoteMint });
  }

  // Builds a settlement of the suite's sale, with the token accounts its terms call for. The test wallet pays.
  function settleSeller(overrides: Partial<SettleSellerParams> = {}) {
    return otcSaleClient.settleSellerIx({
      otcSale,
      seller: seller.publicKey,
      baseMint,
      quoteMint,
      burnUnsold,
      ...overrides,
    });
  }

  // Creates a sale that is waiting for its price, with the starting terms unless overridden.
  async function setupUnpricedSale(
    ctx: Mocha.Context,
    terms: Partial<typeof SALE_TERMS> = {},
  ) {
    ({ baseMint, quoteMint, seller, authority, otcSale } = await setupSale(
      ctx,
      terms,
    ));
    burnUnsold = terms.burnUnsold ?? SALE_TERMS.burnUnsold;
  }

  // Lets the longest TWAP window of a new sale pass with no price, and expires the sale.
  async function setupExpiredSale(
    ctx: Mocha.Context,
    terms: Partial<typeof SALE_TERMS> = {},
  ) {
    await setupUnpricedSale(ctx, terms);
    await ctx.advanceBySeconds(SALE_TERMS.maxTwapWindowSeconds + 1);
    await otcSaleClient.expireSaleIx({ otcSale }).rpc();
  }

  // Opens a sale with the starting terms unless overridden, and gives the suite's recipient an allocation of 640,000 tokens.
  async function setupAllocatedSale(
    ctx: Mocha.Context,
    terms: Partial<typeof SALE_TERMS> = {},
  ) {
    ({ baseMint, quoteMint, seller, authority, otcSale } = await setupOpenSale(
      ctx,
      terms,
    ));
    burnUnsold = terms.burnUnsold ?? SALE_TERMS.burnUnsold;

    recipient = Keypair.generate().publicKey;
    await setAllocation(BASE_AMOUNT).rpc();
  }

  // Moves to the funding deadline and decides the suite's sale.
  async function finalizeSale(ctx: Mocha.Context) {
    await ctx.advanceBySeconds(SALE_TERMS.fundingWindowSeconds);
    await otcSaleClient.finalizeSaleIx({ otcSale }).rpc();
  }

  // Pays the suite's allocation in full and decides the sale, which succeeds with 360,000 tokens unsold.
  async function succeedSale(ctx: Mocha.Context) {
    await fund(quoteOwed).rpc();
    await finalizeSale(ctx);
  }

  // Pays 500,000 USDC into the suite's allocation and decides the sale, which fails.
  async function failSale(ctx: Mocha.Context) {
    await fund(FAILING_PAYMENT).rpc();
    await finalizeSale(ctx);
  }

  async function getBaseSupply(ctx: Mocha.Context): Promise<bigint> {
    const mint = await ctx.getMint(baseMint);

    return mint.supply;
  }

  // Closes the token account the seller escrowed from, which the escrow left empty.
  async function closeSellerBaseAccount(ctx: Mocha.Context) {
    const closeTx = new Transaction().add(
      token.createCloseAccountInstruction(
        token.getAssociatedTokenAddressSync(baseMint, seller.publicKey, true),
        ctx.payer.publicKey,
        seller.publicKey,
      ),
    );
    const [blockhash] = await ctx.banksClient.getLatestBlockhash();
    closeTx.recentBlockhash = blockhash;
    closeTx.feePayer = ctx.payer.publicKey;
    closeTx.sign(ctx.payer, seller);
    await ctx.banksClient.processTransaction(closeTx);
  }

  before(async function () {
    otcSaleClient = this.otcSale;

    quoteOwed = otcSaleClient.getQuoteOwed({
      baseAmount: BASE_AMOUNT,
      price: SALE_PRICE,
    });
    const baseBought = otcSaleClient.getBaseBought({
      baseAmount: BASE_AMOUNT,
      quoteFunded: quoteOwed,
      price: SALE_PRICE,
    });
    baseUnsold = SALE_TERMS.maxBaseAmount.sub(baseBought);
  });

  it("sends the seller the raised USDC and the unsold tokens after a success", async function () {
    await setupAllocatedSale(this);
    await succeedSale(this);
    const supplyBeforeSettlement = await getBaseSupply(this);

    await settleSeller().rpc();

    assert.equal(quoteOwed.toString(), (800_000 * 10 ** 6).toString());
    assert.equal(baseUnsold.toString(), (360_000 * 10 ** 6).toString());

    const sellerBaseBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(sellerBaseBalance.toString(), baseUnsold.toString());

    const sellerQuoteBalance = await this.getTokenBalance(
      quoteMint,
      seller.publicKey,
    );
    assert.equal(sellerQuoteBalance.toString(), quoteOwed.toString());

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(baseVaultBalance.toString(), BASE_AMOUNT.toString());

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), "0");

    const supplyAfterSettlement = await getBaseSupply(this);
    assert.equal(
      supplyAfterSettlement.toString(),
      supplyBeforeSettlement.toString(),
    );

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.isSellerSettled, true);
    assert.isDefined(storedSale.state.succeeded);
    assert.equal(
      storedSale.totalBaseAllocated.toString(),
      BASE_AMOUNT.toString(),
    );
    assert.equal(storedSale.totalBaseSold.toString(), BASE_AMOUNT.toString());
    assert.equal(storedSale.totalQuoteFunded.toString(), quoteOwed.toString());
    assert.equal(storedSale.numAllocations, 1);
    assert.equal(storedSale.seqNum.toString(), "5");

    const storedAllocation = await otcSaleClient.getAllocation({
      otcSale,
      recipient,
    });
    assert.equal(storedAllocation.isSettled, false);
  });

  it("sends the same amounts after a success when the claim came first", async function () {
    await setupAllocatedSale(this);
    await succeedSale(this);
    await claim().rpc();

    await settleSeller().rpc();

    const sellerBaseBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(sellerBaseBalance.toString(), baseUnsold.toString());

    const sellerQuoteBalance = await this.getTokenBalance(
      quoteMint,
      seller.publicKey,
    );
    assert.equal(sellerQuoteBalance.toString(), quoteOwed.toString());

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(baseVaultBalance.toString(), "0");

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), "0");
  });

  it("leaves the tokens a claim is owed when it runs before the claim", async function () {
    await setupAllocatedSale(this);
    await succeedSale(this);
    await settleSeller().rpc();

    await claim().rpc();

    const recipientBalance = await this.getTokenBalance(baseMint, recipient);
    assert.equal(recipientBalance.toString(), BASE_AMOUNT.toString());

    const sellerBaseBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(sellerBaseBalance.toString(), baseUnsold.toString());

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(baseVaultBalance.toString(), "0");

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), "0");
  });

  it("counts the tokens a part payment did not buy as unsold", async function () {
    await setupAllocatedSale(this);
    // 600,000 USDC and one atom pay for 480,000 tokens and four fifths of a token atom.
    const payment = new BN(600_000 * 10 ** 6 + 1);
    await fund(payment).rpc();
    await finalizeSale(this);

    await settleSeller().rpc();
    await claim().rpc();

    const baseBought = otcSaleClient.getBaseBought({
      baseAmount: BASE_AMOUNT,
      quoteFunded: payment,
      price: SALE_PRICE,
    });
    assert.equal(baseBought.toString(), (480_000 * 10 ** 6).toString());

    const sellerBaseBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(
      sellerBaseBalance.toString(),
      SALE_TERMS.maxBaseAmount.sub(baseBought).toString(),
    );

    const sellerQuoteBalance = await this.getTokenBalance(
      quoteMint,
      seller.publicKey,
    );
    assert.equal(sellerQuoteBalance.toString(), payment.toString());

    const recipientBalance = await this.getTokenBalance(baseMint, recipient);
    assert.equal(recipientBalance.toString(), baseBought.toString());

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(baseVaultBalance.toString(), "0");

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), "0");
  });

  it("sends the seller no tokens when the whole escrow was sold", async function () {
    await setupAllocatedSale(this);
    await setAllocation(SALE_TERMS.maxBaseAmount).rpc();
    const escrowCost = otcSaleClient.getQuoteOwed({
      baseAmount: SALE_TERMS.maxBaseAmount,
      price: SALE_PRICE,
    });
    await fund(escrowCost).rpc();
    await finalizeSale(this);

    await settleSeller().rpc();

    const sellerBaseBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(sellerBaseBalance.toString(), "0");

    const sellerQuoteBalance = await this.getTokenBalance(
      quoteMint,
      seller.publicKey,
    );
    assert.equal(sellerQuoteBalance.toString(), escrowCost.toString());

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(
      baseVaultBalance.toString(),
      SALE_TERMS.maxBaseAmount.toString(),
    );

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.isSellerSettled, true);
  });

  it("sends the seller the whole escrow when a sale succeeded with nothing sold", async function () {
    await setupAllocatedSale(this, {
      minBaseAmount: new BN(0),
      minQuoteAmount: new BN(0),
    });
    await finalizeSale(this);

    await settleSeller().rpc();

    const sellerBaseBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(
      sellerBaseBalance.toString(),
      SALE_TERMS.maxBaseAmount.toString(),
    );

    const sellerQuoteBalance = await this.getTokenBalance(
      quoteMint,
      seller.publicKey,
    );
    assert.equal(sellerQuoteBalance.toString(), "0");

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(baseVaultBalance.toString(), "0");

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.isSellerSettled, true);
    assert.isDefined(storedSale.state.succeeded);
  });

  it("sends the seller the whole escrow and no USDC after a failure", async function () {
    await setupAllocatedSale(this);
    await failSale(this);

    await settleSeller().rpc();

    const sellerBaseBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(
      sellerBaseBalance.toString(),
      SALE_TERMS.maxBaseAmount.toString(),
    );

    const sellerQuoteBalance = await this.getTokenBalance(
      quoteMint,
      seller.publicKey,
    );
    assert.equal(sellerQuoteBalance.toString(), "0");

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(baseVaultBalance.toString(), "0");

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), FAILING_PAYMENT.toString());

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.isSellerSettled, true);
    assert.isDefined(storedSale.state.failed);
    assert.equal(
      storedSale.totalQuoteFunded.toString(),
      FAILING_PAYMENT.toString(),
    );
    assert.equal(storedSale.numAllocations, 1);
    assert.equal(storedSale.seqNum.toString(), "5");

    const storedAllocation = await otcSaleClient.getAllocation({
      otcSale,
      recipient,
    });
    assert.equal(storedAllocation.isSettled, false);
  });

  it("sends the same amounts after a failure when the refund came first", async function () {
    await setupAllocatedSale(this);
    await failSale(this);
    await refund().rpc();

    await settleSeller().rpc();

    const sellerBaseBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(
      sellerBaseBalance.toString(),
      SALE_TERMS.maxBaseAmount.toString(),
    );

    const sellerQuoteBalance = await this.getTokenBalance(
      quoteMint,
      seller.publicKey,
    );
    assert.equal(sellerQuoteBalance.toString(), "0");

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(baseVaultBalance.toString(), "0");

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), "0");
  });

  it("leaves the USDC a refund is owed when it runs before the refund", async function () {
    await setupAllocatedSale(this);
    await failSale(this);
    await settleSeller().rpc();

    await refund().rpc();

    const recipientBalance = await this.getTokenBalance(quoteMint, recipient);
    assert.equal(recipientBalance.toString(), FAILING_PAYMENT.toString());

    const sellerQuoteBalance = await this.getTokenBalance(
      quoteMint,
      seller.publicKey,
    );
    assert.equal(sellerQuoteBalance.toString(), "0");

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(baseVaultBalance.toString(), "0");

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), "0");
  });

  it("sends the seller the whole escrow after an expiry", async function () {
    await setupExpiredSale(this);

    await settleSeller().rpc();

    const sellerBaseBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(
      sellerBaseBalance.toString(),
      SALE_TERMS.maxBaseAmount.toString(),
    );

    const sellerQuoteBalance = await this.getTokenBalance(
      quoteMint,
      seller.publicKey,
    );
    assert.equal(sellerQuoteBalance.toString(), "0");

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(baseVaultBalance.toString(), "0");

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.isSellerSettled, true);
    assert.isDefined(storedSale.state.failed);
    assert.equal(storedSale.price.toString(), "0");
    assert.equal(storedSale.seqNum.toString(), "2");
  });

  it("adds to token accounts the seller already holds a balance in", async function () {
    await setupAllocatedSale(this);
    const heldBeforeSettlement = new BN(100 * 10 ** 6);
    await this.mintTo(
      baseMint,
      seller.publicKey,
      this.payer,
      heldBeforeSettlement.toNumber(),
    );
    await giveUsdc(this, seller.publicKey, heldBeforeSettlement.toNumber());
    await succeedSale(this);

    await settleSeller().rpc();

    const sellerBaseBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(
      sellerBaseBalance.toString(),
      heldBeforeSettlement.add(baseUnsold).toString(),
    );

    const sellerQuoteBalance = await this.getTokenBalance(
      quoteMint,
      seller.publicKey,
    );
    assert.equal(
      sellerQuoteBalance.toString(),
      heldBeforeSettlement.add(quoteOwed).toString(),
    );
  });

  it("creates the seller's token accounts when they are missing and takes their rent from the payer", async function () {
    await setupAllocatedSale(this);
    await succeedSale(this);
    await closeSellerBaseAccount(this);
    const sellerBaseAddress = token.getAssociatedTokenAddressSync(
      baseMint,
      seller.publicKey,
      true,
    );
    const sellerQuoteAddress = token.getAssociatedTokenAddressSync(
      quoteMint,
      seller.publicKey,
      true,
    );
    const baseAccountBeforeSettlement =
      await this.banksClient.getAccount(sellerBaseAddress);
    assert.isNull(baseAccountBeforeSettlement);
    const quoteAccountBeforeSettlement =
      await this.banksClient.getAccount(sellerQuoteAddress);
    assert.isNull(quoteAccountBeforeSettlement);
    const rentPayer = Keypair.generate();
    giveSol(this, rentPayer.publicKey, LAMPORTS_PER_SOL);

    // The test wallet pays the fee, so the rent is all that leaves the payer.
    await settleSeller({ payer: rentPayer.publicKey })
      .signers([rentPayer])
      .rpc();

    const sellerBaseAccount =
      await this.banksClient.getAccount(sellerBaseAddress);
    const sellerQuoteAccount =
      await this.banksClient.getAccount(sellerQuoteAddress);
    const rentPaid =
      BigInt(sellerBaseAccount.lamports) + BigInt(sellerQuoteAccount.lamports);
    assert.isAbove(sellerBaseAccount.lamports, 0);
    assert.isAbove(sellerQuoteAccount.lamports, 0);

    const rentPayerBalance = await this.banksClient.getBalance(
      rentPayer.publicKey,
    );
    assert.equal(
      rentPayerBalance.toString(),
      (BigInt(LAMPORTS_PER_SOL) - rentPaid).toString(),
    );

    const sellerBaseBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(sellerBaseBalance.toString(), baseUnsold.toString());

    const sellerQuoteBalance = await this.getTokenBalance(
      quoteMint,
      seller.publicKey,
    );
    assert.equal(sellerQuoteBalance.toString(), quoteOwed.toString());
  });

  it("can be called by a wallet with no role in the sale", async function () {
    await setupAllocatedSale(this);
    await succeedSale(this);
    const stranger = Keypair.generate();
    giveSol(this, stranger.publicKey, LAMPORTS_PER_SOL);

    // The stranger pays the fee and the rent, and is the only signer of the transaction.
    const settleTx = await settleSeller({
      payer: stranger.publicKey,
    }).transaction();
    const [blockhash] = await this.banksClient.getLatestBlockhash();
    settleTx.recentBlockhash = blockhash;
    settleTx.feePayer = stranger.publicKey;
    settleTx.sign(stranger);
    await this.banksClient.processTransaction(settleTx);

    const sellerBaseBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(sellerBaseBalance.toString(), baseUnsold.toString());

    const sellerQuoteBalance = await this.getTokenBalance(
      quoteMint,
      seller.publicKey,
    );
    assert.equal(sellerQuoteBalance.toString(), quoteOwed.toString());

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.isSellerSettled, true);
  });

  it("burns the unsold tokens and sends the seller the raised USDC after a success", async function () {
    await setupAllocatedSale(this, { burnUnsold: true });
    await succeedSale(this);
    const supplyBeforeSettlement = await getBaseSupply(this);

    await settleSeller().rpc();

    const supplyAfterSettlement = await getBaseSupply(this);
    const burned = supplyBeforeSettlement - supplyAfterSettlement;
    assert.equal(burned.toString(), baseUnsold.toString());

    const sellerBaseBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(sellerBaseBalance.toString(), "0");

    const sellerQuoteBalance = await this.getTokenBalance(
      quoteMint,
      seller.publicKey,
    );
    assert.equal(sellerQuoteBalance.toString(), quoteOwed.toString());

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(baseVaultBalance.toString(), BASE_AMOUNT.toString());

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), "0");

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.isSellerSettled, true);
    assert.isDefined(storedSale.state.succeeded);
    assert.equal(storedSale.totalBaseSold.toString(), BASE_AMOUNT.toString());
    assert.equal(storedSale.totalQuoteFunded.toString(), quoteOwed.toString());
    assert.equal(storedSale.seqNum.toString(), "5");
  });

  it("burns the same amount after a success when the claim came first", async function () {
    await setupAllocatedSale(this, { burnUnsold: true });
    await succeedSale(this);
    await claim().rpc();
    const supplyBeforeSettlement = await getBaseSupply(this);

    await settleSeller().rpc();

    const supplyAfterSettlement = await getBaseSupply(this);
    const burned = supplyBeforeSettlement - supplyAfterSettlement;
    assert.equal(burned.toString(), baseUnsold.toString());

    const sellerQuoteBalance = await this.getTokenBalance(
      quoteMint,
      seller.publicKey,
    );
    assert.equal(sellerQuoteBalance.toString(), quoteOwed.toString());

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(baseVaultBalance.toString(), "0");

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), "0");
  });

  it("leaves the tokens a claim is owed when it burns before the claim", async function () {
    await setupAllocatedSale(this, { burnUnsold: true });
    await succeedSale(this);
    await settleSeller().rpc();

    await claim().rpc();

    const recipientBalance = await this.getTokenBalance(baseMint, recipient);
    assert.equal(recipientBalance.toString(), BASE_AMOUNT.toString());

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(baseVaultBalance.toString(), "0");

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), "0");
  });

  it("burns nothing when the whole escrow was sold", async function () {
    await setupAllocatedSale(this, { burnUnsold: true });
    await setAllocation(SALE_TERMS.maxBaseAmount).rpc();
    const escrowCost = otcSaleClient.getQuoteOwed({
      baseAmount: SALE_TERMS.maxBaseAmount,
      price: SALE_PRICE,
    });
    await fund(escrowCost).rpc();
    await finalizeSale(this);
    const supplyBeforeSettlement = await getBaseSupply(this);

    await settleSeller().rpc();

    const supplyAfterSettlement = await getBaseSupply(this);
    assert.equal(
      supplyAfterSettlement.toString(),
      supplyBeforeSettlement.toString(),
    );

    const sellerQuoteBalance = await this.getTokenBalance(
      quoteMint,
      seller.publicKey,
    );
    assert.equal(sellerQuoteBalance.toString(), escrowCost.toString());

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(
      baseVaultBalance.toString(),
      SALE_TERMS.maxBaseAmount.toString(),
    );

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.isSellerSettled, true);
  });

  it("burns the whole escrow and sends no USDC after a failure", async function () {
    await setupAllocatedSale(this, { burnUnsold: true });
    await failSale(this);
    const supplyBeforeSettlement = await getBaseSupply(this);

    await settleSeller().rpc();

    const supplyAfterSettlement = await getBaseSupply(this);
    const burned = supplyBeforeSettlement - supplyAfterSettlement;
    assert.equal(burned.toString(), SALE_TERMS.maxBaseAmount.toString());

    const sellerBaseBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(sellerBaseBalance.toString(), "0");

    const sellerQuoteBalance = await this.getTokenBalance(
      quoteMint,
      seller.publicKey,
    );
    assert.equal(sellerQuoteBalance.toString(), "0");

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(baseVaultBalance.toString(), "0");

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), FAILING_PAYMENT.toString());

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.isSellerSettled, true);
    assert.isDefined(storedSale.state.failed);
    assert.equal(storedSale.seqNum.toString(), "5");
  });

  it("burns the whole escrow after a failure when the refund came first", async function () {
    await setupAllocatedSale(this, { burnUnsold: true });
    await failSale(this);
    await refund().rpc();
    const supplyBeforeSettlement = await getBaseSupply(this);

    await settleSeller().rpc();

    const supplyAfterSettlement = await getBaseSupply(this);
    const burned = supplyBeforeSettlement - supplyAfterSettlement;
    assert.equal(burned.toString(), SALE_TERMS.maxBaseAmount.toString());

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(baseVaultBalance.toString(), "0");

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), "0");
  });

  it("leaves the USDC a refund is owed when it burns before the refund", async function () {
    await setupAllocatedSale(this, { burnUnsold: true });
    await failSale(this);
    await settleSeller().rpc();

    await refund().rpc();

    const recipientBalance = await this.getTokenBalance(quoteMint, recipient);
    assert.equal(recipientBalance.toString(), FAILING_PAYMENT.toString());

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(baseVaultBalance.toString(), "0");

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), "0");
  });

  it("burns the whole escrow after an expiry", async function () {
    await setupExpiredSale(this, { burnUnsold: true });
    const supplyBeforeSettlement = await getBaseSupply(this);

    await settleSeller().rpc();

    const supplyAfterSettlement = await getBaseSupply(this);
    const burned = supplyBeforeSettlement - supplyAfterSettlement;
    assert.equal(burned.toString(), SALE_TERMS.maxBaseAmount.toString());

    const sellerBaseBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(sellerBaseBalance.toString(), "0");

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(baseVaultBalance.toString(), "0");

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.isSellerSettled, true);
    assert.isDefined(storedSale.state.failed);
    assert.equal(storedSale.seqNum.toString(), "2");
  });

  it("burns for a seller that has no token account for the sold token, and creates none", async function () {
    await setupAllocatedSale(this, { burnUnsold: true });
    await succeedSale(this);
    await closeSellerBaseAccount(this);
    const supplyBeforeSettlement = await getBaseSupply(this);

    await settleSeller().rpc();

    const supplyAfterSettlement = await getBaseSupply(this);
    const burned = supplyBeforeSettlement - supplyAfterSettlement;
    assert.equal(burned.toString(), baseUnsold.toString());

    const sellerBaseAccount = await this.banksClient.getAccount(
      token.getAssociatedTokenAddressSync(baseMint, seller.publicKey, true),
    );
    assert.isNull(sellerBaseAccount);
  });

  it("rejects a sale that is awaiting its price", async function () {
    await setupUnpricedSale(this);

    const callbacks = expectError(
      "SaleNotFinal",
      "Should have rejected a sale with no price and no expiry",
    );

    await settleSeller().rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale that is open", async function () {
    await setupAllocatedSale(this);
    await fund(quoteOwed).rpc();

    const callbacks = expectError(
      "SaleNotFinal",
      "Should have rejected a sale that is still taking payments",
    );

    await settleSeller().rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale past its funding deadline that was not finalized", async function () {
    await setupAllocatedSale(this);
    await fund(quoteOwed).rpc();
    await this.advanceBySeconds(SALE_TERMS.fundingWindowSeconds);

    const callbacks = expectError(
      "SaleNotFinal",
      "Should have rejected a sale whose outcome is not decided",
    );

    await settleSeller().rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a second call", async function () {
    await setupAllocatedSale(this);
    await succeedSale(this);
    await settleSeller().rpc();

    const callbacks = expectError(
      "SellerAlreadySettled",
      "Should have rejected paying the seller twice",
    );

    await settleSeller().rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a second call on a sale that burns its unsold tokens", async function () {
    await setupAllocatedSale(this, { burnUnsold: true });
    await succeedSale(this);
    await settleSeller().rpc();

    const callbacks = expectError(
      "SellerAlreadySettled",
      "Should have rejected burning the tokens the claim is owed",
    );

    await settleSeller().rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a second call after a failure", async function () {
    await setupAllocatedSale(this);
    await failSale(this);
    await settleSeller().rpc();

    const callbacks = expectError(
      "SellerAlreadySettled",
      "Should have rejected returning the escrow twice",
    );

    await settleSeller().rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale that returns its unsold tokens when the seller's token account for them is left out", async function () {
    await setupAllocatedSale(this);
    await succeedSale(this);

    const callbacks = expectError(
      "MissingSellerBaseAccount",
      "Should have rejected a settlement with nowhere to return the tokens",
    );

    // Built as for a sale that burns, which leaves the account out.
    await settleSeller({ burnUnsold: true })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale that burns its unsold tokens when the seller's token account for them is passed", async function () {
    await setupAllocatedSale(this, { burnUnsold: true });
    await succeedSale(this);

    const callbacks = expectError(
      "UnexpectedSellerBaseAccount",
      "Should have rejected a token account the settlement does not use",
    );

    // Built as for a sale that returns its unsold tokens, which passes the account.
    await settleSeller({ burnUnsold: false })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a seller that is not the sale's", async function () {
    await setupAllocatedSale(this);
    await succeedSale(this);
    const otherWallet = Keypair.generate().publicKey;

    const callbacks = expectError(
      "InvalidSeller",
      "Should have rejected paying the sale's funds to another wallet",
    );

    await settleSeller({ seller: otherWallet })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a base token account that is not the seller's", async function () {
    await setupAllocatedSale(this);
    await succeedSale(this);
    const otherWallet = Keypair.generate().publicKey;
    const otherBaseAccount = await this.createTokenAccount(
      baseMint,
      otherWallet,
    );

    const callbacks = expectError(
      "ConstraintTokenOwner",
      "Should have rejected another wallet's token account",
    );

    await settleSeller()
      .accountsPartial({ sellerBaseAccount: otherBaseAccount })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a quote token account that is not the seller's", async function () {
    await setupAllocatedSale(this);
    await succeedSale(this);
    const otherWallet = Keypair.generate().publicKey;
    const otherQuoteAccount = await this.createTokenAccount(
      quoteMint,
      otherWallet,
    );

    const callbacks = expectError(
      "ConstraintTokenOwner",
      "Should have rejected another wallet's token account",
    );

    await settleSeller()
      .accountsPartial({ sellerQuoteAccount: otherQuoteAccount })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a base token account of the seller's that is not its associated token account", async function () {
    await setupAllocatedSale(this);
    await succeedSale(this);
    const secondBaseAccount = await createAccount(
      this.banksClient,
      this.payer,
      baseMint,
      seller.publicKey,
      Keypair.generate(),
    );

    const callbacks = expectError(
      "AccountNotAssociatedTokenAccount",
      "Should have rejected a token account at another address",
    );

    await settleSeller()
      .accountsPartial({ sellerBaseAccount: secondBaseAccount })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a quote token account of the seller's that is not its associated token account", async function () {
    await setupAllocatedSale(this);
    await succeedSale(this);
    const secondQuoteAccount = await createAccount(
      this.banksClient,
      this.payer,
      quoteMint,
      seller.publicKey,
      Keypair.generate(),
    );

    const callbacks = expectError(
      "AccountNotAssociatedTokenAccount",
      "Should have rejected a token account at another address",
    );

    await settleSeller()
      .accountsPartial({ sellerQuoteAccount: secondQuoteAccount })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a base mint that is not the sale's", async function () {
    await setupAllocatedSale(this);
    await succeedSale(this);
    // The sale holds enough of another token to return the unsold amount in it.
    const otherMint = await this.createMint(this.payer.publicKey, 6);
    await this.mintTo(otherMint, otcSale, this.payer, baseUnsold.toNumber());

    const callbacks = expectError(
      "InvalidBaseMint",
      "Should have rejected a settlement in another token",
    );

    await settleSeller({ baseMint: otherMint })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a quote mint that is not the sale's", async function () {
    await setupAllocatedSale(this);
    await succeedSale(this);
    // The sale holds enough of another token to pay the seller in it.
    const otherMint = await this.createMint(this.payer.publicKey, 6);
    await this.mintTo(otherMint, otcSale, this.payer, quoteOwed.toNumber());

    const callbacks = expectError(
      "InvalidQuoteMint",
      "Should have rejected paying the seller in another token",
    );

    await settleSeller({ quoteMint: otherMint })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a base vault that is not the sale's", async function () {
    await setupAllocatedSale(this);
    await succeedSale(this);
    const other = await setupOpenSale(this);
    const otherBaseVault = token.getAssociatedTokenAddressSync(
      other.baseMint,
      other.otcSale,
      true,
    );

    const callbacks = expectError(
      "ConstraintTokenOwner",
      "Should have rejected another sale's base vault",
    );

    await settleSeller()
      .accountsPartial({ baseVault: otherBaseVault })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a quote vault that is not the sale's", async function () {
    await setupAllocatedSale(this);
    await succeedSale(this);
    const other = await setupOpenSale(this);
    const otherQuoteVault = token.getAssociatedTokenAddressSync(
      other.quoteMint,
      other.otcSale,
      true,
    );

    const callbacks = expectError(
      "ConstraintTokenOwner",
      "Should have rejected another sale's quote vault",
    );

    await settleSeller()
      .accountsPartial({ quoteVault: otherQuoteVault })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale account with another version", async function () {
    await setupAllocatedSale(this);
    await succeedSale(this);
    await setAccountVersion(this, otcSale, 1);

    const callbacks = expectError(
      "InvalidSaleVersion",
      "Should have rejected a sale at version 1",
    );

    await settleSeller().rpc().then(callbacks[0], callbacks[1]);
  });
}
