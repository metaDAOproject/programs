import {
  OtcSaleClient,
  PriceMath,
  getAllocationAddr,
} from "@metadaoproject/programs";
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

type SetAllocationParams = Parameters<OtcSaleClient["setAllocationIx"]>[0];

export default function suite() {
  let otcSaleClient: OtcSaleClient;
  let quoteMint: PublicKey;
  let authority: Keypair;
  let otcSale: PublicKey;
  let recipient: PublicKey;
  let allocation: PublicKey;

  // Builds the instruction for the suite's sale and authority, and for the suite's recipient unless overridden.
  function setAllocation(
    baseAmount: BN,
    overrides: Partial<SetAllocationParams> = {},
  ) {
    return otcSaleClient
      .setAllocationIx({
        baseAmount,
        authority: authority.publicKey,
        otcSale,
        recipient,
        ...overrides,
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

  before(async function () {
    otcSaleClient = this.otcSale;
  });

  beforeEach(async function () {
    ({ quoteMint, authority, otcSale } = await setupOpenSale(this));

    recipient = Keypair.generate().publicKey;
    allocation = otcSaleClient.getAllocationAddress({ otcSale, recipient });
  });

  it("creates an allocation at version 0 and adds it to the total", async function () {
    const baseAmount = new BN(400_000 * 10 ** 6);
    const [, pdaBump] = getAllocationAddr({ otcSale, recipient });

    await setAllocation(baseAmount).rpc();

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(storedAllocation.version, 0);
    assert.ok(storedAllocation.otcSale.equals(otcSale));
    assert.ok(storedAllocation.recipient.equals(recipient));
    assert.equal(storedAllocation.baseAmount.toString(), baseAmount.toString());
    assert.equal(storedAllocation.quoteFunded.toString(), "0");
    assert.equal(storedAllocation.isSettled, false);
    assert.equal(storedAllocation.pdaBump, pdaBump);

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(
      storedSale.totalBaseAllocated.toString(),
      baseAmount.toString(),
    );
    assert.equal(storedSale.totalQuoteFunded.toString(), "0");
    assert.equal(storedSale.totalBaseSold.toString(), "0");
    assert.equal(storedSale.numAllocations, 1);
    assert.equal(storedSale.seqNum.toString(), "2");
  });

  it("grows and shrinks an unpaid allocation", async function () {
    const grownAmount = new BN(640_000 * 10 ** 6);
    const shrunkAmount = new BN(160_000 * 10 ** 6);
    await setAllocation(new BN(400_000 * 10 ** 6)).rpc();

    await setAllocation(grownAmount).rpc();

    const grownAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(grownAllocation.baseAmount.toString(), grownAmount.toString());

    const saleAfterGrow = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(
      saleAfterGrow.totalBaseAllocated.toString(),
      grownAmount.toString(),
    );

    await setAllocation(shrunkAmount).rpc();

    const shrunkAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(
      shrunkAllocation.baseAmount.toString(),
      shrunkAmount.toString(),
    );

    const saleAfterShrink = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(
      saleAfterShrink.totalBaseAllocated.toString(),
      shrunkAmount.toString(),
    );
    assert.equal(saleAfterShrink.totalBaseSold.toString(), "0");
    assert.equal(saleAfterShrink.numAllocations, 1);
    assert.equal(saleAfterShrink.seqNum.toString(), "4");
  });

  it("grows a part-paid allocation", async function () {
    const quoteFunded = new BN(100_000 * 10 ** 6);
    const grownAmount = new BN(640_000 * 10 ** 6);
    await setAllocation(new BN(400_000 * 10 ** 6)).rpc();
    await fund(quoteFunded).rpc();

    await setAllocation(grownAmount).rpc();

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(
      storedAllocation.baseAmount.toString(),
      grownAmount.toString(),
    );
    assert.equal(
      storedAllocation.quoteFunded.toString(),
      quoteFunded.toString(),
    );

    const baseBought = otcSaleClient.getBaseBought({
      baseAmount: grownAmount,
      quoteFunded,
      price: SALE_PRICE,
    });
    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(
      storedSale.totalBaseAllocated.toString(),
      grownAmount.toString(),
    );
    assert.equal(
      storedSale.totalQuoteFunded.toString(),
      quoteFunded.toString(),
    );
    assert.equal(storedSale.totalBaseSold.toString(), baseBought.toString());
  });

  it("shrinks a part-paid allocation to exactly what has been paid for", async function () {
    const baseAmount = new BN(400_000 * 10 ** 6);
    const quoteFunded = new BN(100_000 * 10 ** 6);
    await setAllocation(baseAmount).rpc();
    await fund(quoteFunded).rpc();
    const baseBought = otcSaleClient.getBaseBought({
      baseAmount,
      quoteFunded,
      price: SALE_PRICE,
    });

    await setAllocation(baseBought).rpc();

    const quoteOwed = otcSaleClient.getQuoteOwed({
      baseAmount: baseBought,
      price: SALE_PRICE,
    });
    assert.equal(quoteOwed.toString(), quoteFunded.toString());

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(storedAllocation.baseAmount.toString(), baseBought.toString());
    assert.equal(
      storedAllocation.quoteFunded.toString(),
      quoteFunded.toString(),
    );

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(
      storedSale.totalBaseAllocated.toString(),
      baseBought.toString(),
    );
    assert.equal(
      storedSale.totalQuoteFunded.toString(),
      quoteFunded.toString(),
    );
    assert.equal(storedSale.totalBaseSold.toString(), baseBought.toString());
  });

  it("closes an unpaid allocation at size zero and returns the rent to that call's payer", async function () {
    const closer = Keypair.generate();
    await setAllocation(new BN(400_000 * 10 ** 6)).rpc();
    const openAllocation = await this.banksClient.getAccount(allocation);

    await setAllocation(new BN(0), { payer: closer.publicKey })
      .signers([closer])
      .rpc();

    const closedAllocation = await this.banksClient.getAccount(allocation);
    assert.isNull(closedAllocation);

    const closerBalance = await this.banksClient.getBalance(closer.publicKey);
    assert.equal(closerBalance.toString(), openAllocation.lamports.toString());

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.totalBaseAllocated.toString(), "0");
    assert.equal(storedSale.numAllocations, 0);
    assert.equal(storedSale.seqNum.toString(), "3");
  });

  it("creates an allocation again after it was closed", async function () {
    const baseAmount = new BN(160_000 * 10 ** 6);
    await setAllocation(new BN(400_000 * 10 ** 6)).rpc();
    await setAllocation(new BN(0)).rpc();

    await setAllocation(baseAmount).rpc();

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(storedAllocation.version, 0);
    assert.ok(storedAllocation.otcSale.equals(otcSale));
    assert.ok(storedAllocation.recipient.equals(recipient));
    assert.equal(storedAllocation.baseAmount.toString(), baseAmount.toString());

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(
      storedSale.totalBaseAllocated.toString(),
      baseAmount.toString(),
    );
    assert.equal(storedSale.numAllocations, 1);
  });

  it("leaves no account behind when a recipient without an allocation is set to zero", async function () {
    await setAllocation(new BN(0)).rpc();

    const storedAllocation = await this.banksClient.getAccount(allocation);
    assert.isNull(storedAllocation);

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(storedSale.totalBaseAllocated.toString(), "0");
    assert.equal(storedSale.numAllocations, 0);
    assert.equal(storedSale.seqNum.toString(), "2");
  });

  it("lets a shrink of one allocation make room for another", async function () {
    const otherRecipient = Keypair.generate().publicKey;
    const otherAmount = new BN(400_000 * 10 ** 6);
    await setAllocation(SALE_TERMS.maxBaseAmount).rpc();

    const callbacks = expectError(
      "TotalBaseAllocatedAboveMax",
      "Should have rejected an allocation while the whole escrow is allocated",
    );

    await setAllocation(otherAmount, { recipient: otherRecipient })
      .rpc()
      .then(callbacks[0], callbacks[1]);

    await setAllocation(new BN(600_000 * 10 ** 6)).rpc();
    await setAllocation(otherAmount, { recipient: otherRecipient }).rpc();

    const otherAllocation = await otcSaleClient.getAllocation({
      otcSale,
      recipient: otherRecipient,
    });
    assert.ok(otherAllocation.recipient.equals(otherRecipient));
    assert.equal(otherAllocation.baseAmount.toString(), otherAmount.toString());

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(
      storedSale.totalBaseAllocated.toString(),
      SALE_TERMS.maxBaseAmount.toString(),
    );
    assert.equal(storedSale.numAllocations, 2);
  });

  it("keeps the tokens sold equal to the sum of the tokens bought when a token atom costs less than a USDC atom", async function () {
    // With both floors and the min quote amount at zero, a price of 0.50 can be locked. One USDC atom then pays for two token atoms.
    const price = PriceMath.getAmmPrice(0.5, 6, 6);
    ({ quoteMint, authority, otcSale } = await setupOpenSale(
      this,
      {
        minPremiumBps: -10_000,
        minPrice: new BN(0),
        minQuoteAmount: new BN(0),
      },
      price,
    ));
    allocation = otcSaleClient.getAllocationAddress({ otcSale, recipient });

    // The cost of an odd number of token atoms is rounded up, so its last USDC atom pays for one token atom more than the allocation holds.
    const baseAmount = new BN(100 * 10 ** 6 + 1);
    const grownAmount = baseAmount.addn(1);
    const quoteFunded = otcSaleClient.getQuoteOwed({ baseAmount, price });
    await setAllocation(baseAmount).rpc();
    await fund(quoteFunded).rpc();

    const otherRecipient = Keypair.generate().publicKey;
    const otherAmount = new BN(200 * 10 ** 6);
    const otherFunded = new BN(30 * 10 ** 6);
    await setAllocation(otherAmount, { recipient: otherRecipient }).rpc();
    await fund(otherFunded, otherRecipient).rpc();
    const otherBought = otcSaleClient.getBaseBought({
      baseAmount: otherAmount,
      quoteFunded: otherFunded,
      price,
    });

    const boughtBeforeGrow = otcSaleClient.getBaseBought({
      baseAmount,
      quoteFunded,
      price,
    });
    const saleBeforeGrow = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(
      saleBeforeGrow.totalBaseSold.toString(),
      boughtBeforeGrow.add(otherBought).toString(),
    );

    await setAllocation(grownAmount).rpc();

    const boughtAfterGrow = otcSaleClient.getBaseBought({
      baseAmount: grownAmount,
      quoteFunded,
      price,
    });
    assert.equal(boughtAfterGrow.sub(boughtBeforeGrow).toString(), "1");

    const saleAfterGrow = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(
      saleAfterGrow.totalBaseSold.toString(),
      boughtAfterGrow.add(otherBought).toString(),
    );

    // The extra token atom costs nothing more, so the allocation is still fully paid and takes no further payment.
    const quoteOwedAfterGrow = otcSaleClient.getQuoteOwed({
      baseAmount: grownAmount,
      price,
    });
    assert.equal(quoteOwedAfterGrow.toString(), quoteFunded.toString());

    const callbacks = expectError(
      "QuoteAmountAboveOwed",
      "Should have rejected a payment into an allocation that owes nothing more",
    );

    await fund(new BN(1)).rpc().then(callbacks[0], callbacks[1]);

    await setAllocation(baseAmount).rpc();

    const saleAfterShrink = await otcSaleClient.fetchOtcSale(otcSale);
    assert.equal(
      saleAfterShrink.totalBaseSold.toString(),
      boughtBeforeGrow.add(otherBought).toString(),
    );
    assert.equal(
      saleAfterShrink.totalQuoteFunded.toString(),
      quoteFunded.add(otherFunded).toString(),
    );
  });

  it("accepts a call one second before the funding deadline", async function () {
    const baseAmount = new BN(400_000 * 10 ** 6);
    await this.advanceBySeconds(SALE_TERMS.fundingWindowSeconds - 1);

    await setAllocation(baseAmount).rpc();

    const storedAllocation = await otcSaleClient.fetchAllocation(allocation);
    assert.equal(storedAllocation.baseAmount.toString(), baseAmount.toString());
  });

  it("keeps the version and the search fields at fixed offsets", async function () {
    await setAllocation(new BN(400_000 * 10 ** 6)).rpc();

    const account = await this.banksClient.getAccount(allocation);
    const data = Buffer.from(account.data);

    assert.equal(data.length, 92);
    assert.equal(data.readUInt16LE(8), 0);
    assert.ok(new PublicKey(data.subarray(10, 42)).equals(otcSale));
    assert.ok(new PublicKey(data.subarray(42, 74)).equals(recipient));
  });

  it("rejects a signer that is not the authority", async function () {
    const impostor = Keypair.generate();

    const callbacks = expectError(
      "InvalidAuthority",
      "Should have rejected a signer that is not the authority",
    );

    await otcSaleClient
      .setAllocationIx({
        baseAmount: new BN(400_000 * 10 ** 6),
        authority: impostor.publicKey,
        otcSale,
        recipient,
      })
      .signers([impostor])
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale that is awaiting its price", async function () {
    ({ authority, otcSale } = await setupSale(this));

    const callbacks = expectError(
      "SaleNotOpen",
      "Should have rejected a sale whose price is not locked",
    );

    await setAllocation(new BN(400_000 * 10 ** 6))
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale that expired without a price", async function () {
    ({ authority, otcSale } = await setupSale(this));
    await this.advanceBySeconds(SALE_TERMS.maxTwapWindowSeconds + 1);
    await otcSaleClient.expireSaleIx({ otcSale }).rpc();

    const callbacks = expectError(
      "SaleNotOpen",
      "Should have rejected a sale that expired",
    );

    await setAllocation(new BN(400_000 * 10 ** 6))
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a call at exactly the funding deadline", async function () {
    await this.advanceBySeconds(SALE_TERMS.fundingWindowSeconds);

    const callbacks = expectError(
      "FundingDeadlineReached",
      "Should have rejected a new allocation in the second funding closes",
    );

    await setAllocation(new BN(400_000 * 10 ** 6))
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a resize after the funding deadline", async function () {
    await setAllocation(new BN(400_000 * 10 ** 6)).rpc();
    await this.advanceBySeconds(SALE_TERMS.fundingWindowSeconds + 1);

    const shrink = expectError(
      "FundingDeadlineReached",
      "Should have rejected a shrink after funding closed",
    );

    await setAllocation(new BN(160_000 * 10 ** 6))
      .rpc()
      .then(shrink[0], shrink[1]);

    const removal = expectError(
      "FundingDeadlineReached",
      "Should have rejected a size of zero after funding closed",
    );

    await setAllocation(new BN(0)).rpc().then(removal[0], removal[1]);
  });

  it("rejects an allocation above the max base amount", async function () {
    const callbacks = expectError(
      "TotalBaseAllocatedAboveMax",
      "Should have rejected an allocation one above the escrow",
    );

    await setAllocation(SALE_TERMS.maxBaseAmount.addn(1))
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a grow that takes the total above the max base amount", async function () {
    const otherRecipient = Keypair.generate().publicKey;
    await setAllocation(new BN(600_000 * 10 ** 6)).rpc();
    await setAllocation(new BN(400_000 * 10 ** 6), {
      recipient: otherRecipient,
    }).rpc();

    const callbacks = expectError(
      "TotalBaseAllocatedAboveMax",
      "Should have rejected a grow of one past the escrow",
    );

    await setAllocation(new BN(600_000 * 10 ** 6 + 1))
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a shrink below what has been paid for", async function () {
    const baseAmount = new BN(400_000 * 10 ** 6);
    const quoteFunded = new BN(100_000 * 10 ** 6);
    await setAllocation(baseAmount).rpc();
    await fund(quoteFunded).rpc();
    const baseBought = otcSaleClient.getBaseBought({
      baseAmount,
      quoteFunded,
      price: SALE_PRICE,
    });

    const shrink = expectError(
      "AllocationBelowFunded",
      "Should have rejected a size one token atom under what has been paid for",
    );

    await setAllocation(baseBought.subn(1)).rpc().then(shrink[0], shrink[1]);

    const removal = expectError(
      "AllocationBelowFunded",
      "Should have rejected a size of zero on a paid allocation",
    );

    await setAllocation(new BN(0)).rpc().then(removal[0], removal[1]);
  });

  it("rejects a size whose cost does not fit in a u64", async function () {
    const callbacks = expectError(
      "TotalBaseAllocatedAboveMax",
      "Should have rejected the largest size there is",
    );

    await setAllocation(new BN(2).pow(new BN(64)).subn(1))
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects an allocation account that is not the recipient's", async function () {
    const otherAllocation = otcSaleClient.getAllocationAddress({
      otcSale,
      recipient: Keypair.generate().publicKey,
    });

    const callbacks = expectError(
      "ConstraintSeeds",
      "Should have rejected another recipient's allocation address",
    );

    await setAllocation(new BN(400_000 * 10 ** 6))
      .accountsPartial({ allocation: otherAllocation })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale account with another version", async function () {
    await setAccountVersion(this, otcSale, 1);

    const callbacks = expectError(
      "InvalidSaleVersion",
      "Should have rejected a sale at version 1",
    );

    await setAllocation(new BN(400_000 * 10 ** 6))
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects an allocation account with another version", async function () {
    await setAllocation(new BN(400_000 * 10 ** 6)).rpc();
    await setAccountVersion(this, allocation, 1);

    const callbacks = expectError(
      "InvalidAllocationVersion",
      "Should have rejected an allocation at version 1",
    );

    await setAllocation(new BN(640_000 * 10 ** 6))
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });
}
