import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import {
  ACCOUNT_SIZE,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { MEMO_PROGRAM_ID } from "@solana/spl-memo";
import BN from "bn.js";
import { assert } from "chai";
import {
  MintGovernorClient,
  PerformancePackageV2Client,
} from "@metadaoproject/programs";
import type { PerformancePackageV2LimitsParams } from "@metadaoproject/programs";
import {
  getSellProceedsEstimate,
  getSellQuoteUsage,
} from "@metadaoproject/programs/performance_package_v2/v0.7/withdrawalLimits";
import {
  createThresholdReward,
  runTwapUnlockCycle,
  setDaoConditionalQuoteReserves,
  setDaoOracle,
  setupPackageOnDao,
  setupPerformancePackageV2,
  writeOldLayoutPackage,
} from "../utils.js";
import { decodeCpiEvents, expectError } from "../../utils.js";

// The Dao's spot pool holds 10,000,000 tokens and 800,000 USDC, which prices the
// token at $0.08. The oracle's observation is set to the same price.
const POOL_BASE = 10_000_000 * 10 ** 6;
const POOL_QUOTE = 800_000 * 10 ** 6;
const POOL_PRICE = 80_000_000_000n;
// Kept by the payer, who sells it into the pool to push the price down
const DUMP_AMOUNT = 5_000_000 * 10 ** 6;

// 1,000,000 tokens are unlocked. Capped packages allow at most 250,000 tokens or
// 25,000 USDC per 30-day window. At $0.08 the token cap is worth 20,000 USDC,
// and the pool pays about 19,400 USDC for it.
const UNLOCKED_AMOUNT = 1_000_000 * 10 ** 6;
const TOKEN_CAP = 250_000 * 10 ** 6;
const QUOTE_CAP = 25_000 * 10 ** 6;
const TOKEN_CAP_QUOTE_VALUE = "20000000000";
// The first tranche unlocks at a TWAP of $0.05; the second waits for $1.
const REWARD_FUNCTION = createThresholdReward([
  {
    threshold: new BN(50_000_000_000),
    cumulativeAmount: new BN(UNLOCKED_AMOUNT),
  },
  {
    threshold: new BN(1_000_000_000_000),
    cumulativeAmount: new BN(2 * UNLOCKED_AMOUNT),
  },
]);
const MIN_DURATION = 10;
const ONE_DAY = 24 * 60 * 60;
const THIRTY_DAYS = 30 * ONE_DAY;
const ONE_YEAR = 365 * ONE_DAY;
const NO_USAGE = { windowIndex: "0", tokensUsed: "0", quoteUsed: "0" };

type SellOverrides = {
  minQuoteOut?: BN;
  recipient?: PublicKey;
  payer?: PublicKey;
  dao?: PublicKey;
};

export default function suite() {
  let mintGovernorClient: MintGovernorClient;
  let ppClient: PerformancePackageV2Client;
  let recipient: Keypair;
  let performancePackage: PublicKey;
  let mint: PublicKey;
  let quoteMint: PublicKey;
  let mintGovernor: PublicKey;
  let mintAuthority: PublicKey;
  let dao: PublicKey;

  before(async function () {
    mintGovernorClient = this.mintGovernor;
    ppClient = this.performancePackageV2;
  });

  beforeEach(async function () {
    recipient = Keypair.generate();
  });

  // Creates a package on a Dao that trades its mint, funds the Dao's spot pool,
  // unlocks the first tranche and sets the oracle's observation to the pool's
  // price. `limits: null` creates the package without limits.
  async function setupSellablePackage(
    ctx: Mocha.Context,
    {
      limits = {},
    }: { limits?: Partial<PerformancePackageV2LimitsParams> | null } = {},
  ) {
    const clock = await ctx.banksClient.getClock();
    const now = Number(clock.unixTimestamp);
    ({ performancePackage, mint, quoteMint, mintGovernor, mintAuthority, dao } =
      await setupPackageOnDao(ctx, {
        recipient: recipient.publicKey,
        minDuration: MIN_DURATION,
        rewardFunction: REWARD_FUNCTION,
        withdrawalLimits:
          limits === null
            ? null
            : {
                endTimestamp: new BN(now + ONE_YEAR),
                windowSeconds: THIRTY_DAYS,
                maxTokensPerWindow: new BN(TOKEN_CAP),
                maxQuotePerWindow: new BN(QUOTE_CAP),
                withdrawalMode: { both: {} },
                ...limits,
              },
      }));

    // Only the mint governor can mint the package's token, so the payer, who is its admin, makes themselves a minter to get tokens for the pool.
    await mintGovernorClient
      .addMintAuthorityIx({
        mintGovernor,
        admin: ctx.payer.publicKey,
        authorizedMinter: ctx.payer.publicKey,
        maxTotal: null,
      })
      .rpc();
    const payerTokenAccount = getAssociatedTokenAddressSync(
      mint,
      ctx.payer.publicKey,
    );
    await mintGovernorClient
      .mintTokensIx({
        mintGovernor,
        mint,
        destinationAta: payerTokenAccount,
        authorizedMinter: ctx.payer.publicKey,
        amount: new BN(POOL_BASE + DUMP_AMOUNT),
      })
      .preInstructions([
        createAssociatedTokenAccountIdempotentInstruction(
          ctx.payer.publicKey,
          payerTokenAccount,
          ctx.payer.publicKey,
          mint,
        ),
      ])
      .rpc();
    await ctx.mintTo(quoteMint, ctx.payer.publicKey, ctx.payer, POOL_QUOTE);
    await ctx.futarchy
      .provideLiquidityIx({
        dao,
        baseMint: mint,
        quoteMint,
        quoteAmount: new BN(POOL_QUOTE),
        maxBaseAmount: new BN(POOL_BASE),
      })
      .rpc();

    await runTwapUnlockCycle(ctx, {
      performancePackage,
      dao,
      recipient,
      twap: POOL_PRICE,
    });
    await setDaoOracle(ctx, dao, { lastObservation: POOL_PRICE });
  }

  function sellIx(amount: number, overrides: SellOverrides = {}) {
    return ppClient.withdrawViaSellIx({
      performancePackage,
      dao: overrides.dao ?? dao,
      mint,
      quoteMint,
      mintGovernor,
      mintAuthority,
      recipient: overrides.recipient ?? recipient.publicKey,
      payer: overrides.payer,
      amount: new BN(amount),
      minQuoteOut: overrides.minQuoteOut ?? new BN(0),
    });
  }

  function sell(amount: number, overrides: SellOverrides = {}) {
    return sellIx(amount, overrides).signers([recipient]).rpc();
  }

  // Sent through the banks client because it returns the inner instructions, which is where the sold event travels.
  async function sellAndReadEvent(
    ctx: Mocha.Context,
    amount: number,
    overrides: SellOverrides = {},
  ) {
    const tx = await sellIx(amount, overrides).transaction();
    const [blockhash] = await ctx.banksClient.getLatestBlockhash();
    tx.recentBlockhash = blockhash;
    tx.feePayer = ctx.payer.publicKey;
    tx.sign(ctx.payer, recipient);

    const meta = await ctx.banksClient.processTransaction(tx);
    const events = decodeCpiEvents(ppClient.program, meta);
    assert.equal(events.length, 1);
    assert.equal(events[0].name, "tokensSoldEvent");
    return events[0].data;
  }

  async function expectSellError(
    amount: number,
    error: string,
    message: string,
    overrides: SellOverrides = {},
  ) {
    const callbacks = expectError(error, message);
    await sell(amount, overrides).then(callbacks[0], callbacks[1]);
  }

  function withdrawTokens(amount: number) {
    return ppClient
      .withdrawTokensIx({
        performancePackage,
        mint,
        mintGovernor,
        mintAuthority,
        recipient: recipient.publicKey,
        amount: new BN(amount),
        dao,
      })
      .signers([recipient])
      .rpc();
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

  // What the Dao's spot pool pays for `amount` at its current reserves.
  async function estimateProceeds(
    ctx: Mocha.Context,
    amount: number,
  ): Promise<bigint> {
    const storedDao = await ctx.futarchy.getDao(dao);
    const estimate = getSellProceedsEstimate(storedDao, new BN(amount));
    return BigInt(estimate.toString());
  }

  // What a sale of `amount` records against the window's quote cap.
  async function sellQuoteUsage(
    ctx: Mocha.Context,
    amount: number,
  ): Promise<bigint> {
    const storedDao = await ctx.futarchy.getDao(dao);
    const quoteUsage = getSellQuoteUsage(storedDao, new BN(amount));
    return BigInt(quoteUsage.toString());
  }

  // Everything a refused sale must leave as it was: the mint's supply, the pool's reserves and the package.
  async function snapshot(ctx: Mocha.Context) {
    const mintAccount = await ctx.getMint(mint);
    const storedDao = await ctx.futarchy.getDao(dao);
    const state = storedDao.amm.state as any;
    const pool = state.spot?.spot ?? state.futarchy.spot;
    const stored = await storedPackage();
    return {
      supply: mintAccount.supply.toString(),
      baseReserves: pool.baseReserves.toString(),
      quoteReserves: pool.quoteReserves.toString(),
      performancePackage: JSON.stringify(stored),
    };
  }

  async function launchProposal(ctx: Mocha.Context) {
    await ctx.initializeAndLaunchProposal({
      dao,
      instructions: [
        {
          programId: MEMO_PROGRAM_ID,
          keys: [],
          data: Buffer.from("hello, world"),
        },
      ],
    });
  }

  function dumpIx(ctx: Mocha.Context) {
    return ctx.futarchy.spotSwapIx({
      dao,
      baseMint: mint,
      quoteMint,
      swapType: "sell",
      inputAmount: new BN(DUMP_AMOUNT),
    });
  }

  describe("without limits", function () {
    beforeEach(async function () {
      await setupSellablePackage(this, { limits: null });
    });

    it("mints the tokens, sells them into the Dao's spot pool and pays the proceeds to the recipient", async function () {
      // The recipient already holds tokens and USDC, so the sale has to leave the tokens alone and add to the USDC.
      const heldTokens = 100_000 * 10 ** 6;
      const heldQuote = 1_000 * 10 ** 6;
      await withdrawTokens(heldTokens);
      await this.mintTo(quoteMint, recipient.publicKey, this.payer, heldQuote);

      // More than a capped package could sell in one window
      const amount = 400_000 * 10 ** 6;
      const estimate = await estimateProceeds(this, amount);
      const storedBefore = await storedPackage();
      const mintBefore = await this.getMint(mint);
      const poolTokensBefore = await this.getTokenBalance(mint, dao);

      const sold = await sellAndReadEvent(this, amount);

      const recipientTokens = await this.getTokenBalance(
        mint,
        recipient.publicKey,
      );
      const recipientQuote = await this.getTokenBalance(
        quoteMint,
        recipient.publicKey,
      );
      const mintAfter = await this.getMint(mint);
      const poolTokensAfter = await this.getTokenBalance(mint, dao);
      const storedMintAuthority =
        await mintGovernorClient.fetchMintAuthority(mintAuthority);
      assert.equal(recipientTokens, BigInt(heldTokens));
      assert.equal(recipientQuote, BigInt(heldQuote) + estimate);
      assert.equal(mintAfter.supply, mintBefore.supply + BigInt(amount));
      assert.equal(poolTokensAfter, poolTokensBefore + BigInt(amount));
      assert.equal(
        storedMintAuthority.totalMinted.toString(),
        (heldTokens + amount).toString(),
      );

      const stored = await storedPackage();
      assert.equal(
        stored.totalRewardsPaidOut.toString(),
        (heldTokens + amount).toString(),
      );
      assert.equal(
        stored.totalRewardsUnlocked.toString(),
        UNLOCKED_AMOUNT.toString(),
      );
      assert.equal(
        stored.seqNum.toNumber(),
        storedBefore.seqNum.toNumber() + 1,
      );
      assert.isNull(stored.withdrawalPolicy);

      assert.equal(
        sold.performancePackage.toBase58(),
        performancePackage.toBase58(),
      );
      assert.equal(sold.recipient.toBase58(), recipient.publicKey.toBase58());
      assert.equal(sold.amount.toString(), amount.toString());
      assert.equal(sold.quoteReceived.toString(), estimate.toString());
      assert.equal(sold.minQuoteOut.toString(), "0");
      assert.isNull(sold.capped);
    });

    it("creates the recipient's token and quote ATAs, which the payer pays for", async function () {
      const rentPayer = Keypair.generate();
      this.context.setAccount(rentPayer.publicKey, {
        executable: false,
        owner: SystemProgram.programId,
        lamports: 1_000_000_000,
        data: Buffer.alloc(0),
      });
      const recipientTokenAccount = getAssociatedTokenAddressSync(
        mint,
        recipient.publicKey,
      );
      const recipientQuoteAccount = getAssociatedTokenAddressSync(
        quoteMint,
        recipient.publicKey,
      );
      const tokenAccountBefore = await this.banksClient.getAccount(
        recipientTokenAccount,
      );
      const quoteAccountBefore = await this.banksClient.getAccount(
        recipientQuoteAccount,
      );
      assert.isNull(tokenAccountBefore);
      assert.isNull(quoteAccountBefore);
      const rentPayerBefore = await this.banksClient.getBalance(
        rentPayer.publicKey,
      );
      const estimate = await estimateProceeds(this, TOKEN_CAP);

      await sellIx(TOKEN_CAP, { payer: rentPayer.publicKey })
        .signers([recipient, rentPayer])
        .rpc();

      const recipientTokens = await this.getTokenBalance(
        mint,
        recipient.publicKey,
      );
      const recipientQuote = await this.getTokenBalance(
        quoteMint,
        recipient.publicKey,
      );
      const tokenAccountAfter = await this.banksClient.getAccount(
        recipientTokenAccount,
      );
      assert.isNotNull(tokenAccountAfter);
      assert.equal(recipientTokens, 0n);
      assert.equal(recipientQuote, estimate);

      const rent = await this.banksClient.getRent();
      const rentPayerAfter = await this.banksClient.getBalance(
        rentPayer.publicKey,
      );
      assert.equal(
        rentPayerBefore - rentPayerAfter,
        2n * rent.minimumBalance(BigInt(ACCOUNT_SIZE)),
      );
    });

    it("rejects a minimum quote out above the proceeds, then sells at exactly the proceeds", async function () {
      const estimate = await estimateProceeds(this, TOKEN_CAP);
      const before = await snapshot(this);

      await expectSellError(
        TOKEN_CAP,
        "RequireGteViolated",
        "sold for less than the minimum quote out",
        { minQuoteOut: new BN((estimate + 1n).toString()) },
      );

      const afterRejection = await snapshot(this);
      const tokensAfterRejection = await this.getTokenBalance(
        mint,
        recipient.publicKey,
      );
      assert.deepEqual(afterRejection, before);
      assert.equal(tokensAfterRejection, 0n);

      await sell(TOKEN_CAP, { minQuoteOut: new BN(estimate.toString()) });

      const recipientQuote = await this.getTokenBalance(
        quoteMint,
        recipient.publicKey,
      );
      assert.equal(recipientQuote, estimate);
    });

    it("sells the whole withdrawable balance, then rejects one atom more", async function () {
      await sell(UNLOCKED_AMOUNT);

      const stored = await storedPackage();
      assert.equal(
        stored.totalRewardsPaidOut.toString(),
        UNLOCKED_AMOUNT.toString(),
      );

      await expectSellError(
        1,
        "InsufficientWithdrawableBalance",
        "sold more than the unlocked amount",
      );
    });

    it("rejects a zero amount", async function () {
      await expectSellError(0, "RequireGtViolated", "sold zero tokens");
    });

    it("rejects a signer other than the recipient", async function () {
      const other = Keypair.generate();

      const callbacks = expectError(
        "Unauthorized",
        "a non-recipient sold tokens",
      );

      await sellIx(TOKEN_CAP, { recipient: other.publicKey })
        .signers([other])
        .rpc()
        .then(callbacks[0], callbacks[1]);
    });

    it("is allowed while the package is unlocking", async function () {
      await ppClient
        .startUnlockIx({
          performancePackage,
          signer: recipient.publicKey,
          dao,
        })
        .signers([recipient])
        .rpc();
      const estimate = await estimateProceeds(this, TOKEN_CAP);

      await sell(TOKEN_CAP);

      const stored = await storedPackage();
      const recipientQuote = await this.getTokenBalance(
        quoteMint,
        recipient.publicKey,
      );
      assert.isDefined(stored.status.unlocking);
      assert.equal(recipientQuote, estimate);
    });

    it("rejects a package that has not been resized", async function () {
      await writeOldLayoutPackage(this, performancePackage);

      await expectSellError(
        TOKEN_CAP,
        "AccountNotMigrated",
        "sold from a package in the old layout",
      );
    });
  });

  describe("under a withdrawal policy", function () {
    it("sells exactly the token cap and charges the quote cap its value before the sale, which is more than the pool pays", async function () {
      await setupSellablePackage(this);
      const estimate = await estimateProceeds(this, TOKEN_CAP);
      const quoteUsage = await sellQuoteUsage(this, TOKEN_CAP);
      assert.isAbove(Number(estimate), 19_000 * 10 ** 6);
      assert.isBelow(Number(estimate), 20_000 * 10 ** 6);
      assert.equal(quoteUsage.toString(), TOKEN_CAP_QUOTE_VALUE);

      const sold = await sellAndReadEvent(this, TOKEN_CAP);

      const recipientQuote = await this.getTokenBalance(
        quoteMint,
        recipient.publicKey,
      );
      const stored = await storedPackage();
      const usageAfterSale = await usage();
      assert.equal(recipientQuote, estimate);
      assert.equal(stored.totalRewardsPaidOut.toString(), TOKEN_CAP.toString());
      assert.deepEqual(usageAfterSale, {
        windowIndex: "0",
        tokensUsed: TOKEN_CAP.toString(),
        quoteUsed: TOKEN_CAP_QUOTE_VALUE,
      });

      assert.equal(sold.quoteReceived.toString(), estimate.toString());
      assert.equal(sold.capped.windowIndex.toString(), "0");
      assert.equal(sold.capped.tokensUsed.toString(), TOKEN_CAP.toString());
      assert.equal(sold.capped.quoteUsed.toString(), TOKEN_CAP_QUOTE_VALUE);

      await expectSellError(
        1,
        "TokenWindowLimitExceeded",
        "sold past a full token cap",
      );

      const usageAfterRejection = await usage();
      assert.deepEqual(usageAfterRejection, usageAfterSale);
    });

    it("rejects an amount above the token cap before anything is minted", async function () {
      await setupSellablePackage(this);
      const before = await snapshot(this);

      await expectSellError(
        TOKEN_CAP + 1,
        "TokenWindowLimitExceeded",
        "sold more than the window's token cap",
      );

      const after = await snapshot(this);
      assert.deepEqual(after, before);
    });

    it("frees the cap and resets the counters in the next window", async function () {
      await setupSellablePackage(this);
      await sell(TOKEN_CAP);

      await this.advanceBySeconds(THIRTY_DAYS);
      const quoteUsage = await sellQuoteUsage(this, TOKEN_CAP);
      await sell(TOKEN_CAP);

      const stored = await storedPackage();
      const usageAfter = await usage();
      assert.equal(
        stored.totalRewardsPaidOut.toString(),
        (2 * TOKEN_CAP).toString(),
      );
      assert.deepEqual(usageAfter, {
        windowIndex: "1",
        tokensUsed: TOKEN_CAP.toString(),
        quoteUsed: quoteUsage.toString(),
      });
    });

    it("counts a token withdrawal and a sale against one window", async function () {
      await setupSellablePackage(this);
      const tokenAmount = 100_000 * 10 ** 6;
      const sellAmount = TOKEN_CAP - tokenAmount;

      await withdrawTokens(tokenAmount);
      const usageAfterWithdrawal = await usage();
      const quoteUsage = await sellQuoteUsage(this, sellAmount);

      await sell(sellAmount);

      const usageAfterSale = await usage();
      assert.equal(usageAfterWithdrawal.quoteUsed, "8000000000");
      assert.deepEqual(usageAfterSale, {
        windowIndex: "0",
        tokensUsed: TOKEN_CAP.toString(),
        quoteUsed: (8_000_000_000n + quoteUsage).toString(),
      });

      await expectSellError(
        1,
        "TokenWindowLimitExceeded",
        "sold past the token cap shared with a token withdrawal",
      );
      const callbacks = expectError(
        "TokenWindowLimitExceeded",
        "withdrew past the token cap shared with a sale",
      );
      await withdrawTokens(1).then(callbacks[0], callbacks[1]);
    });

    it("rejects the sell route under mode Tokens", async function () {
      await setupSellablePackage(this, {
        limits: { withdrawalMode: { tokens: {} } },
      });
      const before = await snapshot(this);

      await expectSellError(
        TOKEN_CAP,
        "WithdrawViaSellDisabled",
        "sold under mode Tokens",
      );

      const after = await snapshot(this);
      assert.deepEqual(after, before);
    });

    it("allows only the sell route under mode Sell", async function () {
      await setupSellablePackage(this, {
        limits: { withdrawalMode: { sell: {} } },
      });

      const callbacks = expectError(
        "WithdrawTokensDisabled",
        "withdrew tokens under mode Sell",
      );
      await withdrawTokens(TOKEN_CAP).then(callbacks[0], callbacks[1]);

      const estimate = await estimateProceeds(this, TOKEN_CAP);
      await sell(TOKEN_CAP);

      const recipientQuote = await this.getTokenBalance(
        quoteMint,
        recipient.publicKey,
      );
      const usageAfter = await usage();
      assert.equal(recipientQuote, estimate);
      assert.equal(usageAfter.tokensUsed, TOKEN_CAP.toString());
    });

    it("ignores an expired policy, its mode included", async function () {
      const clock = await this.banksClient.getClock();
      const now = Number(clock.unixTimestamp);
      await setupSellablePackage(this, {
        limits: {
          endTimestamp: new BN(now + 1),
          withdrawalMode: { tokens: {} },
        },
      });
      const estimate = await estimateProceeds(this, UNLOCKED_AMOUNT);

      const sold = await sellAndReadEvent(this, UNLOCKED_AMOUNT);

      const recipientQuote = await this.getTokenBalance(
        quoteMint,
        recipient.publicKey,
      );
      const usageAfter = await usage();
      assert.equal(recipientQuote, estimate);
      assert.isNull(sold.capped);
      assert.deepEqual(usageAfter, NO_USAGE);
    });

    it("charges the value before the sale when the pool is dumped earlier in the same transaction", async function () {
      await setupSellablePackage(this);
      const dump = await dumpIx(this).instruction();

      await sellIx(TOKEN_CAP)
        .preInstructions([dump])
        .signers([recipient])
        .rpc();

      // The dump more than halves the pool's price, so the pool pays less than half of the 20,000 USDC the tokens were worth.
      const recipientQuote = await this.getTokenBalance(
        quoteMint,
        recipient.publicKey,
      );
      const usageAfter = await usage();
      assert.isAbove(Number(recipientQuote), 0);
      assert.isBelow(Number(recipientQuote), 10_000 * 10 ** 6);
      assert.deepEqual(usageAfter, {
        windowIndex: "0",
        tokensUsed: TOKEN_CAP.toString(),
        quoteUsed: TOKEN_CAP_QUOTE_VALUE,
      });
    });

    it("rejects a sale worth more than the quote cap before the sale, even when a dump makes the pool pay less than the cap", async function () {
      await setupSellablePackage(this, {
        limits: { maxQuotePerWindow: new BN(15_000 * 10 ** 6) },
      });
      const before = await snapshot(this);
      const dump = await dumpIx(this).instruction();

      const callbacks = expectError(
        "QuoteWindowLimitExceeded",
        "sold at a price depressed in the same transaction",
      );
      await sellIx(TOKEN_CAP)
        .preInstructions([dump])
        .signers([recipient])
        .rpc()
        .then(callbacks[0], callbacks[1]);

      const afterRejection = await snapshot(this);
      assert.deepEqual(afterRejection, before);

      // Dumped in its own transaction, the pool pays less than the cap, but the oracle's observation still values the tokens above it.
      await dumpIx(this).rpc();
      const estimate = await estimateProceeds(this, TOKEN_CAP);
      assert.isBelow(Number(estimate), 15_000 * 10 ** 6);

      await expectSellError(
        TOKEN_CAP,
        "QuoteWindowLimitExceeded",
        "sold at a depressed price",
      );

      const usageAfter = await usage();
      assert.deepEqual(usageAfter, NO_USAGE);
    });

    it("sells while the Dao has a live proposal", async function () {
      await setupSellablePackage(this);
      await launchProposal(this);
      const storedDao = await this.futarchy.getDao(dao);
      assert.isDefined(storedDao.amm.state.futarchy);

      // With a proposal live the sale also earns the arbitrage profit against the conditional pools, so the spot estimate is a floor.
      const estimate = await estimateProceeds(this, TOKEN_CAP);
      const quoteUsage = await sellQuoteUsage(this, TOKEN_CAP);

      const sold = await sellAndReadEvent(this, TOKEN_CAP);

      const recipientQuote = await this.getTokenBalance(
        quoteMint,
        recipient.publicKey,
      );
      const recipientTokens = await this.getTokenBalance(
        mint,
        recipient.publicKey,
      );
      const usageAfter = await usage();
      const expectedQuoteUsed =
        recipientQuote > quoteUsage ? recipientQuote : quoteUsage;
      assert.isAtLeast(Number(recipientQuote), Number(estimate));
      assert.equal(recipientTokens, 0n);
      assert.equal(sold.quoteReceived.toString(), recipientQuote.toString());
      assert.deepEqual(usageAfter, {
        windowIndex: "0",
        tokensUsed: TOKEN_CAP.toString(),
        quoteUsed: expectedQuoteUsed.toString(),
      });
    });
  });

  // A live proposal whose pass and fail pools both price the token at about
  // twice the spot pool's $0.08. The sale's arbitrage against them roughly
  // doubles what the spot pool alone pays, to about 38,000 USDC for the token cap.
  describe("when the pool pays more than the tokens were worth before the sale", function () {
    // This is also the sale that uses the most compute: the arbitrage runs every one of its steps, and logs on each because the fail pool is the richer one.
    it("charges the quote cap what the pool paid", async function () {
      await setupSellablePackage(this, {
        limits: { maxQuotePerWindow: new BN(50_000 * 10 ** 6) },
      });
      await launchProposal(this);
      await setDaoConditionalQuoteReserves(this, dao, {
        pass: 800_000n * 10n ** 6n,
        fail: 880_000n * 10n ** 6n,
      });
      const quoteUsage = await sellQuoteUsage(this, TOKEN_CAP);
      assert.equal(quoteUsage.toString(), TOKEN_CAP_QUOTE_VALUE);

      const sold = await sellAndReadEvent(this, TOKEN_CAP);

      const recipientQuote = await this.getTokenBalance(
        quoteMint,
        recipient.publicKey,
      );
      const usageAfter = await usage();
      assert.isAbove(Number(recipientQuote), 30_000 * 10 ** 6);
      assert.equal(sold.quoteReceived.toString(), recipientQuote.toString());
      assert.deepEqual(usageAfter, {
        windowIndex: "0",
        tokensUsed: TOKEN_CAP.toString(),
        quoteUsed: recipientQuote.toString(),
      });
    });

    it("rejects the sale when the pool pays more than the quote cap", async function () {
      await setupSellablePackage(this);
      await launchProposal(this);
      // With the pass pool the richer one the arbitrage does not log, so the transaction log keeps the line the error's name is read from.
      await setDaoConditionalQuoteReserves(this, dao, {
        pass: 880_000n * 10n ** 6n,
        fail: 800_000n * 10n ** 6n,
      });
      const quoteUsage = await sellQuoteUsage(this, TOKEN_CAP);
      assert.equal(quoteUsage.toString(), TOKEN_CAP_QUOTE_VALUE);
      const before = await snapshot(this);

      await expectSellError(
        TOKEN_CAP,
        "QuoteWindowLimitExceeded",
        "sold for more than the window's quote cap",
      );

      const after = await snapshot(this);
      assert.deepEqual(after, before);
    });
  });

  describe("on the wrong Dao", function () {
    it("rejects a Dao other than the one the oracle reader names", async function () {
      await setupSellablePackage(this);
      const otherDao = await this.setupBasicDao({ baseMint: mint, quoteMint });

      await expectSellError(
        TOKEN_CAP,
        "OracleInvalidAccount",
        "sold through another Dao of the same token",
        { dao: otherDao },
      );
    });

    it("rejects a Dao whose base mint is another token", async function () {
      const otherMint = await this.createMint(this.payer.publicKey, 6);
      ({
        performancePackage,
        mint,
        quoteMint,
        mintGovernor,
        mintAuthority,
        dao,
      } = await setupPackageOnDao(this, {
        recipient: recipient.publicKey,
        rewardFunction: REWARD_FUNCTION,
        daoBaseMint: otherMint,
      }));

      const callbacks = expectError(
        "OracleMintMismatch",
        "sold through another token's Dao",
      );

      // The Dao's base vault holds the other token, so it is passed in place of the vault the builder derives from the package's mint.
      await sellIx(1)
        .accountsPartial({
          ammBaseVault: getAssociatedTokenAddressSync(otherMint, dao, true),
        })
        .signers([recipient])
        .rpc()
        .then(callbacks[0], callbacks[1]);
    });

    it("rejects a Time-oracle package, whose oracle reader names no Dao", async function () {
      ({ performancePackage, mint, mintGovernor, mintAuthority } =
        await setupPerformancePackageV2(
          this.banksClient,
          mintGovernorClient,
          ppClient,
          this.payer,
          {
            recipient: recipient.publicKey,
            rewardFunction: REWARD_FUNCTION,
          },
        ));
      quoteMint = await this.createMint(this.payer.publicKey, 6);
      dao = await this.setupBasicDao({ baseMint: mint, quoteMint });

      await expectSellError(
        1,
        "OracleInvalidAccount",
        "sold from a Time-oracle package",
      );
    });
  });
}
