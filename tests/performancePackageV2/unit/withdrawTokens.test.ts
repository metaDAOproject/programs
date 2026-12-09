import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { ACCOUNT_SIZE, getAssociatedTokenAddressSync } from "@solana/spl-token";
import BN from "bn.js";
import { assert } from "chai";
import {
  MintGovernorClient,
  PerformancePackageV2Client,
} from "@metadaoproject/programs";
import type {
  Dao,
  PerformancePackageV2LimitsParams,
  PerformancePackageV2OracleReader,
} from "@metadaoproject/programs";
import {
  getActiveWithdrawalPolicy,
  getMaxTokenWithdrawal,
  getTokenQuoteUsage,
} from "@metadaoproject/programs/performance_package_v2/v0.7/withdrawalLimits";
import {
  createThresholdReward,
  patchPackage,
  runTwapUnlockCycle,
  setDaoOracle,
  setupPackageOnDao,
  setupPerformancePackageV2,
} from "../utils.js";
import { decodeCpiEvents, expectError } from "../../utils.js";

const UNLOCKED_AMOUNT = 100_000_000;
const TOTAL_AMOUNT = 300_000_000;
const ONE_DAY = 24 * 60 * 60;

// Capped setup: 1,000,000 tokens unlocked, at most 250,000 tokens or 25,000 USDC
// per 30-day window, priced at $0.08 per token. The pool's reserve price sits
// just below the observation, so the observation is used.
const CAPPED_UNLOCKED_AMOUNT = 1_000_000 * 10 ** 6;
const TOKEN_CAP = 250_000 * 10 ** 6;
const QUOTE_CAP = 25_000 * 10 ** 6;
const OBSERVATION = 80_000_000_000n;
const TOKEN_CAP_QUOTE_VALUE = "20000000000";
const ONE_MILLION_TOKENS = 1_000_000n * 10n ** 6n;
const RESERVES_BELOW_OBSERVATION = {
  base: ONE_MILLION_TOKENS,
  quote: 79_000n * 10n ** 6n,
};
// The first tranche unlocks at a TWAP of $0.05; the second waits for $1.
const FIRST_TRANCHE_TWAP = new BN(50_000_000_000);
const LOCKED_TRANCHE_TWAP = new BN(1_000_000_000_000);
const MIN_DURATION = 10;
const THIRTY_DAYS = 30 * ONE_DAY;
const ONE_YEAR = 365 * ONE_DAY;

