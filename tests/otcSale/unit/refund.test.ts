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
  giveUsdc,
  setAccountVersion,
  setupOpenSale,
} from "../utils.js";

type RefundParams = Parameters<OtcSaleClient["refundIx"]>[0];

// The size of the suite's allocation: 640,000 tokens, which cost 800,000 USDC at 1.25.
const BASE_AMOUNT = new BN(640_000 * 10 ** 6);
// What the suite pays into it before the sale is decided: 500,000 USDC, short of the 600,000 the sale must raise.
const QUOTE_FUNDED = new BN(500_000 * 10 ** 6);
// The USDC the suite's recipient starts with. Paying all of it meets both minimums.
const RECIPIENT_BALANCE = new BN(600_000 * 10 ** 6);

export default function suite() {
  let otcSaleClient: OtcSaleClient;
  let baseMint: PublicKey;
  let quoteMint: PublicKey;
  let authority: Keypair;
  let otcSale: PublicKey;
  let recipient: Keypair;
  let allocation: PublicKey;

  // Sets an allocation in the suite's sale, for the suite's recipient unless another is given.
  function setAllocation(
    baseAmount: BN,
    allocationRecipient: PublicKey = recipient.publicKey,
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

  // Builds a payment in the suite's sale. The suite's recipient pays into its own allocation unless another funder or another recipient is given.
  function fund(
    quoteAmount: BN,
    {
      funder = recipient,
      to = recipient.publicKey,
    }: { funder?: Keypair; to?: PublicKey } = {},
  ) {
    return otcSaleClient
      .fundIx({
        quoteAmount,
        otcSale,
        recipient: to,
        quoteMint,
        funder: funder.publicKey,
      })
      .signers([funder]);
  }

  // Builds a refund in the suite's sale, for the suite's recipient unless overridden. The test wallet pays.
  function refund(overrides: Partial<RefundParams> = {}) {
    return otcSaleClient.refundIx({
      otcSale,
      recipient: recipient.publicKey,
      quoteMint,
      ...overrides,
    });
  }

  // Sets an allocation for a wallet that has never held USDC, and pays into it from the test wallet.
  async function setupRecipientWithoutUsdc(
    ctx: Mocha.Context,
    quoteAmount: BN,
  ): Promise<PublicKey> {
    const newRecipient = Keypair.generate().publicKey;
    await setAllocation(new BN(160_000 * 10 ** 6), newRecipient).rpc();
    await fund(quoteAmount, { funder: ctx.payer, to: newRecipient }).rpc();

    return newRecipient;
  }

  // Moves to the funding deadline and decides the suite's sale.
  async function finalizeSale(ctx: Mocha.Context) {
    await ctx.advanceBySeconds(SALE_TERMS.fundingWindowSeconds);
    await otcSaleClient.finalizeSaleIx({ otcSale }).rpc();
  }

  // Has the suite's recipient pay 500,000 USDC and decides the sale, which fails.
  async function failSale(ctx: Mocha.Context) {
    await fund(QUOTE_FUNDED).rpc();
    await finalizeSale(ctx);
  }

  before(async function () {
    otcSaleClient = this.otcSale;
  });

  beforeEach(async function () {
    ({ baseMint, quoteMint, authority, otcSale } = await setupOpenSale(this));

    recipient = Keypair.generate();
    await giveUsdc(this, recipient.publicKey, RECIPIENT_BALANCE.toNumber());

    allocation = otcSaleClient.getAllocationAddress({
      otcSale,
      recipient: recipient.publicKey,
    });
    await setAllocation(BASE_AMOUNT).rpc();
  });

  it("returns the USDC paid into an allocation to its recipient", async function () {
    await failSale(this);

    await refund().rpc();

    const recipientBalance = await this.getTokenBalance(
      quoteMint,
      recipient.publicKey,
    );
    assert.equal(recipientBalance.toString(), RECIPIENT_BALANCE.toString());

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), "0");

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(
      baseVaultBalance.toString(),
      SALE_TERMS.maxBaseAmount.toString(),
    );

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(storedAllocation.isSettled, true);
    assert.equal(
      storedAllocation.baseAmount.toString(),
      BASE_AMOUNT.toString(),
    );
    assert.equal(
      storedAllocation.quoteFunded.toString(),
      QUOTE_FUNDED.toString(),
    );

    const baseBought = otcSaleClient.getBaseBought({
      baseAmount: BASE_AMOUNT,
      quoteFunded: QUOTE_FUNDED,
      price: SALE_PRICE,
    });

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(storedSale.state.failed);
    assert.equal(
      storedSale.totalBaseAllocated.toString(),
      BASE_AMOUNT.toString(),
    );
    assert.equal(storedSale.totalBaseSold.toString(), baseBought.toString());
    assert.equal(
      storedSale.totalQuoteFunded.toString(),
      QUOTE_FUNDED.toString(),
    );
    assert.equal(storedSale.numAllocations, 1);
    assert.equal(storedSale.isSellerSettled, false);
    assert.equal(storedSale.seqNum.toString(), "5");
  });

  it("returns the USDC to the recipient when a third wallet paid it", async function () {
    const thirdWallet = Keypair.generate();
    await giveUsdc(this, thirdWallet.publicKey, QUOTE_FUNDED.toNumber());
    await fund(QUOTE_FUNDED, { funder: thirdWallet }).rpc();
    await finalizeSale(this);

    await refund().rpc();

    const recipientBalance = await this.getTokenBalance(
      quoteMint,
      recipient.publicKey,
    );
    assert.equal(
      recipientBalance.toString(),
      RECIPIENT_BALANCE.add(QUOTE_FUNDED).toString(),
    );

    const thirdWalletBalance = await this.getTokenBalance(
      quoteMint,
      thirdWallet.publicKey,
    );
    assert.equal(thirdWalletBalance.toString(), "0");

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), "0");

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(storedAllocation.isSettled, true);
  });

  it("returns both payments to the recipient when it and a third wallet each paid a part", async function () {
    const recipientPayment = new BN(200_000 * 10 ** 6);
    // One atom over 300,000 USDC. The atom buys less than one token atom and is returned all the same.
    const thirdWalletPayment = new BN(300_000 * 10 ** 6 + 1);
    const thirdWallet = Keypair.generate();
    await giveUsdc(this, thirdWallet.publicKey, thirdWalletPayment.toNumber());
    await fund(recipientPayment).rpc();
    await fund(thirdWalletPayment, { funder: thirdWallet }).rpc();
    await finalizeSale(this);

    await refund().rpc();

    const recipientBalance = await this.getTokenBalance(
      quoteMint,
      recipient.publicKey,
    );
    assert.equal(
      recipientBalance.toString(),
      RECIPIENT_BALANCE.add(thirdWalletPayment).toString(),
    );

    const thirdWalletBalance = await this.getTokenBalance(
      quoteMint,
      thirdWallet.publicKey,
    );
    assert.equal(thirdWalletBalance.toString(), "0");

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), "0");

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(storedAllocation.isSettled, true);
    assert.equal(
      storedAllocation.quoteFunded.toString(),
      recipientPayment.add(thirdWalletPayment).toString(),
    );
  });

  it("creates the recipient's token account when it is missing", async function () {
    const payment = new BN(100_000 * 10 ** 6);
    const newRecipient = await setupRecipientWithoutUsdc(this, payment);
    await finalizeSale(this);
    const newRecipientQuoteAccount = token.getAssociatedTokenAddressSync(
      quoteMint,
      newRecipient,
      true,
    );
    const accountBeforeRefund = await this.banksClient.getAccount(
      newRecipientQuoteAccount,
    );
    assert.isNull(accountBeforeRefund);

    await refund({ recipient: newRecipient }).rpc();

    const newRecipientBalance = await this.getTokenBalance(
      quoteMint,
      newRecipient,
    );
    assert.equal(newRecipientBalance.toString(), payment.toString());

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), "0");

    const newAllocation = await otcSaleClient.getAllocation({
      otcSale,
      recipient: newRecipient,
    });
    assert.equal(newAllocation.isSettled, true);
  });

  it("takes the rent of the token account it creates from the payer", async function () {
    const newRecipient = await setupRecipientWithoutUsdc(
      this,
      new BN(100_000 * 10 ** 6),
    );
    await finalizeSale(this);
    const rentPayer = Keypair.generate();
    giveSol(this, rentPayer.publicKey, LAMPORTS_PER_SOL);

    // The test wallet pays the fee, so the rent is all that leaves the payer.
    await refund({ recipient: newRecipient, payer: rentPayer.publicKey })
      .signers([rentPayer])
      .rpc();

    const newRecipientQuoteAccount = await this.banksClient.getAccount(
      token.getAssociatedTokenAddressSync(quoteMint, newRecipient, true),
    );
    const rentPaid = BigInt(newRecipientQuoteAccount.lamports);
    assert.isAbove(Number(rentPaid), 0);

    const rentPayerBalance = await this.banksClient.getBalance(
      rentPayer.publicKey,
    );
    assert.equal(
      rentPayerBalance.toString(),
      (BigInt(LAMPORTS_PER_SOL) - rentPaid).toString(),
    );
  });

  it("settles an allocation that was never paid into and moves nothing", async function () {
    const unpaidRecipient = Keypair.generate().publicKey;
    await setAllocation(new BN(160_000 * 10 ** 6), unpaidRecipient).rpc();
    await failSale(this);

    await refund({ recipient: unpaidRecipient }).rpc();

    const unpaidAllocation = await otcSaleClient.getAllocation({
      otcSale,
      recipient: unpaidRecipient,
    });
    assert.equal(unpaidAllocation.isSettled, true);
    assert.equal(unpaidAllocation.quoteFunded.toString(), "0");

    const unpaidRecipientBalance = await this.getTokenBalance(
      quoteMint,
      unpaidRecipient,
    );
    assert.equal(unpaidRecipientBalance.toString(), "0");

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), QUOTE_FUNDED.toString());

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(storedAllocation.isSettled, false);
  });

  it("returns each of two allocations what was paid into it and empties the vault", async function () {
    const otherPayment = new BN(50_000 * 10 ** 6);
    const otherRecipient = await setupRecipientWithoutUsdc(this, otherPayment);
    await failSale(this);

    await refund().rpc();

    const quoteVaultBalanceAfterFirst = await this.getTokenBalance(
      quoteMint,
      otcSale,
    );
    assert.equal(
      quoteVaultBalanceAfterFirst.toString(),
      otherPayment.toString(),
    );

    await refund({ recipient: otherRecipient }).rpc();

    const recipientBalance = await this.getTokenBalance(
      quoteMint,
      recipient.publicKey,
    );
    assert.equal(recipientBalance.toString(), RECIPIENT_BALANCE.toString());

    const otherRecipientBalance = await this.getTokenBalance(
      quoteMint,
      otherRecipient,
    );
    assert.equal(otherRecipientBalance.toString(), otherPayment.toString());

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), "0");

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(storedSale.state.failed);
    assert.equal(
      storedSale.totalQuoteFunded.toString(),
      QUOTE_FUNDED.add(otherPayment).toString(),
    );
    assert.equal(storedSale.numAllocations, 2);
    assert.equal(storedSale.seqNum.toString(), "8");
  });

  it("can be called by a wallet with no role in the sale", async function () {
    await failSale(this);
    const stranger = Keypair.generate();
    giveSol(this, stranger.publicKey, LAMPORTS_PER_SOL);

    // The stranger pays the fee and is the only signer of the transaction.
    const refundTx = await refund({ payer: stranger.publicKey }).transaction();
    const [blockhash] = await this.banksClient.getLatestBlockhash();
    refundTx.recentBlockhash = blockhash;
    refundTx.feePayer = stranger.publicKey;
    refundTx.sign(stranger);
    await this.banksClient.processTransaction(refundTx);

    const recipientBalance = await this.getTokenBalance(
      quoteMint,
      recipient.publicKey,
    );
    assert.equal(recipientBalance.toString(), RECIPIENT_BALANCE.toString());

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(storedAllocation.isSettled, true);
  });

  it("rejects a sale that is open", async function () {
    await fund(QUOTE_FUNDED).rpc();

    const callbacks = expectError(
      "SaleNotFailed",
      "Should have rejected a refund before the sale is decided",
    );

    await refund().rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale that succeeded", async function () {
    // 600,000 USDC buys 480,000 tokens, which meets both minimums.
    await fund(RECIPIENT_BALANCE).rpc();
    await finalizeSale(this);

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(storedSale.state.succeeded);

    const callbacks = expectError(
      "SaleNotFailed",
      "Should have rejected a refund on a sale that succeeded",
    );

    await refund().rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a second refund", async function () {
    await failSale(this);
    await refund().rpc();

    const callbacks = expectError(
      "AllocationAlreadySettled",
      "Should have rejected a refund on an allocation that was already refunded",
    );

    await refund().rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a second refund on an allocation that was never paid into", async function () {
    const unpaidRecipient = Keypair.generate().publicKey;
    await setAllocation(new BN(160_000 * 10 ** 6), unpaidRecipient).rpc();
    await failSale(this);
    await refund({ recipient: unpaidRecipient }).rpc();

    const callbacks = expectError(
      "AllocationAlreadySettled",
      "Should have rejected a second refund on an unpaid allocation",
    );

    await refund({ recipient: unpaidRecipient })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a token account that is not the recipient's", async function () {
    await failSale(this);
    const otherWallet = Keypair.generate().publicKey;
    const otherQuoteAccount = await this.createTokenAccount(
      quoteMint,
      otherWallet,
    );

    const callbacks = expectError(
      "ConstraintTokenOwner",
      "Should have rejected another wallet's token account",
    );

    await refund()
      .accountsPartial({ recipientQuoteAccount: otherQuoteAccount })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a token account of the recipient's that is not its associated token account", async function () {
    await failSale(this);
    const secondQuoteAccount = await createAccount(
      this.banksClient,
      this.payer,
      quoteMint,
      recipient.publicKey,
      Keypair.generate(),
    );

    const callbacks = expectError(
      "AccountNotAssociatedTokenAccount",
      "Should have rejected a token account at another address",
    );

    await refund()
      .accountsPartial({ recipientQuoteAccount: secondQuoteAccount })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a recipient that is not the allocation's", async function () {
    await failSale(this);
    const otherWallet = Keypair.generate().publicKey;

    const callbacks = expectError(
      "InvalidRecipient",
      "Should have rejected sending the allocation's USDC to another wallet",
    );

    await refund()
      .accountsPartial({
        recipient: otherWallet,
        recipientQuoteAccount: token.getAssociatedTokenAddressSync(
          quoteMint,
          otherWallet,
          true,
        ),
      })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects an allocation that belongs to another sale", async function () {
    await failSale(this);
    const other = await setupOpenSale(this);
    await otcSaleClient
      .setAllocationIx({
        baseAmount: BASE_AMOUNT,
        authority: other.authority.publicKey,
        otcSale: other.otcSale,
        recipient: recipient.publicKey,
      })
      .signers([other.authority])
      .rpc();
    const otherAllocation = otcSaleClient.getAllocationAddress({
      otcSale: other.otcSale,
      recipient: recipient.publicKey,
    });

    const callbacks = expectError(
      "ConstraintSeeds",
      "Should have rejected the recipient's allocation in another sale",
    );

    await refund()
      .accountsPartial({ allocation: otherAllocation })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a quote mint that is not the sale's", async function () {
    await failSale(this);
    // The sale holds enough of another token to pay the refund with it.
    const otherMint = await this.createMint(this.payer.publicKey, 6);
    await this.mintTo(otherMint, otcSale, this.payer, QUOTE_FUNDED.toNumber());

    const callbacks = expectError(
      "InvalidQuoteMint",
      "Should have rejected a refund paid in another token",
    );

    await refund({ quoteMint: otherMint })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a quote vault that is not the sale's", async function () {
    await failSale(this);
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

    await refund()
      .accountsPartial({ quoteVault: otherQuoteVault })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale account with another version", async function () {
    await failSale(this);
    await setAccountVersion(this, otcSale, 1);

    const callbacks = expectError(
      "InvalidSaleVersion",
      "Should have rejected a sale at version 1",
    );

    await refund().rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects an allocation account with another version", async function () {
    await failSale(this);
    await setAccountVersion(this, allocation, 1);

    const callbacks = expectError(
      "InvalidAllocationVersion",
      "Should have rejected an allocation at version 1",
    );

    await refund().rpc().then(callbacks[0], callbacks[1]);
  });
}
