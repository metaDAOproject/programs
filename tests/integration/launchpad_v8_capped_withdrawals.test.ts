import {
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import BN from "bn.js";
import { assert } from "chai";
import {
  MAINNET_USDC,
  LAUNCHPAD_V0_8_PROGRAM_ID,
  LAUNCHPAD_V0_8_MAINNET_METEORA_CONFIG,
  MintGovernorClient,
  PerformancePackageV2Client,
} from "@metadaoproject/programs";
import type { PerformancePackageV2LimitsParams } from "@metadaoproject/programs";
import { LaunchpadClient } from "@metadaoproject/programs/launchpad/v0.8";
import {
  getMaxTokenWithdrawal,
  getSellProceedsEstimate,
  getSellQuoteUsage,
  getTokenQuoteUsage,
} from "@metadaoproject/programs/performance_package_v2/v0.7/withdrawalLimits";
import { executeViaVault } from "../futarchy/utils.js";
import { initializeMintWithSeeds } from "../launchpad_v8/utils.js";
import { createLookupTableForTransaction, expectError } from "../utils.js";

// The launch raises 500,000 USDC for 10,000,000 tokens, a launch price of $0.05.
// A fifth of the raise opens the Dao's spot pool against 2,000,000 tokens.
const RAISE = 500_000 * 10 ** 6;
// The launchpad splits the package into five equal tranches. The first unlocks
// once the Dao's TWAP is twice the launch price.
const PACKAGE_AMOUNT = 5_000_000 * 10 ** 6;
const TRANCHE_AMOUNT = 1_000_000 * 10 ** 6;
const FIRST_TRANCHE_TWAP = "100000000000";
// At most 250,000 tokens or 100,000 USDC per 30-day window. The pool prices the
// token near $0.20 when the withdrawals happen, so the token cap is worth about
// 50,000 USDC and is the cap that binds.
const TOKEN_CAP = 250_000 * 10 ** 6;
const QUOTE_CAP = 100_000 * 10 ** 6;
const ONE_HOUR = 60 * 60;
const ONE_DAY = 24 * ONE_HOUR;
const THIRTY_DAYS = 30 * ONE_DAY;
const ONE_YEAR = 365 * ONE_DAY;

export default function suite() {
  let launchpadClient: LaunchpadClient;
  let mintGovernorClient: MintGovernorClient;
  let ppClient: PerformancePackageV2Client;
  let recipient: Keypair;
  let mint: PublicKey;
  let dao: PublicKey;
  let daoVault: PublicKey;
  let performancePackage: PublicKey;
  let mintGovernor: PublicKey;
  let mintAuthority: PublicKey;

  before(async function () {
    launchpadClient = this.launchpad_v8;
    mintGovernorClient = launchpadClient.mintGovernorClient;
    ppClient = launchpadClient.performancePackageV2;

    // settle_launch creates the launch's Meteora pool, which needs a Meteora config that names the launchpad as its pool creator
    const dynamicConfig = await this.banksClient.getAccount(
      new PublicKey("4mPQ4VuvvtYL3CeMPt14Uj1CLpBWcVdJoLoTH9ea4Kod"),
    );

    const poolCreatorAuthorityOffset = 8 + 32;
    const configTypeOffset = 8 + 32 + 32 + 128 + 1 + 1;

    const [poolCreatorAuthority] = PublicKey.findProgramAddressSync(
      [Buffer.from("damm_pool_creator_authority")],
      LAUNCHPAD_V0_8_PROGRAM_ID,
    );

    dynamicConfig.data.set(
      poolCreatorAuthority.toBuffer(),
      poolCreatorAuthorityOffset,
    );
    dynamicConfig.data.set([1], configTypeOffset);

    this.context.setAccount(
      LAUNCHPAD_V0_8_MAINNET_METEORA_CONFIG,
      dynamicConfig,
    );
  });

  async function clockNow(ctx: Mocha.Context) {
    const clock = await ctx.banksClient.getClock();
    return Number(clock.unixTimestamp);
  }

  function storedPackage() {
    return ppClient.fetchPerformancePackage(performancePackage);
  }

  async function usage() {
    const stored = await storedPackage();
    const { windowIndex, tokensUsed, quoteUsed } =
      stored.withdrawalPolicy.usage;
    return {
      windowIndex: windowIndex.toString(),
      tokensUsed: tokensUsed.toString(),
      quoteUsed: quoteUsed.toString(),
    };
  }

  // Plain JSON, so BNs and keys compare by value.
  function asJson(value: unknown) {
    return JSON.parse(JSON.stringify(value));
  }

  // Runs a launch through finalize_launch, which creates the package for the recipient. The payer is the launch authority and the only funder.
  async function finaliseLaunch(ctx: Mocha.Context) {
    const launchSeconds = 2 * ONE_DAY;

    const { tokenMint, launch, launchSigner } = await initializeMintWithSeeds(
      ctx.banksClient,
      launchpadClient,
      ctx.payer,
    );
    mint = tokenMint;

    await launchpadClient
      .initializeLaunchIx({
        tokenName: "META",
        tokenSymbol: "META",
        tokenUri: "https://example.com",
        minimumRaiseAmount: new BN(RAISE),
        secondsForLaunch: launchSeconds,
        baseMint: mint,
        monthlySpendingLimitAmount: new BN(25_000 * 10 ** 6),
        monthlySpendingLimitMembers: [ctx.payer.publicKey],
        performancePackageGrantee: recipient.publicKey,
        performancePackageTokenAmount: new BN(PACKAGE_AMOUNT),
        monthsUntilInsidersCanUnlock: 24,
        teamAddress: PublicKey.default,
        hasBidWall: false,
      })
      .rpc();
    await launchpadClient.startLaunchIx({ launch }).rpc();
    await launchpadClient.fundIx({ launch, amount: new BN(RAISE) }).rpc();

    await ctx.advanceBySeconds(launchSeconds + 1);
    await launchpadClient.closeLaunchIx({ launch }).rpc();
    await launchpadClient
      .setFundingRecordApprovalIx({
        launch,
        funder: ctx.payer.publicKey,
        approvedAmount: new BN(RAISE),
      })
      .rpc();

    // settle_launch names more accounts than fit in a transaction without a lookup table
    const settleTx = await launchpadClient
      .settleLaunchIx({
        launch,
        baseMint: mint,
        launchAuthority: ctx.payer.publicKey,
      })
      .transaction();
    const lookupTable = await createLookupTableForTransaction(settleTx, ctx);
    const [blockhash] = await ctx.banksClient.getLatestBlockhash();
    const settleMessage = new TransactionMessage({
      payerKey: ctx.payer.publicKey,
      recentBlockhash: blockhash,
      instructions: settleTx.instructions,
    }).compileToV0Message([lookupTable]);
    const settleVersionedTx = new VersionedTransaction(settleMessage);
    settleVersionedTx.sign([ctx.payer]);
    await ctx.banksClient.processTransaction(settleVersionedTx);

    await launchpadClient
      .finalizeLaunchIx({
        launch,
        baseMint: mint,
        performancePackageGrantee: recipient.publicKey,
      })
      .rpc();

    const storedLaunch = await launchpadClient.fetchLaunch(launch);
    dao = storedLaunch.dao;
    daoVault = storedLaunch.daoVault;
    mintGovernor = launchpadClient.getMintGovernorAddress({
      baseMint: mint,
      launchSigner,
    });
    performancePackage = launchpadClient.getLaunchPerformancePackageAddress({
      launch,
    });
    mintAuthority = launchpadClient.getMintAuthorityAddress({
      mintGovernor,
      authorizedMinter: performancePackage,
    });
  }

  function buy(ctx: Mocha.Context, quoteAmount: number) {
    return ctx.futarchy
      .spotSwapIx({
        dao,
        baseMint: mint,
        swapType: "buy",
        inputAmount: new BN(quoteAmount),
      })
      .rpc();
  }

  function startUnlock() {
    return ppClient
      .startUnlockIx({
        performancePackage,
        signer: recipient.publicKey,
        dao,
      })
      .signers([recipient])
      .rpc();
  }

  function withdrawTokens(amount: BN) {
    return ppClient
      .withdrawTokensIx({
        performancePackage,
        mint,
        mintGovernor,
        mintAuthority,
        recipient: recipient.publicKey,
        amount,
        dao,
      })
      .signers([recipient])
      .rpc();
  }

  // The SDK's maximum token withdrawal at the current clock.
  async function maxWithdrawal(ctx: Mocha.Context) {
    const stored = await storedPackage();
    const storedDao = await ctx.futarchy.getDao(dao);
    const now = await clockNow(ctx);
    return getMaxTokenWithdrawal({
      performancePackage: stored,
      now,
      dao: storedDao,
    });
  }

  it("caps a launchpad package's withdrawals under unlock terms the Dao proposes, then pays out the rest when the package closes", async function () {
    recipient = Keypair.generate();
    await finaliseLaunch(this);

    // The launchpad makes the Dao's Squads vault the package's authority and sets no limits
    const finalised = await storedPackage();
    const [firstTranche] = finalised.rewardFunction.threshold.tranches;
    assert.equal(finalised.authority.toBase58(), daoVault.toBase58());
    assert.isNull(finalised.withdrawalPolicy);
    assert.equal(firstTranche.threshold.toString(), FIRST_TRANCHE_TWAP);
    assert.equal(
      firstTranche.cumulativeAmount.toString(),
      TRANCHE_AMOUNT.toString(),
    );

    const beforeCliff = expectError(
      "UnlockTimestampNotReached",
      "started an unlock before the launch's two-year cliff",
    );
    await startUnlock().then(beforeCliff[0], beforeCliff[1]);

    // The vault signs the proposal as the package's authority, so it is also the one that pays the change request's rent
    this.context.setAccount(daoVault, {
      executable: false,
      owner: SystemProgram.programId,
      lamports: 1_000_000_000,
      data: Buffer.alloc(0),
    });

    // The Dao proposes unlock terms that move the cliff to now and cap withdrawals. The recipient accepts them an hour later.
    const proposedAt = await clockNow(this);
    const limits: PerformancePackageV2LimitsParams = {
      endTimestamp: new BN(proposedAt + ONE_YEAR),
      windowSeconds: THIRTY_DAYS,
      maxTokensPerWindow: new BN(TOKEN_CAP),
      maxQuotePerWindow: new BN(QUOTE_CAP),
      withdrawalMode: { both: {} },
    };
    const pdaNonce = 0;
    const [changeRequest] = ppClient.getChangeRequestAddr(
      performancePackage,
      daoVault,
      pdaNonce,
    );
    const proposeIx = await ppClient
      .proposeChangeIx({
        performancePackage,
        proposer: daoVault,
        payer: daoVault,
        pdaNonce,
        newUnlockTerms: { minUnlockTimestamp: new BN(proposedAt), limits },
      })
      .instruction();
    await executeViaVault(this, dao, [proposeIx]);

    await this.advanceBySeconds(ONE_HOUR);
    const executedAt = await clockNow(this);
    await ppClient
      .executeChangeIx({
        performancePackage,
        changeRequest,
        executor: recipient.publicKey,
        rentDestination: daoVault,
      })
      .signers([recipient])
      .rpc();

    const withTerms = await storedPackage();
    const usageUnderNewTerms = await usage();
    assert.equal(
      withTerms.minUnlockTimestamp.toString(),
      proposedAt.toString(),
    );
    assert.deepEqual(
      asJson(withTerms.withdrawalPolicy.limits),
      asJson({ startTimestamp: new BN(executedAt), ...limits }),
    );
    assert.deepEqual(usageUnderNewTerms, {
      windowIndex: "0",
      tokensUsed: "0",
      quoteUsed: "0",
    });

    // The Dao's TWAP starts recording a day after the launch settles
    await this.advanceBySeconds(ONE_DAY);

    // A 100,000 USDC buy roughly quadruples the pool's price, to about $0.20
    await buy(this, 100_000 * 10 ** 6);

    // A trade moves the oracle's observation towards the pool's price by at most a twentieth of the launch price, once a minute. 20 small buys take it from $0.05 to the first tranche's $0.10.
    for (let i = 0; i < 20; i++) {
      await this.advanceBySeconds(61);
      await buy(this, 10 * 10 ** 6);
    }
    const tradedDao = await this.futarchy.getDao(dao);
    assert.equal(
      tradedDao.amm.state.spot.spot.oracle.lastObservation.toString(),
      FIRST_TRANCHE_TWAP,
    );

    // No trade lands while the package unlocks, so the TWAP it reads is the observation it started at
    await startUnlock();
    await this.advanceBySeconds(
      withTerms.oracleReader.futarchyTwap.minDuration,
    );
    await ppClient
      .completeUnlockIx({
        performancePackage,
        signer: recipient.publicKey,
        dao,
      })
      .signers([recipient])
      .rpc();

    const unlocked = await storedPackage();
    const tokensAfterUnlock = await this.getTokenBalance(
      mint,
      recipient.publicKey,
    );
    assert.isDefined(unlocked.status.locked);
    assert.equal(
      unlocked.totalRewardsUnlocked.toString(),
      TRANCHE_AMOUNT.toString(),
    );
    assert.equal(unlocked.totalRewardsPaidOut.toString(), "0");
    assert.equal(tokensAfterUnlock, 0n);

    // The unlock took three months of the policy, so the first withdrawal falls in its fourth window
    const maximum = await maxWithdrawal(this);
    const daoBeforeWithdrawal = await this.futarchy.getDao(dao);
    const tokenCapQuoteValue = getTokenQuoteUsage(
      daoBeforeWithdrawal,
      new BN(TOKEN_CAP),
    );
    assert.equal(maximum.toString(), TOKEN_CAP.toString());

    await withdrawTokens(maximum);

    const tokensAfterFirstWithdrawal = await this.getTokenBalance(
      mint,
      recipient.publicKey,
    );
    const usageAfterFirstWithdrawal = await usage();
    assert.equal(tokensAfterFirstWithdrawal, BigInt(TOKEN_CAP));
    assert.deepEqual(usageAfterFirstWithdrawal, {
      windowIndex: "3",
      tokensUsed: TOKEN_CAP.toString(),
      quoteUsed: tokenCapQuoteValue.toString(),
    });

    const overCap = expectError(
      "TokenWindowLimitExceeded",
      "withdrew past the window's token cap",
    );
    await withdrawTokens(new BN(1)).then(overCap[0], overCap[1]);
    const maximumWithCapFull = await maxWithdrawal(this);
    assert.equal(maximumWithCapFull.toString(), "0");

    // A window later the cap is free again. Half of it is sold into the Dao's pool and the other half withdrawn as tokens.
    await this.advanceBySeconds(THIRTY_DAYS);
    const halfCap = new BN(TOKEN_CAP / 2);
    const daoBeforeSale = await this.futarchy.getDao(dao);
    const proceeds = getSellProceedsEstimate(daoBeforeSale, halfCap);
    const sellQuoteUsage = getSellQuoteUsage(daoBeforeSale, halfCap);

    await ppClient
      .withdrawViaSellIx({
        performancePackage,
        dao,
        mint,
        quoteMint: MAINNET_USDC,
        mintGovernor,
        mintAuthority,
        recipient: recipient.publicKey,
        amount: halfCap,
        minQuoteOut: proceeds,
      })
      .signers([recipient])
      .rpc();

    const quoteAfterSale = await this.getTokenBalance(
      MAINNET_USDC,
      recipient.publicKey,
    );
    const tokensAfterSale = await this.getTokenBalance(
      mint,
      recipient.publicKey,
    );
    const usageAfterSale = await usage();
    assert.equal(quoteAfterSale.toString(), proceeds.toString());
    assert.equal(tokensAfterSale, BigInt(TOKEN_CAP));
    // The quote cap is charged what the tokens were worth before the sale, which is more than the pool paid for them
    assert.isTrue(sellQuoteUsage.gt(proceeds));
    assert.deepEqual(usageAfterSale, {
      windowIndex: "4",
      tokensUsed: halfCap.toString(),
      quoteUsed: sellQuoteUsage.toString(),
    });

    const daoAfterSale = await this.futarchy.getDao(dao);
    const halfCapQuoteValue = getTokenQuoteUsage(daoAfterSale, halfCap);

    await withdrawTokens(halfCap);

    const tokensAfterSecondWithdrawal = await this.getTokenBalance(
      mint,
      recipient.publicKey,
    );
    const usageAfterSecondWithdrawal = await usage();
    const maximumAfterSecondWithdrawal = await maxWithdrawal(this);
    assert.equal(
      tokensAfterSecondWithdrawal,
      BigInt(TOKEN_CAP + TOKEN_CAP / 2),
    );
    assert.deepEqual(usageAfterSecondWithdrawal, {
      windowIndex: "4",
      tokensUsed: TOKEN_CAP.toString(),
      quoteUsed: sellQuoteUsage.add(halfCapQuoteValue).toString(),
    });
    assert.equal(maximumAfterSecondWithdrawal.toString(), "0");

    // The window's token cap is full, but closing the package still pays out everything that is unlocked and not yet withdrawn
    await ppClient
      .closePerformancePackageIx({
        performancePackage,
        mint,
        mintGovernor,
        mintAuthority,
        recipient: recipient.publicKey,
      })
      .rpc();

    const closedPackage = await this.banksClient.getAccount(performancePackage);
    const tokensAfterClose = await this.getTokenBalance(
      mint,
      recipient.publicKey,
    );
    const storedMintAuthority =
      await mintGovernorClient.fetchMintAuthority(mintAuthority);
    assert.isNull(closedPackage);
    // The recipient holds the whole first tranche except the half cap they sold
    assert.equal(tokensAfterClose, BigInt(TRANCHE_AMOUNT - TOKEN_CAP / 2));
    assert.equal(
      storedMintAuthority.totalMinted.toString(),
      TRANCHE_AMOUNT.toString(),
    );
  });
}
