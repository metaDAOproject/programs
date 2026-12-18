import { OtcSaleClient } from "@metadaoproject/programs";
import {
  Keypair,
  LAMPORTS_PER_SOL,
  TransactionInstruction,
} from "@solana/web3.js";
import { MEMO_PROGRAM_ID } from "@solana/spl-memo";
import BN from "bn.js";
import { assert } from "chai";
import { LiteSVMProvider } from "../litesvm/index.js";
import { executeVaultTransaction, passProposal } from "../utils.js";
import {
  DAY_IN_SECONDS,
  SALE_PRICE,
  SALE_TERMS,
  giveSol,
  giveUsdc,
  refillTestWalletUsdc,
  setupDao,
} from "../otcSale/utils.js";

// What the treasury puts in escrow: 1,000,000 tokens.
const ESCROW = SALE_TERMS.maxBaseAmount;
// The sale's one allocation: 640,000 tokens, which cost 800,000 USDC at 1.25.
const BASE_AMOUNT = new BN(640_000 * 10 ** 6);

export default function suite() {
  let otcSaleClient: OtcSaleClient;

  before(async function () {
    const provider = new LiteSVMProvider(this.context);
    this.otcSale = OtcSaleClient.createClient({
      provider: provider as any,
    });
    otcSaleClient = this.otcSale;
  });

  beforeEach(async function () {
    await refillTestWalletUsdc(this);
  });

  it("starts a sale from a passed proposal, locks its price while another proposal is live and pays the treasury", async function () {
    const { baseMint, quoteMint, dao } = await setupDao(this);
    const storedDao = await this.futarchy.getDao(dao);
    const treasury = storedDao.squadsMultisigVault;

    // The treasury holds the tokens it will sell, and the SOL that pays the rent of the sale's accounts.
    await this.mintTo(baseMint, treasury, this.payer, ESCROW.toNumber());
    giveSol(this, treasury, LAMPORTS_PER_SOL);

    const authority = Keypair.generate();
    const nonce = new BN(0);
    const otcSale = otcSaleClient.getOtcSaleAddress({
      seller: treasury,
      baseMint,
      quoteMint,
      nonce,
    });
    const initializeSaleIx = await otcSaleClient
      .initializeSaleIx({
        ...SALE_TERMS,
        nonce,
        authority: authority.publicKey,
        seller: treasury,
        payer: treasury,
        dao,
        baseMint,
        quoteMint,
      })
      .instruction();

    const saleProposal = await this.initializeAndLaunchProposal({
      dao,
      instructions: [initializeSaleIx],
    });

    // The trades that pass the proposal start by splitting 10 of the test wallet's tokens.
    await this.mintTo(baseMint, this.payer.publicKey, this.payer, 10 * 10 ** 6);
    await passProposal(this, {
      dao,
      proposal: saleProposal.proposal,
      baseMint,
      quoteMint,
    });
    await executeVaultTransaction(this, dao, saleProposal.squadsTransaction);

    const startedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(startedSale.state.awaitingPrice);
    assert.ok(startedSale.seller.equals(treasury));
    assert.ok(startedSale.authority.equals(authority.publicKey));
    assert.ok(startedSale.dao.equals(dao));

    const baseVaultBalance = await this.getTokenBalance(baseMint, otcSale);
    assert.equal(baseVaultBalance.toString(), ESCROW.toString());

    const treasuryBaseBalanceAfterEscrow = await this.getTokenBalance(
      baseMint,
      treasury,
    );
    assert.equal(treasuryBaseBalanceAfterEscrow.toString(), "0");

    // A second proposal goes live and stays live, which splits the DAO's market into its spot, pass and fail pools.
    await this.initializeAndLaunchProposal({
      dao,
      instructions: [
        new TransactionInstruction({
          programId: MEMO_PROGRAM_ID,
          keys: [],
          data: Buffer.from("another proposal"),
        }),
      ],
      transactionIndex: 2n,
    });
    await this.advanceBySeconds(4 * DAY_IN_SECONDS);

    const daoAtLock = await this.futarchy.getDao(dao);
    assert.isDefined(daoAtLock.amm.state.futarchy);
    const spotOracle = daoAtLock.amm.state.futarchy.spot.oracle;
    const clock = await this.banksClient.getClock();
    const now = new BN(clock.unixTimestamp.toString());
    const spotReading = spotOracle.aggregator.add(
      spotOracle.lastObservation.mul(now.sub(spotOracle.lastUpdatedTimestamp)),
    );

    await otcSaleClient
      .lockPriceIx({
        price: SALE_PRICE,
        authority: authority.publicKey,
        otcSale,
        dao,
      })
      .signers([authority])
      .rpc();

    const lockedSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(lockedSale.state.open);
    assert.equal(
      lockedSale.twapEndAggregator.toString(),
      spotReading.toString(),
    );

    const recipient = Keypair.generate();
    await otcSaleClient
      .setAllocationIx({
        baseAmount: BASE_AMOUNT,
        authority: authority.publicKey,
        otcSale,
        recipient: recipient.publicKey,
      })
      .signers([authority])
      .rpc();

    const quoteOwed = otcSaleClient.getQuoteOwed({
      baseAmount: BASE_AMOUNT,
      price: SALE_PRICE,
    });
    assert.equal(quoteOwed.toString(), (800_000 * 10 ** 6).toString());
    await giveUsdc(this, recipient.publicKey, quoteOwed.toNumber());
    await otcSaleClient
      .fundIx({
        quoteAmount: quoteOwed,
        otcSale,
        recipient: recipient.publicKey,
        quoteMint,
        funder: recipient.publicKey,
      })
      .signers([recipient])
      .rpc();

    await this.advanceBySeconds(SALE_TERMS.fundingWindowSeconds);
    await otcSaleClient.finalizeSaleIx({ otcSale }).rpc();
    await otcSaleClient
      .settleSellerIx({
        otcSale,
        seller: treasury,
        baseMint,
        quoteMint,
        burnUnsold: SALE_TERMS.burnUnsold,
      })
      .rpc();

    const settledSale = await otcSaleClient.fetchOtcSale(otcSale);
    assert.isDefined(settledSale.state.succeeded);
    assert.equal(settledSale.isSellerSettled, true);

    const treasuryQuoteBalance = await this.getTokenBalance(
      quoteMint,
      treasury,
    );
    assert.equal(treasuryQuoteBalance.toString(), quoteOwed.toString());

    const baseBought = otcSaleClient.getBaseBought({
      baseAmount: BASE_AMOUNT,
      quoteFunded: quoteOwed,
      price: SALE_PRICE,
    });
    const treasuryBaseBalance = await this.getTokenBalance(baseMint, treasury);
    assert.equal(
      treasuryBaseBalance.toString(),
      ESCROW.sub(baseBought).toString(),
    );
  });
}
