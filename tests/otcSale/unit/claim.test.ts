import { OtcSaleClient } from "@metadaoproject/programs";
import { Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import * as token from "@solana/spl-token";
import BN from "bn.js";
import { assert } from "chai";
import { createAccount } from "../../litesvm/index.js";
import { expectError } from "../../utils.js";
import {
  SALE_PRICE,
  SALE_TERMS,
  giveSol,
  setAccountVersion,
  setupOpenSale,
} from "../utils.js";

type ClaimParams = Parameters<OtcSaleClient["claimIx"]>[0];

// The size of the suite's allocation: 640,000 tokens, which cost 800,000 USDC at 1.25.
const BASE_AMOUNT = new BN(640_000 * 10 ** 6);

export default function suite() {
  let otcSaleClient: OtcSaleClient;
  let baseMint: PublicKey;
  let quoteMint: PublicKey;
  let authority: Keypair;
  let otcSale: PublicKey;
  let recipient: PublicKey;
  let allocation: PublicKey;
  let quoteOwed: BN;

  // Sets an allocation in the suite's sale, for the suite's recipient unless another is given.
  function setAllocation(
    baseAmount: BN,
    allocationRecipient: PublicKey = recipient,
  ) {
    return otcSaleClient
      .setAllocationIx({
        baseAmount,
        authority: authority.publicKey,
        otcSale,
        recipient: allocationRecipient,
      })
      .signers([authority]);
  }

  // Pays USDC from the test wallet into the suite recipient's allocation, or into another recipient's.
  function fund(quoteAmount: BN, fundedRecipient: PublicKey = recipient) {
    return otcSaleClient.fundIx({
      quoteAmount,
      otcSale,
      recipient: fundedRecipient,
      quoteMint,
    });
  }

  // Builds a claim in the suite's sale, for the suite's recipient unless overridden. The test wallet pays.
  function claim(overrides: Partial<ClaimParams> = {}) {
    return otcSaleClient.claimIx({
      otcSale,
      recipient,
      baseMint,
      ...overrides,
    });
  }

  // Moves to the funding deadline and decides the suite's sale.
  async function finalizeSale(ctx: Mocha.Context) {
    await ctx.advanceBySeconds(SALE_TERMS.fundingWindowSeconds);
    await otcSaleClient.finalizeSaleIx({ otcSale }).rpc();
  }

  // Pays the suite's allocation in full and decides the sale, which succeeds.
  async function succeedSale(ctx: Mocha.Context) {
    await fund(quoteOwed).rpc();
    await finalizeSale(ctx);
  }

  before(async function () {
    otcSaleClient = this.otcSale;
  });

  beforeEach(async function () {
    ({ baseMint, quoteMint, authority, otcSale } = await setupOpenSale(this));

    recipient = Keypair.generate().publicKey;
    allocation = otcSaleClient.getAllocationAddress({ otcSale, recipient });
    await setAllocation(BASE_AMOUNT).rpc();

    quoteOwed = otcSaleClient.getQuoteOwed({
      baseAmount: BASE_AMOUNT,
      price: SALE_PRICE,
    });
  });

  it("sends a fully paid allocation its tokens and creates the recipient's token account", async function () {
    await succeedSale(this);
    const recipientBaseAccount = token.getAssociatedTokenAddressSync(
      baseMint,
      recipient,
      true,
    );
    const accountBeforeClaim =
      await this.banksClient.getAccount(recipientBaseAccount);
    assert.isNull(accountBeforeClaim);

    await claim().rpc();

    const baseBought = otcSaleClient.getBaseBought({
      baseAmount: BASE_AMOUNT,
      quoteFunded: quoteOwed,
      price: SALE_PRICE,
    });
    assert.equal(baseBought.toString(), BASE_AMOUNT.toString());

    const recipientBalance = await this.getTokenBalance(baseMint, recipient);
    assert.equal(recipientBalance.toString(), baseBought.toString());

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(
      baseVaultBalance.toString(),
      SALE_TERMS.maxBaseAmount.sub(baseBought).toString(),
    );

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), quoteOwed.toString());

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(storedAllocation.isSettled, true);
    assert.equal(
      storedAllocation.baseAmount.toString(),
      BASE_AMOUNT.toString(),
    );
    assert.equal(storedAllocation.quoteFunded.toString(), quoteOwed.toString());

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(storedSale.state.succeeded);
    assert.equal(
      storedSale.totalBaseAllocated.toString(),
      BASE_AMOUNT.toString(),
    );
    assert.equal(storedSale.totalBaseSold.toString(), baseBought.toString());
    assert.equal(storedSale.totalQuoteFunded.toString(), quoteOwed.toString());
    assert.equal(storedSale.numAllocations, 1);
    assert.equal(storedSale.isSellerSettled, false);
    assert.equal(storedSale.seqNum.toString(), "5");
  });

  it("takes the rent of the token account it creates from the payer", async function () {
    await succeedSale(this);
    const rentPayer = Keypair.generate();
    giveSol(this, rentPayer.publicKey, LAMPORTS_PER_SOL);

    // The test wallet pays the fee, so the rent is all that leaves the payer.
    await claim({ payer: rentPayer.publicKey }).signers([rentPayer]).rpc();

    const recipientBaseAccount = await this.banksClient.getAccount(
      token.getAssociatedTokenAddressSync(baseMint, recipient, true),
    );
    const rentPaid = BigInt(recipientBaseAccount.lamports);
    assert.isAbove(Number(rentPaid), 0);

    const rentPayerBalance = await this.banksClient.getBalance(
      rentPayer.publicKey,
    );
    assert.equal(
      rentPayerBalance.toString(),
      (BigInt(LAMPORTS_PER_SOL) - rentPaid).toString(),
    );
  });

  it("adds the tokens to a token account the recipient already has", async function () {
    const heldBeforeClaim = new BN(100 * 10 ** 6);
    await this.mintTo(
      baseMint,
      recipient,
      this.payer,
      heldBeforeClaim.toNumber(),
    );
    await succeedSale(this);

    await claim().rpc();

    const recipientBalance = await this.getTokenBalance(baseMint, recipient);
    assert.equal(
      recipientBalance.toString(),
      heldBeforeClaim.add(BASE_AMOUNT).toString(),
    );

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(
      baseVaultBalance.toString(),
      SALE_TERMS.maxBaseAmount.sub(BASE_AMOUNT).toString(),
    );
  });

  it("sends a part-paid allocation its share of the tokens, rounded down", async function () {
    // 600,000 USDC and one atom pay for 480,000 tokens and four fifths of a token atom.
    const payment = new BN(600_000 * 10 ** 6 + 1);
    await fund(payment).rpc();
    await finalizeSale(this);

    await claim().rpc();

    const baseBought = otcSaleClient.getBaseBought({
      baseAmount: BASE_AMOUNT,
      quoteFunded: payment,
      price: SALE_PRICE,
    });
    assert.equal(baseBought.toString(), (480_000 * 10 ** 6).toString());

    const recipientBalance = await this.getTokenBalance(baseMint, recipient);
    assert.equal(recipientBalance.toString(), baseBought.toString());

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(
      baseVaultBalance.toString(),
      SALE_TERMS.maxBaseAmount.sub(baseBought).toString(),
    );

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(storedAllocation.isSettled, true);
    assert.equal(storedAllocation.quoteFunded.toString(), payment.toString());

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.totalBaseSold.toString(), baseBought.toString());
  });

  it("settles an allocation that was never paid into and moves nothing", async function () {
    const unpaidRecipient = Keypair.generate().publicKey;
    await setAllocation(new BN(160_000 * 10 ** 6), unpaidRecipient).rpc();
    await succeedSale(this);

    await claim({ recipient: unpaidRecipient }).rpc();

    const unpaidAllocation = await otcSaleClient.getAllocation({
      otcSale,
      recipient: unpaidRecipient,
    });
    assert.equal(unpaidAllocation.isSettled, true);
    assert.equal(unpaidAllocation.quoteFunded.toString(), "0");

    const unpaidRecipientBalance = await this.getTokenBalance(
      baseMint,
      unpaidRecipient,
    );
    assert.equal(unpaidRecipientBalance.toString(), "0");

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(
      baseVaultBalance.toString(),
      SALE_TERMS.maxBaseAmount.toString(),
    );

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(storedAllocation.isSettled, false);
  });

  it("sends each of two allocations the tokens it bought and leaves the rest in the vault", async function () {
    const otherRecipient = Keypair.generate().publicKey;
    const otherBaseAmount = new BN(160_000 * 10 ** 6);
    const otherPayment = new BN(100_000 * 10 ** 6);
    await setAllocation(otherBaseAmount, otherRecipient).rpc();
    await fund(otherPayment, otherRecipient).rpc();
    await succeedSale(this);

    await claim().rpc();
    await claim({ recipient: otherRecipient }).rpc();

    const otherBaseBought = otcSaleClient.getBaseBought({
      baseAmount: otherBaseAmount,
      quoteFunded: otherPayment,
      price: SALE_PRICE,
    });
    assert.equal(otherBaseBought.toString(), (80_000 * 10 ** 6).toString());

    const recipientBalance = await this.getTokenBalance(baseMint, recipient);
    assert.equal(recipientBalance.toString(), BASE_AMOUNT.toString());

    const otherRecipientBalance = await this.getTokenBalance(
      baseMint,
      otherRecipient,
    );
    assert.equal(otherRecipientBalance.toString(), otherBaseBought.toString());

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(
      storedSale.totalBaseSold.toString(),
      BASE_AMOUNT.add(otherBaseBought).toString(),
    );
    assert.equal(storedSale.seqNum.toString(), "8");

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(
      baseVaultBalance.toString(),
      SALE_TERMS.maxBaseAmount.sub(storedSale.totalBaseSold).toString(),
    );
  });

  it("can be called by a wallet with no role in the sale", async function () {
    await succeedSale(this);
    const stranger = Keypair.generate();
    giveSol(this, stranger.publicKey, LAMPORTS_PER_SOL);

    // The stranger pays the fee and the rent, and is the only signer of the transaction.
    const claimTx = await claim({ payer: stranger.publicKey }).transaction();
    const [blockhash] = await this.banksClient.getLatestBlockhash();
    claimTx.recentBlockhash = blockhash;
    claimTx.feePayer = stranger.publicKey;
    claimTx.sign(stranger);
    await this.banksClient.processTransaction(claimTx);

    const recipientBalance = await this.getTokenBalance(baseMint, recipient);
    assert.equal(recipientBalance.toString(), BASE_AMOUNT.toString());

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(storedAllocation.isSettled, true);
  });

  it("rejects a sale that is open", async function () {
    await fund(quoteOwed).rpc();

    const callbacks = expectError(
      "SaleNotSucceeded",
      "Should have rejected a claim before the sale is decided",
    );

    await claim().rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale that failed", async function () {
    await fund(new BN(100_000 * 10 ** 6)).rpc();
    await finalizeSale(this);

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(storedSale.state.failed);

    const callbacks = expectError(
      "SaleNotSucceeded",
      "Should have rejected a claim on a sale that failed",
    );

    await claim().rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a second claim", async function () {
    await succeedSale(this);
    await claim().rpc();

    const callbacks = expectError(
      "AllocationAlreadySettled",
      "Should have rejected a claim on an allocation that already claimed",
    );

    await claim().rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a second claim on an allocation that bought nothing", async function () {
    const unpaidRecipient = Keypair.generate().publicKey;
    await setAllocation(new BN(160_000 * 10 ** 6), unpaidRecipient).rpc();
    await succeedSale(this);
    await claim({ recipient: unpaidRecipient }).rpc();

    const callbacks = expectError(
      "AllocationAlreadySettled",
      "Should have rejected a second claim on an unpaid allocation",
    );

    await claim({ recipient: unpaidRecipient })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a token account that is not the recipient's", async function () {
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

    await claim()
      .accountsPartial({ recipientBaseAccount: otherBaseAccount })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a token account of the recipient's that is not its associated token account", async function () {
    await succeedSale(this);
    const secondBaseAccount = await createAccount(
      this.banksClient,
      this.payer,
      baseMint,
      recipient,
      Keypair.generate(),
    );

    const callbacks = expectError(
      "AccountNotAssociatedTokenAccount",
      "Should have rejected a token account at another address",
    );

    await claim()
      .accountsPartial({ recipientBaseAccount: secondBaseAccount })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a recipient that is not the allocation's", async function () {
    await succeedSale(this);
    const otherWallet = Keypair.generate().publicKey;

    const callbacks = expectError(
      "InvalidRecipient",
      "Should have rejected sending the allocation's tokens to another wallet",
    );

    await claim()
      .accountsPartial({
        recipient: otherWallet,
        recipientBaseAccount: token.getAssociatedTokenAddressSync(
          baseMint,
          otherWallet,
          true,
        ),
      })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects an allocation that belongs to another sale", async function () {
    await succeedSale(this);
    const other = await setupOpenSale(this);
    await otcSaleClient
      .setAllocationIx({
        baseAmount: BASE_AMOUNT,
        authority: other.authority.publicKey,
        otcSale: other.otcSale,
        recipient,
      })
      .signers([other.authority])
      .rpc();
    const otherAllocation = otcSaleClient.getAllocationAddress({
      otcSale: other.otcSale,
      recipient,
    });

    const callbacks = expectError(
      "ConstraintSeeds",
      "Should have rejected the recipient's allocation in another sale",
    );

    await claim()
      .accountsPartial({ allocation: otherAllocation })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a base mint that is not the sale's", async function () {
    await succeedSale(this);
    // The sale holds enough of another token to pay the claim with it.
    const otherMint = await this.createMint(this.payer.publicKey, 6);
    await this.mintTo(otherMint, otcSale, this.payer, BASE_AMOUNT.toNumber());

    const callbacks = expectError(
      "InvalidBaseMint",
      "Should have rejected a claim paid in another token",
    );

    await claim({ baseMint: otherMint }).rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a base vault that is not the sale's", async function () {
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

    await claim()
      .accountsPartial({ baseVault: otherBaseVault })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale account with another version", async function () {
    await succeedSale(this);
    await setAccountVersion(this, otcSale, 1);

    const callbacks = expectError(
      "InvalidSaleVersion",
      "Should have rejected a sale at version 1",
    );

    await claim().rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects an allocation account with another version", async function () {
    await succeedSale(this);
    await setAccountVersion(this, allocation, 1);

    const callbacks = expectError(
      "InvalidAllocationVersion",
      "Should have rejected an allocation at version 1",
    );

    await claim().rpc().then(callbacks[0], callbacks[1]);
  });
}
