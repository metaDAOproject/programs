import { OtcSaleClient } from "@metadaoproject/programs";
import { Keypair, PublicKey } from "@solana/web3.js";
import * as token from "@solana/spl-token";
import BN from "bn.js";
import { assert } from "chai";
import { expectError } from "../../utils.js";
import {
  SALE_PRICE,
  SALE_TERMS,
  giveUsdc,
  setAccountVersion,
  setSaleState,
  setupOpenSale,
} from "../utils.js";

// The size of the suite's allocation: 400,000 tokens, which cost 500,000 USDC at 1.25.
const BASE_AMOUNT = new BN(400_000 * 10 ** 6);
// The USDC the suite's recipient starts with.
const RECIPIENT_BALANCE = 600_000 * 10 ** 6;

export default function suite() {
  let otcSaleClient: OtcSaleClient;
  let quoteMint: PublicKey;
  let authority: Keypair;
  let otcSale: PublicKey;
  let recipient: Keypair;
  let allocation: PublicKey;
  let quoteOwed: BN;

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

  before(async function () {
    otcSaleClient = this.otcSale;
  });

  beforeEach(async function () {
    ({ quoteMint, authority, otcSale } = await setupOpenSale(this));

    recipient = Keypair.generate();
    await giveUsdc(this, recipient.publicKey, RECIPIENT_BALANCE);

    allocation = otcSaleClient.getAllocationAddress({
      otcSale,
      recipient: recipient.publicKey,
    });
    await setAllocation(BASE_AMOUNT).rpc();

    quoteOwed = otcSaleClient.getQuoteOwed({
      baseAmount: BASE_AMOUNT,
      price: SALE_PRICE,
    });
  });

  it("pays an allocation in full", async function () {
    await fund(quoteOwed).rpc();

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(storedAllocation.quoteFunded.toString(), quoteOwed.toString());
    assert.equal(
      storedAllocation.baseAmount.toString(),
      BASE_AMOUNT.toString(),
    );
    assert.equal(storedAllocation.isSettled, false);

    const baseBought = otcSaleClient.getBaseBought({
      baseAmount: BASE_AMOUNT,
      quoteFunded: quoteOwed,
      price: SALE_PRICE,
    });
    assert.equal(baseBought.toString(), BASE_AMOUNT.toString());

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.totalQuoteFunded.toString(), quoteOwed.toString());
    assert.equal(storedSale.totalBaseSold.toString(), baseBought.toString());
    assert.equal(
      storedSale.totalBaseAllocated.toString(),
      BASE_AMOUNT.toString(),
    );
    assert.isDefined(storedSale.state.open);
    assert.equal(storedSale.seqNum.toString(), "3");

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), quoteOwed.toString());

    const recipientBalance = await this.getTokenBalance(
      quoteMint,
      recipient.publicKey,
    );
    assert.equal(
      recipientBalance.toString(),
      new BN(RECIPIENT_BALANCE).sub(quoteOwed).toString(),
    );
  });

  it("pays an allocation in two parts", async function () {
    const firstPayment = new BN(200_000 * 10 ** 6);
    const secondPayment = quoteOwed.sub(firstPayment);

    await fund(firstPayment).rpc();

    const allocationAfterFirst =
      await otcSaleClient.fetchAllocation(allocation);
    assert.equal(
      allocationAfterFirst.quoteFunded.toString(),
      firstPayment.toString(),
    );

    const baseBoughtAfterFirst = otcSaleClient.getBaseBought({
      baseAmount: BASE_AMOUNT,
      quoteFunded: firstPayment,
      price: SALE_PRICE,
    });
    const saleAfterFirst = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(
      saleAfterFirst.totalQuoteFunded.toString(),
      firstPayment.toString(),
    );
    assert.equal(
      saleAfterFirst.totalBaseSold.toString(),
      baseBoughtAfterFirst.toString(),
    );

    await fund(secondPayment).rpc();

    const allocationAfterSecond =
      await otcSaleClient.fetchAllocation(allocation);
    assert.equal(
      allocationAfterSecond.quoteFunded.toString(),
      quoteOwed.toString(),
    );

    const saleAfterSecond = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(
      saleAfterSecond.totalQuoteFunded.toString(),
      quoteOwed.toString(),
    );
    assert.equal(
      saleAfterSecond.totalBaseSold.toString(),
      BASE_AMOUNT.toString(),
    );
    assert.equal(saleAfterSecond.seqNum.toString(), "4");

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), quoteOwed.toString());
  });

  it("takes the amount owed, rounded up, as full payment at a price that does not divide evenly", async function () {
    // At this price 300,000 tokens cost 399,999.9999999 USDC, a fraction of an atom under 400,000.
    const price = new BN("1333333333333");
    const baseAmount = new BN(300_000 * 10 ** 6);
    ({ quoteMint, authority, otcSale } = await setupOpenSale(this, {}, price));
    allocation = otcSaleClient.getAllocationAddress({
      otcSale,
      recipient: recipient.publicKey,
    });
    await setAllocation(baseAmount).rpc();

    const unevenQuoteOwed = otcSaleClient.getQuoteOwed({ baseAmount, price });
    assert.equal(unevenQuoteOwed.toString(), (400_000 * 10 ** 6).toString());

    await fund(unevenQuoteOwed).rpc();

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(
      storedAllocation.quoteFunded.toString(),
      unevenQuoteOwed.toString(),
    );

    const baseBought = otcSaleClient.getBaseBought({
      baseAmount,
      quoteFunded: unevenQuoteOwed,
      price,
    });
    assert.equal(baseBought.toString(), baseAmount.toString());

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(
      storedSale.totalQuoteFunded.toString(),
      unevenQuoteOwed.toString(),
    );
    assert.equal(storedSale.totalBaseSold.toString(), baseBought.toString());
  });

  it("buys a part payment's share of the tokens, rounded down", async function () {
    // 100,000 USDC and one atom pay for 80,000 tokens and four fifths of a token atom.
    const payment = new BN(100_000 * 10 ** 6 + 1);

    await fund(payment).rpc();

    const baseBought = otcSaleClient.getBaseBought({
      baseAmount: BASE_AMOUNT,
      quoteFunded: payment,
      price: SALE_PRICE,
    });
    assert.equal(baseBought.toString(), (80_000 * 10 ** 6).toString());

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(storedAllocation.quoteFunded.toString(), payment.toString());

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.totalQuoteFunded.toString(), payment.toString());
    assert.equal(storedSale.totalBaseSold.toString(), baseBought.toString());
  });

  it("credits the recipient when a third wallet pays", async function () {
    const thirdWallet = Keypair.generate();
    const payment = new BN(200_000 * 10 ** 6);
    await giveUsdc(this, thirdWallet.publicKey, payment.toNumber());

    await fund(payment, { funder: thirdWallet }).rpc();

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.ok(storedAllocation.recipient.equals(recipient.publicKey));
    assert.equal(storedAllocation.quoteFunded.toString(), payment.toString());

    const thirdWalletBalance = await this.getTokenBalance(
      quoteMint,
      thirdWallet.publicKey,
    );
    assert.equal(thirdWalletBalance.toString(), "0");

    const recipientBalance = await this.getTokenBalance(
      quoteMint,
      recipient.publicKey,
    );
    assert.equal(recipientBalance.toString(), RECIPIENT_BALANCE.toString());

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), payment.toString());
  });

  it("adds the payments into two allocations to the sale's totals", async function () {
    const otherRecipient = Keypair.generate().publicKey;
    const otherBaseAmount = new BN(240_000 * 10 ** 6);
    const otherPayment = new BN(100_000 * 10 ** 6);
    await setAllocation(otherBaseAmount, otherRecipient).rpc();

    await fund(quoteOwed).rpc();
    await fund(otherPayment, { to: otherRecipient }).rpc();

    const otherAllocation = await otcSaleClient.getAllocation({
      otcSale,
      recipient: otherRecipient,
    });
    assert.equal(
      otherAllocation.quoteFunded.toString(),
      otherPayment.toString(),
    );

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(storedAllocation.quoteFunded.toString(), quoteOwed.toString());

    const otherBaseBought = otcSaleClient.getBaseBought({
      baseAmount: otherBaseAmount,
      quoteFunded: otherPayment,
      price: SALE_PRICE,
    });
    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(
      storedSale.totalQuoteFunded.toString(),
      quoteOwed.add(otherPayment).toString(),
    );
    assert.equal(
      storedSale.totalBaseSold.toString(),
      BASE_AMOUNT.add(otherBaseBought).toString(),
    );

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(
      quoteVaultBalance.toString(),
      quoteOwed.add(otherPayment).toString(),
    );
  });

  it("accepts a payment one second before the funding deadline", async function () {
    await this.advanceBySeconds(SALE_TERMS.fundingWindowSeconds - 1);

    await fund(quoteOwed).rpc();

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(storedAllocation.quoteFunded.toString(), quoteOwed.toString());
  });

  it("rejects an amount of zero", async function () {
    const callbacks = expectError(
      "ZeroQuoteAmount",
      "Should have rejected a payment of nothing",
    );

    await fund(new BN(0)).rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects an amount above what the allocation owes", async function () {
    const callbacks = expectError(
      "QuoteAmountAboveOwed",
      "Should have rejected a payment one atom above the amount owed",
    );

    await fund(quoteOwed.addn(1)).rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects an amount above what is still owed after a part payment", async function () {
    const firstPayment = new BN(200_000 * 10 ** 6);
    await fund(firstPayment).rpc();

    const callbacks = expectError(
      "QuoteAmountAboveOwed",
      "Should have rejected a payment one atom above what is still owed",
    );

    await fund(quoteOwed.sub(firstPayment).addn(1))
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale that is awaiting its price", async function () {
    // An allocation exists only once the price is locked, so the state is written straight into the stored sale.
    await setSaleState(this, otcSale, { awaitingPrice: {} });

    const callbacks = expectError(
      "SaleNotOpen",
      "Should have rejected a sale whose price is not locked",
    );

    await fund(quoteOwed).rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a payment at exactly the funding deadline", async function () {
    await this.advanceBySeconds(SALE_TERMS.fundingWindowSeconds);

    const callbacks = expectError(
      "FundingDeadlineReached",
      "Should have rejected a payment in the second funding closes",
    );

    await fund(quoteOwed).rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a payment after the funding deadline", async function () {
    await this.advanceBySeconds(SALE_TERMS.fundingWindowSeconds + 1);

    const callbacks = expectError(
      "FundingDeadlineReached",
      "Should have rejected a payment after funding closed",
    );

    await fund(quoteOwed).rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects an allocation that belongs to another sale", async function () {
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

    await fund(quoteOwed)
      .accountsPartial({ allocation: otherAllocation })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a quote vault that is not the sale's", async function () {
    const other = await setupOpenSale(this);
    const otherQuoteVault = token.getAssociatedTokenAddressSync(
      quoteMint,
      other.otcSale,
      true,
    );

    const callbacks = expectError(
      "ConstraintTokenOwner",
      "Should have rejected another sale's quote vault",
    );

    await fund(quoteOwed)
      .accountsPartial({ quoteVault: otherQuoteVault })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a funder without enough USDC", async function () {
    const funder = Keypair.generate();
    const funderBalance = new BN(100_000 * 10 ** 6);
    await giveUsdc(this, funder.publicKey, funderBalance.toNumber());

    await fund(funderBalance.addn(1), { funder })
      .rpc()
      .then(
        () => assert.fail("Should have rejected a funder short of USDC"),
        (e) => assert.include(e.message, "custom program error: 0x1"),
      );
  });

  it("rejects a sale account with another version", async function () {
    await setAccountVersion(this, otcSale, 1);

    const callbacks = expectError(
      "InvalidSaleVersion",
      "Should have rejected a sale at version 1",
    );

    await fund(quoteOwed).rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects an allocation account with another version", async function () {
    await setAccountVersion(this, allocation, 1);

    const callbacks = expectError(
      "InvalidAllocationVersion",
      "Should have rejected an allocation at version 1",
    );

    await fund(quoteOwed).rpc().then(callbacks[0], callbacks[1]);
  });
}
