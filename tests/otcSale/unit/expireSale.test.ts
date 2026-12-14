import { OtcSaleClient, PriceMath } from "@metadaoproject/programs";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import BN from "bn.js";
import { assert } from "chai";
import { expectError } from "../../utils.js";
import {
  SALE_TERMS,
  setAccountVersion,
  setupOpenSale,
  setupSale,
} from "../utils.js";

const PRICE = PriceMath.getAmmPrice(1.25, 6, 6);

export default function suite() {
  let otcSaleClient: OtcSaleClient;
  let baseMint: PublicKey;
  let quoteMint: PublicKey;
  let dao: PublicKey;
  let seller: Keypair;
  let authority: Keypair;
  let otcSale: PublicKey;

  function lockPrice() {
    return otcSaleClient
      .lockPriceIx({
        price: PRICE,
        authority: authority.publicKey,
        otcSale,
        dao,
      })
      .signers([authority]);
  }

  before(async function () {
    otcSaleClient = this.otcSale;
  });

  beforeEach(async function () {
    ({ baseMint, quoteMint, dao, seller, authority, otcSale } =
      await setupSale(this));
  });

  it("fails a sale one second after the longest TWAP window and moves no funds", async function () {
    await this.advanceBySeconds(SALE_TERMS.maxTwapWindowSeconds + 1);

    await otcSaleClient.expireSaleIx({ otcSale }).rpc();

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(storedSale.state.failed);
    assert.equal(storedSale.seqNum.toString(), "1");
    assert.equal(storedSale.price.toString(), "0");
    assert.equal(storedSale.priceLockedAtTimestamp.toString(), "0");
    assert.equal(storedSale.twapEndAggregator.toString(), "0");
    assert.equal(storedSale.isSellerSettled, false);

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(
      baseVaultBalance.toString(),
      SALE_TERMS.maxBaseAmount.toString(),
    );

    const quoteVaultBalance = await this.getTokenBalance(quoteMint, otcSale);
    assert.equal(quoteVaultBalance.toString(), "0");

    const sellerBalance = await this.getTokenBalance(
      baseMint,
      seller.publicKey,
    );
    assert.equal(sellerBalance.toString(), "0");
  });

  it("can be called by a wallet with no role in the sale", async function () {
    const stranger = Keypair.generate();
    const fundTx = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: this.payer.publicKey,
        toPubkey: stranger.publicKey,
        lamports: 1_000_000_000,
      }),
    );
    const [fundBlockhash] = await this.banksClient.getLatestBlockhash();
    fundTx.recentBlockhash = fundBlockhash;
    fundTx.feePayer = this.payer.publicKey;
    fundTx.sign(this.payer);
    await this.banksClient.processTransaction(fundTx);

    await this.advanceBySeconds(SALE_TERMS.maxTwapWindowSeconds + 1);

    // The stranger pays the fee and is the only signer of the transaction.
    const expireTx = await otcSaleClient
      .expireSaleIx({ otcSale })
      .transaction();
    const [expireBlockhash] = await this.banksClient.getLatestBlockhash();
    expireTx.recentBlockhash = expireBlockhash;
    expireTx.feePayer = stranger.publicKey;
    expireTx.sign(stranger);
    await this.banksClient.processTransaction(expireTx);

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(storedSale.state.failed);
  });

  it("leaves a sale that lock_price rejects", async function () {
    await this.advanceBySeconds(SALE_TERMS.maxTwapWindowSeconds + 1);
    await otcSaleClient.expireSaleIx({ otcSale }).rpc();

    const callbacks = expectError(
      "SaleNotAwaitingPrice",
      "Should have rejected a lock on an expired sale",
    );

    await lockPrice().rpc().then(callbacks[0], callbacks[1]);
  });

  it("rejects a call at exactly the end of the longest TWAP window", async function () {
    await this.advanceBySeconds(SALE_TERMS.maxTwapWindowSeconds);

    const callbacks = expectError(
      "MaxTwapWindowNotPassed",
      "Should have rejected a call in the last second of the longest window",
    );

    await otcSaleClient
      .expireSaleIx({ otcSale })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a call before the end of the longest TWAP window", async function () {
    await this.advanceBySeconds(SALE_TERMS.minTwapWindowSeconds);

    const callbacks = expectError(
      "MaxTwapWindowNotPassed",
      "Should have rejected a call while the price can still be locked",
    );

    await otcSaleClient
      .expireSaleIx({ otcSale })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale that is open", async function () {
    await this.advanceBySeconds(SALE_TERMS.maxTwapWindowSeconds);
    await lockPrice().rpc();
    await this.advanceBySeconds(1);

    const callbacks = expectError(
      "SaleNotAwaitingPrice",
      "Should have rejected a sale whose price is locked",
    );

    await otcSaleClient
      .expireSaleIx({ otcSale })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale that is already final", async function () {
    await this.advanceBySeconds(SALE_TERMS.maxTwapWindowSeconds + 1);
    await otcSaleClient.expireSaleIx({ otcSale }).rpc();

    const callbacks = expectError(
      "SaleNotAwaitingPrice",
      "Should have rejected a second expiry",
    );

    await otcSaleClient
      .expireSaleIx({ otcSale })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale that succeeded", async function () {
    // With both minimums at zero, a sale succeeds with nothing sold.
    ({ otcSale } = await setupOpenSale(this, {
      minBaseAmount: new BN(0),
      minQuoteAmount: new BN(0),
    }));
    await this.advanceBySeconds(SALE_TERMS.fundingWindowSeconds);
    await otcSaleClient.finalizeSaleIx({ otcSale }).rpc();

    const storedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(storedSale.state.succeeded);

    const callbacks = expectError(
      "SaleNotAwaitingPrice",
      "Should have rejected a sale that succeeded",
    );

    await otcSaleClient
      .expireSaleIx({ otcSale })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a sale account with another version", async function () {
    await setAccountVersion(this, otcSale, 1);
    await this.advanceBySeconds(SALE_TERMS.maxTwapWindowSeconds + 1);

    const callbacks = expectError(
      "InvalidSaleVersion",
      "Should have rejected a sale at version 1",
    );

    await otcSaleClient
      .expireSaleIx({ otcSale })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });
}
