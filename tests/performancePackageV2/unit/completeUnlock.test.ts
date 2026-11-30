import {
  Keypair,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import * as token from "@solana/spl-token";
import { AnchorError } from "@anchor-lang/core";
import BN from "bn.js";
import { assert } from "chai";
import {
  MINT_GOVERNOR_V0_7_PROGRAM_ID,
  MintGovernorClient,
  PerformancePackageV2Client,
  getEventAuthorityAddr,
} from "@metadaoproject/programs";
import {
  setupPerformancePackageV2,
  createCliffLinearReward,
  createThresholdReward,
  createFutarchyTwapOracle,
  setupDaoForTwapTests,
  setDaoOracle,
} from "../utils.js";
import { expectError } from "../../utils.js";

// A TWAP of one quote atom per base atom, at the oracle's 1e12 scale.
const ONE_DOLLAR_TWAP = 10n ** 12n;
const MIN_DURATION = 10;

export default function suite() {
  let mintGovernorClient: MintGovernorClient;
  let ppClient: PerformancePackageV2Client;

  before(async function () {
    mintGovernorClient = this.mintGovernor;
    ppClient = this.performancePackageV2;
  });

  // A FutarchyTwap package that unlocks 100 tokens at a $1 TWAP, 300 at $2 and 600 at $4.
  async function setupTwapPackage(
    ctx: Mocha.Context,
    dao: PublicKey,
    recipient: PublicKey,
  ) {
    return setupPerformancePackageV2(
      ctx.banksClient,
      mintGovernorClient,
      ppClient,
      ctx.payer,
      {
        recipient,
        oracleReader: createFutarchyTwapOracle({
          amm: dao,
          minDuration: MIN_DURATION,
        }),
        rewardFunction: createThresholdReward([
          {
            threshold: new BN(ONE_DOLLAR_TWAP.toString()),
            cumulativeAmount: new BN(100_000_000),
          },
          {
            threshold: new BN((2n * ONE_DOLLAR_TWAP).toString()),
            cumulativeAmount: new BN(300_000_000),
          },
          {
            threshold: new BN((4n * ONE_DOLLAR_TWAP).toString()),
            cumulativeAmount: new BN(600_000_000),
          },
        ]),
      },
    );
  }

  // A Time-oracle package whose 100 tokens are unlockable from the start.
  async function setupTimePackage(ctx: Mocha.Context, recipient: PublicKey) {
    const clock = await ctx.banksClient.getClock();
    const now = Number(clock.unixTimestamp);
    return setupPerformancePackageV2(
      ctx.banksClient,
      mintGovernorClient,
      ppClient,
      ctx.payer,
      {
        recipient,
        rewardFunction: createThresholdReward([
          { threshold: new BN(now), cumulativeAmount: new BN(100_000_000) },
        ]),
      },
    );
  }

  // Runs one unlock cycle with the Dao's aggregator written so that the TWAP
  // between the start and the completion is exactly `twap`.
  async function runTwapUnlockCycle(
    ctx: Mocha.Context,
    {
      performancePackage,
      dao,
      recipient,
      twap,
    }: {
      performancePackage: PublicKey;
      dao: PublicKey;
      recipient: Keypair;
      twap: bigint;
    },
  ) {
    const startAggregator = 10n ** 12n;

    await setDaoOracle(ctx, dao, { aggregator: startAggregator });
    await ppClient
      .startUnlockIx({ performancePackage, signer: recipient.publicKey, dao })
      .signers([recipient])
      .rpc();

    await ctx.advanceBySeconds(MIN_DURATION);
    await setDaoOracle(ctx, dao, {
      aggregator: startAggregator + twap * BigInt(MIN_DURATION),
    });
    await ppClient.completeUnlockIx({ performancePackage, dao }).rpc();
  }

  async function assertNothingMinted(
    ctx: Mocha.Context,
    {
      mint,
      mintAuthority,
      recipient,
    }: { mint: PublicKey; mintAuthority: PublicKey; recipient: PublicKey },
  ) {
    const recipientBalance = await ctx.getTokenBalance(mint, recipient);
    const mintAccount = await ctx.getMint(mint);
    const storedMintAuthority =
      await mintGovernorClient.fetchMintAuthority(mintAuthority);
    assert.equal(recipientBalance, 0n);
    assert.equal(mintAccount.supply, 0n);
    assert.equal(storedMintAuthority.totalMinted.toString(), "0");
  }

  it("records the unlocked amount when the TWAP reaches a threshold and mints nothing", async function () {
    const dao = await setupDaoForTwapTests(this);
    const recipient = Keypair.generate();
    const { performancePackage, mint, mintAuthority } = await setupTwapPackage(
      this,
      dao,
      recipient.publicKey,
    );

    await runTwapUnlockCycle(this, {
      performancePackage,
      dao,
      recipient,
      twap: 2n * ONE_DOLLAR_TWAP,
    });

    const stored = await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(stored.totalRewardsUnlocked.toString(), "300000000");
    assert.equal(stored.totalRewardsPaidOut.toString(), "0");
    assert.isDefined(stored.status.locked);
    assert.equal(stored.seqNum.toString(), "2");

    const { futarchyTwap } = stored.oracleReader;
    assert.equal(futarchyTwap.startValue.toString(), "0");
    assert.equal(futarchyTwap.startTime.toString(), "0");
    assert.equal(futarchyTwap.endValue.toString(), "0");
    assert.equal(futarchyTwap.endTime.toString(), "0");

    await assertNothingMinted(this, {
      mint,
      mintAuthority,
      recipient: recipient.publicKey,
    });
  });

  it("records only the increase for a higher TWAP and nothing for a lower one", async function () {
    const dao = await setupDaoForTwapTests(this);
    const recipient = Keypair.generate();
    const { performancePackage, mint, mintGovernor, mintAuthority } =
      await setupTwapPackage(this, dao, recipient.publicKey);

    await runTwapUnlockCycle(this, {
      performancePackage,
      dao,
      recipient,
      twap: ONE_DOLLAR_TWAP,
    });

    let stored = await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(stored.totalRewardsUnlocked.toString(), "100000000");

    // With 40 tokens paid out and 60 still waiting, the next unlock must add only the 200 new tokens.
    await ppClient
      .withdrawTokensIx({
        performancePackage,
        mint,
        mintGovernor,
        mintAuthority,
        recipient: recipient.publicKey,
        amount: new BN(40_000_000),
      })
      .signers([recipient])
      .rpc();

    await runTwapUnlockCycle(this, {
      performancePackage,
      dao,
      recipient,
      twap: 2n * ONE_DOLLAR_TWAP,
    });

    stored = await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(stored.totalRewardsUnlocked.toString(), "300000000");
    assert.equal(stored.totalRewardsPaidOut.toString(), "40000000");

    await runTwapUnlockCycle(this, {
      performancePackage,
      dao,
      recipient,
      twap: ONE_DOLLAR_TWAP / 2n,
    });

    stored = await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(stored.totalRewardsUnlocked.toString(), "300000000");
    assert.equal(stored.totalRewardsPaidOut.toString(), "40000000");
    assert.isDefined(stored.status.locked);
    assert.equal(stored.seqNum.toString(), "7");
    const recipientBalance = await this.getTokenBalance(
      mint,
      recipient.publicKey,
    );
    assert.equal(recipientBalance, 40_000_000n);
  });

  it("unlocks by elapsed time with a Time oracle and CliffLinear, and mints nothing", async function () {
    const recipient = Keypair.generate();
    const clock = await this.banksClient.getClock();
    const now = Number(clock.unixTimestamp);
    const { performancePackage, mint, mintAuthority } =
      await setupPerformancePackageV2(
        this.banksClient,
        mintGovernorClient,
        ppClient,
        this.payer,
        {
          recipient: recipient.publicKey,
          rewardFunction: createCliffLinearReward({
            cliffValue: new BN(now),
            endValue: new BN(now + 1000),
            cliffAmount: new BN(100_000_000),
            totalAmount: new BN(1_000_000_000),
          }),
        },
      );

    await ppClient
      .startUnlockIx({ performancePackage, signer: recipient.publicKey })
      .signers([recipient])
      .rpc();
    await this.advanceBySeconds(500);
    await ppClient
      .completeUnlockIx({ performancePackage, signer: recipient.publicKey })
      .signers([recipient])
      .rpc();

    // 100 tokens at the cliff plus half of the 900 that unlock linearly.
    const stored = await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(stored.totalRewardsUnlocked.toString(), "550000000");
    assert.equal(stored.totalRewardsPaidOut.toString(), "0");
    assert.isDefined(stored.status.locked);
    assert.isDefined(stored.oracleReader.time);

    await assertNothingMinted(this, {
      mint,
      mintAuthority,
      recipient: recipient.publicKey,
    });
  });

  it("fails when min_duration not reached for FutarchyTwap", async function () {
    const dao = await setupDaoForTwapTests(this);
    const recipient = Keypair.generate();
    const { performancePackage } = await setupTwapPackage(
      this,
      dao,
      recipient.publicKey,
    );

    await ppClient
      .startUnlockIx({ performancePackage, signer: recipient.publicKey, dao })
      .signers([recipient])
      .rpc();
    await this.advanceBySeconds(MIN_DURATION - 1);

    const callbacks = expectError(
      "OracleMinDurationNotReached",
      "Should have failed because min_duration not reached",
    );

    await ppClient
      .completeUnlockIx({ performancePackage, dao })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("fails when status is not Unlocking", async function () {
    const recipient = Keypair.generate();
    const { performancePackage } = await setupTimePackage(
      this,
      recipient.publicKey,
    );

    const callbacks = expectError(
      "NotUnlocking",
      "Should have failed because status is not Unlocking",
    );

    await ppClient
      .completeUnlockIx({ performancePackage })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("fails when signer is neither authority nor recipient", async function () {
    const recipient = Keypair.generate();
    const unauthorized = Keypair.generate();
    const { performancePackage } = await setupTimePackage(
      this,
      recipient.publicKey,
    );

    await ppClient
      .startUnlockIx({ performancePackage, signer: recipient.publicKey })
      .signers([recipient])
      .rpc();

    const callbacks = expectError(
      "Unauthorized",
      "Should have failed because signer is neither authority nor recipient",
    );

    await ppClient
      .completeUnlockIx({ performancePackage, signer: unauthorized.publicKey })
      .signers([unauthorized])
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("fails with the 0.7.0 account list, which has the mint governor in the signer's position", async function () {
    const recipient = Keypair.generate();
    const { performancePackage, mint, mintGovernor, mintAuthority } =
      await setupTimePackage(this, recipient.publicKey);

    await ppClient
      .startUnlockIx({ performancePackage, signer: recipient.publicKey })
      .signers([recipient])
      .rpc();

    const ix = await ppClient
      .completeUnlockIx({ performancePackage })
      .instruction();
    const [packageMeta, signerMeta, ...eventCpiMetas] = ix.keys;
    const writable = (pubkey: PublicKey) => ({
      pubkey,
      isSigner: false,
      isWritable: true,
    });
    const readonly = (pubkey: PublicKey) => ({
      pubkey,
      isSigner: false,
      isWritable: false,
    });
    const oldLayoutIx = new TransactionInstruction({
      programId: ix.programId,
      data: ix.data,
      keys: [
        packageMeta,
        writable(mintGovernor),
        writable(mintAuthority),
        writable(mint),
        writable(
          token.getAssociatedTokenAddressSync(mint, recipient.publicKey),
        ),
        signerMeta,
        readonly(token.TOKEN_PROGRAM_ID),
        readonly(MINT_GOVERNOR_V0_7_PROGRAM_ID),
        readonly(getEventAuthorityAddr(MINT_GOVERNOR_V0_7_PROGRAM_ID)[0]),
        ...eventCpiMetas,
      ],
    });

    const callbacks = expectError(
      "AccountNotSigner",
      "Should have failed because the mint governor is not a signer",
    );

    // The instruction is sent raw, so the program error is parsed from the logs here.
    await ppClient.provider
      .sendAndConfirm(new Transaction().add(oldLayoutIx))
      .then(callbacks[0], (e) => callbacks[1](AnchorError.parse(e.logs)));

    const stored = await ppClient.fetchPerformancePackage(performancePackage);
    assert.isDefined(stored.status.unlocking);
    assert.equal(stored.totalRewardsUnlocked.toString(), "0");
  });
}