export default function suite() {
  let mintGovernorClient: MintGovernorClient;
  let ppClient: PerformancePackageV2Client;
  let recipient: Keypair;
  let rentPayer: Keypair;
  let performancePackage: PublicKey;
  let mint: PublicKey;
  let mintGovernor: PublicKey;
  let mintAuthority: PublicKey;

  before(async function () {
    mintGovernorClient = this.mintGovernor;
    ppClient = this.performancePackageV2;
  });

  beforeEach(async function () {
    recipient = Keypair.generate();
    rentPayer = Keypair.generate();
    this.context.setAccount(rentPayer.publicKey, {
      executable: false,
      owner: SystemProgram.programId,
      lamports: 1_000_000_000,
      data: Buffer.alloc(0),
    });
  });

  function withdrawTokensIx(
    amount: number,
    overrides: {
      recipient?: PublicKey;
      payer?: PublicKey;
      maxQuoteValue?: BN;
      dao?: PublicKey | null;
    } = {},
  ) {
    return ppClient.withdrawTokensIx({
      performancePackage,
      mint,
      mintGovernor,
      mintAuthority,
      recipient: overrides.recipient ?? recipient.publicKey,
      payer: overrides.payer,
      amount: new BN(amount),
      maxQuoteValue: overrides.maxQuoteValue,
      dao: overrides.dao,
    });
  }

  function storedPackage() {
    return ppClient.fetchPerformancePackage(performancePackage);
  }

  // The SDK's maximum token withdrawal at the current clock. The Dao is the one
  // the oracle reader names, fetched only while limits are active, which is
  // when the program reads it.
  async function maxWithdrawal(ctx: Mocha.Context) {
    const stored = await storedPackage();
    const clock = await ctx.banksClient.getClock();
    const now = Number(clock.unixTimestamp);

    const daoAddress = stored.oracleReader.futarchyTwap?.amm;
    let storedDao: Dao | undefined;
    if (getActiveWithdrawalPolicy(stored, now) && daoAddress) {
      storedDao = await ctx.futarchy.getDao(daoAddress);
    }

    const maximum = getMaxTokenWithdrawal({
      performancePackage: stored,
      now,
      dao: storedDao,
    });
    return maximum.toString();
  }

  // Every package here uses the Time oracle, and no withdrawal passes a Dao.
  describe("without limits", function () {
    // 100 tokens are unlocked and withdrawable; 200 more stay locked for a day.
    beforeEach(async function () {
      const clock = await this.banksClient.getClock();
      const now = Number(clock.unixTimestamp);
      ({ performancePackage, mint, mintGovernor, mintAuthority } =
        await setupPerformancePackageV2(
          this.banksClient,
          mintGovernorClient,
          ppClient,
          this.payer,
          {
            recipient: recipient.publicKey,
            rewardFunction: createThresholdReward([
              {
                threshold: new BN(now),
                cumulativeAmount: new BN(UNLOCKED_AMOUNT),
              },
              {
                threshold: new BN(now + ONE_DAY),
                cumulativeAmount: new BN(TOTAL_AMOUNT),
              },
            ]),
          },
        ));

      await ppClient
        .startUnlockIx({ performancePackage, signer: recipient.publicKey })
        .signers([recipient])
        .rpc();
      await ppClient.completeUnlockIx({ performancePackage }).rpc();
    });

    it("mints part of the balance into the recipient's ATA, which the payer creates", async function () {
      const recipientTokenAccount = getAssociatedTokenAddressSync(
        mint,
        recipient.publicKey,
      );
      const ataBeforeWithdrawal = await this.banksClient.getAccount(
        recipientTokenAccount,
      );
      assert.isNull(ataBeforeWithdrawal);

      const storedBefore = await storedPackage();
      const rentPayerBefore = await this.banksClient.getBalance(
        rentPayer.publicKey,
      );

      await withdrawTokensIx(40_000_000, { payer: rentPayer.publicKey })
        .signers([recipient, rentPayer])
        .rpc();

      const recipientBalance = await this.getTokenBalance(
        mint,
        recipient.publicKey,
      );
      const mintAccount = await this.getMint(mint);
      const storedMintAuthority =
        await mintGovernorClient.fetchMintAuthority(mintAuthority);
      assert.equal(recipientBalance, 40_000_000n);
      assert.equal(mintAccount.supply, 40_000_000n);
      assert.equal(storedMintAuthority.totalMinted.toString(), "40000000");

      const stored = await storedPackage();
      assert.equal(stored.totalRewardsPaidOut.toString(), "40000000");
      assert.equal(
        stored.totalRewardsUnlocked.toString(),
        UNLOCKED_AMOUNT.toString(),
      );
      assert.equal(
        stored.seqNum.toNumber(),
        storedBefore.seqNum.toNumber() + 1,
      );

      const rent = await this.banksClient.getRent();
      const rentPayerAfter = await this.banksClient.getBalance(
        rentPayer.publicKey,
      );
      assert.equal(
        rentPayerBefore - rentPayerAfter,
        rent.minimumBalance(BigInt(ACCOUNT_SIZE)),
      );
    });

    it("mints the whole withdrawable balance, then rejects one atom more", async function () {
      const maximumBefore = await maxWithdrawal(this);
      assert.equal(maximumBefore, UNLOCKED_AMOUNT.toString());

      await withdrawTokensIx(UNLOCKED_AMOUNT).signers([recipient]).rpc();

      const balanceAfterWithdrawal = await this.getTokenBalance(
        mint,
        recipient.publicKey,
      );
      const stored = await storedPackage();
      assert.equal(balanceAfterWithdrawal, BigInt(UNLOCKED_AMOUNT));
      assert.equal(
        stored.totalRewardsPaidOut.toString(),
        UNLOCKED_AMOUNT.toString(),
      );

      const callbacks = expectError(
        "InsufficientWithdrawableBalance",
        "withdrew more than the unlocked amount",
      );

      await withdrawTokensIx(1)
        .signers([recipient])
        .rpc()
        .then(callbacks[0], callbacks[1]);

      const balanceAfterRejection = await this.getTokenBalance(
        mint,
        recipient.publicKey,
      );
      const maximumAfter = await maxWithdrawal(this);
      assert.equal(balanceAfterRejection, BigInt(UNLOCKED_AMOUNT));
      assert.equal(maximumAfter, "0");
    });

    it("rejects a zero amount", async function () {
      const callbacks = expectError(
        "RequireGtViolated",
        "withdrew zero tokens",
      );

      await withdrawTokensIx(0)
        .signers([recipient])
        .rpc()
        .then(callbacks[0], callbacks[1]);
    });

    it("rejects a signer other than the recipient", async function () {
      const other = Keypair.generate();

      const callbacks = expectError(
        "Unauthorized",
        "a non-recipient withdrew tokens",
      );

      await withdrawTokensIx(UNLOCKED_AMOUNT, { recipient: other.publicKey })
        .signers([other])
        .rpc()
        .then(callbacks[0], callbacks[1]);
    });

    it("is allowed while the package is unlocking", async function () {
      await ppClient
        .startUnlockIx({ performancePackage, signer: recipient.publicKey })
        .signers([recipient])
        .rpc();

      await withdrawTokensIx(UNLOCKED_AMOUNT).signers([recipient]).rpc();

      const stored = await storedPackage();
      const recipientBalance = await this.getTokenBalance(
        mint,
        recipient.publicKey,
      );
      assert.isDefined(stored.status.unlocking);
      assert.equal(recipientBalance, BigInt(UNLOCKED_AMOUNT));
    });

    it("ignores the recipient's maximum quote value without limits", async function () {
      await withdrawTokensIx(UNLOCKED_AMOUNT, { maxQuoteValue: new BN(0) })
        .signers([recipient])
        .rpc();

      const recipientBalance = await this.getTokenBalance(
        mint,
        recipient.publicKey,
      );
      assert.equal(recipientBalance, BigInt(UNLOCKED_AMOUNT));
    });

    it("fails once the mint authority is removed and works again when it is restored", async function () {
      await mintGovernorClient
        .removeMintAuthorityIx({
          mintGovernor,
          mintAuthority,
          admin: this.payer.publicKey,
          rentDestination: this.payer.publicKey,
        })
        .rpc();

      const callbacks = expectError(
        "AccountNotInitialized",
        "withdrew without a mint authority",
      );

      await withdrawTokensIx(UNLOCKED_AMOUNT)
        .signers([recipient])
        .rpc()
        .then(callbacks[0], callbacks[1]);

      const stored = await storedPackage();
      assert.equal(
        stored.totalRewardsUnlocked.toString(),
        UNLOCKED_AMOUNT.toString(),
      );
      assert.equal(stored.totalRewardsPaidOut.toString(), "0");
      const balanceAfterFailure = await this.getTokenBalance(
        mint,
        recipient.publicKey,
      );
      assert.equal(balanceAfterFailure, 0n);

      await mintGovernorClient
        .addMintAuthorityIx({
          mintGovernor,
          admin: this.payer.publicKey,
          authorizedMinter: performancePackage,
          maxTotal: null,
        })
        .rpc();

      await withdrawTokensIx(UNLOCKED_AMOUNT).signers([recipient]).rpc();

      const balanceAfterWithdrawal = await this.getTokenBalance(
        mint,
        recipient.publicKey,
      );
      assert.equal(balanceAfterWithdrawal, BigInt(UNLOCKED_AMOUNT));
    });
  });

  describe("under a withdrawal policy", function () {
    let dao: PublicKey;
    let startTimestamp: number;

    // Creates a package with the limits above on a Dao that trades its mint,
    // unlocks the first tranche and patches the Dao's spot pool to `observation`
    // and `reserves`.
    async function setupCappedPackage(
      ctx: Mocha.Context,
      {
        limits = {},
        unlockedAmount = CAPPED_UNLOCKED_AMOUNT,
        observation = OBSERVATION,
        reserves = RESERVES_BELOW_OBSERVATION,
        daoBaseMint,
      }: {
        limits?: Partial<PerformancePackageV2LimitsParams>;
        unlockedAmount?: number;
        observation?: bigint;
        reserves?: { base: bigint; quote: bigint };
        daoBaseMint?: PublicKey;
      } = {},
    ) {
      const clock = await ctx.banksClient.getClock();
      const now = Number(clock.unixTimestamp);
      ({ performancePackage, mint, mintGovernor, mintAuthority, dao } =
        await setupPackageOnDao(ctx, {
          recipient: recipient.publicKey,
          minDuration: MIN_DURATION,
          rewardFunction: createThresholdReward([
            {
              threshold: FIRST_TRANCHE_TWAP,
              cumulativeAmount: new BN(unlockedAmount),
            },
            {
              threshold: LOCKED_TRANCHE_TWAP,
              cumulativeAmount: new BN(2 * unlockedAmount),
            },
          ]),
          withdrawalLimits: {
            endTimestamp: new BN(now + ONE_YEAR),
            windowSeconds: THIRTY_DAYS,
            maxTokensPerWindow: new BN(TOKEN_CAP),
            maxQuotePerWindow: new BN(QUOTE_CAP),
            withdrawalMode: { both: {} },
            ...limits,
          },
          daoBaseMint,
        }));
      const stored = await storedPackage();
      startTimestamp = stored.withdrawalPolicy.limits.startTimestamp.toNumber();

      await runTwapUnlockCycle(ctx, {
        performancePackage,
        dao,
        recipient,
        twap: OBSERVATION,
      });
      await setDaoOracle(ctx, dao, { lastObservation: observation, reserves });
    }

    // Passes the package's Dao unless `overrides` names another account or none.
    function withdraw(
      amount: number,
      overrides: { maxQuoteValue?: BN; dao?: PublicKey | null } = {},
    ) {
      return withdrawTokensIx(amount, { dao, ...overrides })
        .signers([recipient])
        .rpc();
    }

    // Sent through the banks client because it returns the inner instructions, which is where the withdrawn event travels.
    async function withdrawAndReadEvent(
      ctx: Mocha.Context,
      amount: number,
      overrides: { maxQuoteValue?: BN; dao?: PublicKey | null } = {},
    ) {
      const tx = await withdrawTokensIx(amount, {
        dao,
        ...overrides,
      }).transaction();
      const [blockhash] = await ctx.banksClient.getLatestBlockhash();
      tx.recentBlockhash = blockhash;
      tx.feePayer = ctx.payer.publicKey;
      tx.sign(ctx.payer, recipient);

      const meta = await ctx.banksClient.processTransaction(tx);
      const events = decodeCpiEvents(ppClient.program, meta);
      assert.equal(events.length, 1);
      assert.equal(events[0].name, "tokensWithdrawnEvent");
      return events[0].data;
    }

    async function expectWithdrawError(
      amount: number,
      error: string,
      message: string,
      overrides: { maxQuoteValue?: BN; dao?: PublicKey | null } = {},
    ) {
      const callbacks = expectError(error, message);
      await withdraw(amount, overrides).then(callbacks[0], callbacks[1]);
    }

    // Checks the SDK's maximum against the program: it must equal `expected`,
    // one atom more must be rejected with `errorAbove`, and exactly the maximum
    // must then go through. Returns the withdrawal's event.
    async function withdrawMaximum(
      ctx: Mocha.Context,
      expected: number,
      errorAbove: string,
      overrides: { maxQuoteValue?: BN; dao?: PublicKey | null } = {},
    ) {
      const maximum = await maxWithdrawal(ctx);
      assert.equal(maximum, expected.toString());

      await expectWithdrawError(
        expected + 1,
        errorAbove,
        "withdrew one atom more than the SDK's maximum",
        overrides,
      );

      return withdrawAndReadEvent(ctx, expected, overrides);
    }

    // The SDK's maximum must be zero, and the program must reject a single atom with `error`.
    async function expectNothingWithdrawable(
      ctx: Mocha.Context,
      error: string,
      message: string,
    ) {
      const maximum = await maxWithdrawal(ctx);
      assert.equal(maximum, "0");

      await expectWithdrawError(1, error, message);
    }

    // The SDK must refuse to compute a maximum, with an error that mentions `reason`.
    async function expectNoMaximum(ctx: Mocha.Context, reason: string) {
      await maxWithdrawal(ctx).then(
        () => assert.fail("the SDK computed a maximum withdrawal"),
        (error: Error) => assert.include(error.message, reason),
      );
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

    async function advanceTo(ctx: Mocha.Context, timestamp: number) {
      const clock = await ctx.banksClient.getClock();
      await ctx.advanceBySeconds(timestamp - Number(clock.unixTimestamp));
    }

    it("ignores an expired policy, its mode included, and needs no Dao", async function () {
      const clock = await this.banksClient.getClock();
      const now = Number(clock.unixTimestamp);
      await setupCappedPackage(this, {
        limits: {
          endTimestamp: new BN(now + 1),
          withdrawalMode: { sell: {} },
        },
      });

      const withdrawn = await withdrawMaximum(
        this,
        CAPPED_UNLOCKED_AMOUNT,
        "InsufficientWithdrawableBalance",
        { dao: null },
      );

      const recipientBalance = await this.getTokenBalance(
        mint,
        recipient.publicKey,
      );
      const usageAfter = await usage();
      assert.equal(recipientBalance, BigInt(CAPPED_UNLOCKED_AMOUNT));
      assert.isNull(withdrawn.capped);
      assert.deepEqual(usageAfter, {
        windowIndex: "0",
        tokensUsed: "0",
        quoteUsed: "0",
      });
    });

    it("mints exactly the token cap, valued at the observation, then rejects one atom more", async function () {
      await setupCappedPackage(this);
      const storedBefore = await storedPackage();

      const withdrawn = await withdrawMaximum(
        this,
        TOKEN_CAP,
        "TokenWindowLimitExceeded",
      );

      const recipientBalance = await this.getTokenBalance(
        mint,
        recipient.publicKey,
      );
      const mintAccount = await this.getMint(mint);
      const stored = await storedPackage();
      const usageAfterWithdrawal = await usage();
      assert.equal(recipientBalance, BigInt(TOKEN_CAP));
      assert.equal(mintAccount.supply, BigInt(TOKEN_CAP));
      assert.equal(stored.totalRewardsPaidOut.toString(), TOKEN_CAP.toString());
      assert.equal(
        stored.seqNum.toNumber(),
        storedBefore.seqNum.toNumber() + 1,
      );
      assert.deepEqual(usageAfterWithdrawal, {
        windowIndex: "0",
        tokensUsed: TOKEN_CAP.toString(),
        quoteUsed: TOKEN_CAP_QUOTE_VALUE,
      });

      assert.equal(withdrawn.amount.toString(), TOKEN_CAP.toString());
      assert.equal(withdrawn.capped.price.toString(), OBSERVATION.toString());
      assert.equal(
        withdrawn.capped.quoteValue.toString(),
        TOKEN_CAP_QUOTE_VALUE,
      );
      assert.equal(withdrawn.capped.usage.windowIndex.toString(), "0");
      assert.equal(
        withdrawn.capped.usage.tokensUsed.toString(),
        TOKEN_CAP.toString(),
      );
      assert.equal(
        withdrawn.capped.usage.quoteUsed.toString(),
        TOKEN_CAP_QUOTE_VALUE,
      );

      await expectNothingWithdrawable(
        this,
        "TokenWindowLimitExceeded",
        "withdrew past the window's token cap",
      );

      const usageAfterRejection = await usage();
      assert.deepEqual(usageAfterRejection, usageAfterWithdrawal);
    });

    it("frees the cap and resets the counters in the next window", async function () {
      await setupCappedPackage(this);
      await withdrawMaximum(this, TOKEN_CAP, "TokenWindowLimitExceeded");

      await this.advanceBySeconds(THIRTY_DAYS);
      await withdrawMaximum(this, TOKEN_CAP, "TokenWindowLimitExceeded");

      const recipientBalance = await this.getTokenBalance(
        mint,
        recipient.publicKey,
      );
      const usageAfter = await usage();
      assert.equal(recipientBalance, BigInt(2 * TOKEN_CAP));
      assert.deepEqual(usageAfter, {
        windowIndex: "1",
        tokensUsed: TOKEN_CAP.toString(),
        quoteUsed: TOKEN_CAP_QUOTE_VALUE,
      });
    });

    it("allows a full cap on each side of a window boundary", async function () {
      await setupCappedPackage(this);

      await advanceTo(this, startTimestamp + THIRTY_DAYS - 1);
      await withdrawMaximum(this, TOKEN_CAP, "TokenWindowLimitExceeded");
      const usageBeforeBoundary = await usage();
      assert.equal(usageBeforeBoundary.windowIndex, "0");
      await expectNothingWithdrawable(
        this,
        "TokenWindowLimitExceeded",
        "withdrew past the token cap in the window's last second",
      );

      await this.advanceBySeconds(1);
      await withdrawMaximum(this, TOKEN_CAP, "TokenWindowLimitExceeded");

      const recipientBalance = await this.getTokenBalance(
        mint,
        recipient.publicKey,
      );
      const usageAfterBoundary = await usage();
      assert.equal(recipientBalance, BigInt(2 * TOKEN_CAP));
      assert.deepEqual(usageAfterBoundary, {
        windowIndex: "1",
        tokensUsed: TOKEN_CAP.toString(),
        quoteUsed: TOKEN_CAP_QUOTE_VALUE,
      });
    });

    it("shares the window's counters across withdrawals", async function () {
      await setupCappedPackage(this);

      await withdraw(100_000 * 10 ** 6);
      await withdraw(100_000 * 10 ** 6);
      await withdrawMaximum(this, 50_000 * 10 ** 6, "TokenWindowLimitExceeded");

      const usageAfter = await usage();
      assert.deepEqual(usageAfter, {
        windowIndex: "0",
        tokensUsed: TOKEN_CAP.toString(),
        quoteUsed: TOKEN_CAP_QUOTE_VALUE,
      });

      await expectNothingWithdrawable(
        this,
        "TokenWindowLimitExceeded",
        "withdrew past the token cap shared by earlier withdrawals",
      );
    });

    it("binds on the quote cap when the reserve price is above the observation", async function () {
      // At the reserve price of $0.125, 200,000 tokens are worth the whole quote cap.
      await setupCappedPackage(this, {
        reserves: { base: ONE_MILLION_TOKENS, quote: 125_000n * 10n ** 6n },
      });

      const withdrawn = await withdrawMaximum(
        this,
        200_000 * 10 ** 6,
        "QuoteWindowLimitExceeded",
      );

      const usageAfter = await usage();
      assert.equal(withdrawn.capped.price.toString(), "125000000000");
      assert.deepEqual(usageAfter, {
        windowIndex: "0",
        tokensUsed: "200000000000",
        quoteUsed: QUOTE_CAP.toString(),
      });

      await expectNothingWithdrawable(
        this,
        "QuoteWindowLimitExceeded",
        "withdrew past the window's quote cap",
      );
    });

    it("fills the quote cap with the last atom whose rounded-up value fits", async function () {
      // At the reserve price of $0.13 the quote cap pays for 192,307.692307 tokens plus a fraction of an atom.
      await setupCappedPackage(this, {
        reserves: { base: ONE_MILLION_TOKENS, quote: 130_000n * 10n ** 6n },
      });

      await withdrawMaximum(this, 192_307_692_307, "QuoteWindowLimitExceeded");

      const usageAfter = await usage();
      assert.equal(usageAfter.quoteUsed, QUOTE_CAP.toString());
    });

    it("values at the observation when the pool has no base reserves", async function () {
      await setupCappedPackage(this, {
        reserves: { base: 0n, quote: 1_000_000n },
      });

      await withdrawMaximum(this, TOKEN_CAP, "TokenWindowLimitExceeded");

      const usageAfter = await usage();
      assert.equal(usageAfter.quoteUsed, TOKEN_CAP_QUOTE_VALUE);
    });

    it("rounds the quote value up", async function () {
      await setupCappedPackage(this);
      const storedDao = await this.futarchy.getDao(dao);
      const oneAtomQuoteUsage = getTokenQuoteUsage(storedDao, new BN(1));

      // One token atom is worth 0.08 quote atoms at the observation
      await withdraw(1);

      const usageAfterOneAtom = await usage();
      assert.equal(usageAfterOneAtom.quoteUsed, "1");
      assert.equal(oneAtomQuoteUsage.toString(), "1");

      // The rest of the token cap is valued and rounded up on its own
      await withdrawMaximum(this, TOKEN_CAP - 1, "TokenWindowLimitExceeded");

      const usageAfterMaximum = await usage();
      assert.equal(usageAfterMaximum.quoteUsed, "20000000001");
    });

    it("rejects a quote value that does not fit in a u64", async function () {
      await setupCappedPackage(this, { observation: 10n ** 26n });

      await expectNothingWithdrawable(
        this,
        "QuoteWindowLimitExceeded",
        "withdrew one atom valued above the whole quote cap",
      );
      await expectWithdrawError(
        TOKEN_CAP,
        "QuoteWindowLimitExceeded",
        "withdrew at an observation whose value overflows",
      );
    });

    it("rejects a zero observation even with a reserve price", async function () {
      await setupCappedPackage(this, { observation: 0n });

      await expectNoMaximum(this, "no price observation");
      await expectWithdrawError(
        1,
        "InvalidPriceObservation",
        "withdrew against a zero observation",
      );
    });

    it("is bound by a withdrawable balance below both caps", async function () {
      const unlockedAmount = 100_000 * 10 ** 6;
      await setupCappedPackage(this, { unlockedAmount });

      await withdrawMaximum(
        this,
        unlockedAmount,
        "InsufficientWithdrawableBalance",
      );

      const usageAfter = await usage();
      assert.deepEqual(usageAfter, {
        windowIndex: "0",
        tokensUsed: unlockedAmount.toString(),
        quoteUsed: "8000000000",
      });
    });

    it("rejects the token route under mode Sell", async function () {
      await setupCappedPackage(this, {
        limits: { withdrawalMode: { sell: {} } },
      });

      await expectNothingWithdrawable(
        this,
        "WithdrawTokensDisabled",
        "withdrew tokens under mode Sell",
      );
    });

    it("allows the token route under mode Tokens", async function () {
      await setupCappedPackage(this, {
        limits: { withdrawalMode: { tokens: {} } },
      });

      await withdrawMaximum(this, TOKEN_CAP, "TokenWindowLimitExceeded");

      const usageAfter = await usage();
      assert.equal(usageAfter.tokensUsed, TOKEN_CAP.toString());
    });

    it("rejects a withdrawal valued one atom above the recipient's maximum, then accepts it at exactly the maximum", async function () {
      await setupCappedPackage(this);
      const storedDao = await this.futarchy.getDao(dao);
      const exact = getTokenQuoteUsage(storedDao, new BN(TOKEN_CAP));
      assert.equal(exact.toString(), TOKEN_CAP_QUOTE_VALUE);

      await expectWithdrawError(
        TOKEN_CAP,
        "MaxQuoteValueExceeded",
        "withdrew at a value above the recipient's maximum",
        { maxQuoteValue: exact.subn(1) },
      );

      const usageAfterRejection = await usage();
      const balanceAfterRejection = await this.getTokenBalance(
        mint,
        recipient.publicKey,
      );
      assert.deepEqual(usageAfterRejection, {
        windowIndex: "0",
        tokensUsed: "0",
        quoteUsed: "0",
      });
      assert.equal(balanceAfterRejection, 0n);

      await withdrawMaximum(this, TOKEN_CAP, "TokenWindowLimitExceeded", {
        maxQuoteValue: exact,
      });

      const usageAfterWithdrawal = await usage();
      assert.equal(usageAfterWithdrawal.quoteUsed, TOKEN_CAP_QUOTE_VALUE);
    });

    it("requires the Dao while limits are active", async function () {
      await setupCappedPackage(this);

      await expectWithdrawError(
        1,
        "OracleMissingAccount",
        "withdrew under limits without a Dao",
        { dao: null },
      );
    });

    it("rejects a Dao other than the one the oracle reader names", async function () {
      await setupCappedPackage(this);
      const otherQuoteMint = await this.createMint(this.payer.publicKey, 6);
      const otherDao = await this.setupBasicDao({
        baseMint: mint,
        quoteMint: otherQuoteMint,
      });

      await expectWithdrawError(
        1,
        "OracleInvalidAccount",
        "withdrew against another Dao of the same token",
        { dao: otherDao },
      );
    });

    it("rejects the oracle reader's Dao when futarchy does not own it", async function () {
      await setupCappedPackage(this);
      const daoAccount = await this.banksClient.getAccount(dao);
      this.context.setAccount(dao, {
        ...daoAccount,
        owner: SystemProgram.programId,
      });

      await expectWithdrawError(
        1,
        "OracleParseError",
        "withdrew against Dao data that futarchy does not own",
      );
    });

    it("rejects the oracle reader's Dao when it does not decode as one", async function () {
      await setupCappedPackage(this);
      const daoAccount = await this.banksClient.getAccount(dao);
      const data = Buffer.from(daoAccount.data);
      data.fill(0, 0, 8);
      this.context.setAccount(dao, { ...daoAccount, data });

      await expectWithdrawError(
        1,
        "OracleParseError",
        "withdrew against a futarchy account that is not a Dao",
      );
    });

    it("rejects a Dao whose base mint is another token", async function () {
      const otherMint = await this.createMint(this.payer.publicKey, 6);
      await setupCappedPackage(this, { daoBaseMint: otherMint });

      await expectNoMaximum(this, "not the package's mint");
      await expectWithdrawError(
        1,
        "OracleMintMismatch",
        "withdrew against another token's Dao",
      );

      const usageAfter = await usage();
      const recipientBalance = await this.getTokenBalance(
        mint,
        recipient.publicKey,
      );
      assert.deepEqual(usageAfter, {
        windowIndex: "0",
        tokensUsed: "0",
        quoteUsed: "0",
      });
      assert.equal(recipientBalance, 0n);
    });

    it("rejects a package whose oracle reader names no Dao", async function () {
      await setupCappedPackage(this);
      await patchPackage(this, performancePackage, {
        oracleReader: { time: {} } as PerformancePackageV2OracleReader,
      });

      await expectNoMaximum(this, "a Dao is needed");
      await expectWithdrawError(
        1,
        "LimitsRequireFutarchyOracle",
        "withdrew under limits from a Time-oracle package",
      );
    });
  });
}
