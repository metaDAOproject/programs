import { ComputeBudgetProgram, Keypair } from "@solana/web3.js";
import BN from "bn.js";
import { assert } from "chai";
import {
  MintGovernorClient,
  PerformancePackageV2Client,
} from "@metadaoproject/programs";
import type {
  PerformancePackageV2LimitsParams,
  PerformancePackageV2OracleReader,
  PerformancePackageV2UnlockTerms,
} from "@metadaoproject/programs";
import {
  setupPerformancePackageV2,
  createCliffLinearReward,
  createThresholdReward,
  createFutarchyTwapOracle,
  setupDaoForTwapTests,
} from "../utils.js";
import { decodeCpiEvents, expectError } from "../../utils.js";

const THIRTY_DAYS = 30 * 24 * 60 * 60;
const ONE_YEAR = 365 * 24 * 60 * 60;

export default function suite() {
  let mintGovernorClient: MintGovernorClient;
  let ppClient: PerformancePackageV2Client;

  before(async function () {
    mintGovernorClient = this.mintGovernor;
    ppClient = this.performancePackageV2;
  });

  it("successfully proposes change when called by authority", async function () {
    const authority = Keypair.generate();
    const recipient = Keypair.generate();
    const newRecipient = Keypair.generate();

    const { performancePackage } = await setupPerformancePackageV2(
      this.banksClient,
      mintGovernorClient,
      ppClient,
      this.payer,
      {
        authority: authority.publicKey,
        recipient: recipient.publicKey,
        rewardFunction: createCliffLinearReward(),
        minUnlockTimestamp: new BN(0),
      },
    );

    const pdaNonce = 1;
    const [changeRequest] = ppClient.getChangeRequestAddr(
      performancePackage,
      authority.publicKey,
      pdaNonce,
    );

    await ppClient
      .proposeChangeIx({
        performancePackage,
        proposer: authority.publicKey,
        payer: this.payer.publicKey,
        pdaNonce,
        newRecipient: newRecipient.publicKey,
      })
      .signers([authority])
      .rpc();

    // Verify change request was created
    const changeRequestAccount =
      await ppClient.fetchChangeRequest(changeRequest);
    assert.isNotNull(changeRequestAccount);
    assert.equal(
      changeRequestAccount.performancePackage.toBase58(),
      performancePackage.toBase58(),
    );
    assert.equal(
      changeRequestAccount.proposer.toBase58(),
      authority.publicKey.toBase58(),
    );
    assert.equal(changeRequestAccount.pdaNonce, pdaNonce);
    assert.equal(
      changeRequestAccount.newRecipient.toBase58(),
      newRecipient.publicKey.toBase58(),
    );
    assert.isNull(changeRequestAccount.newOracleReader);
    assert.isNull(changeRequestAccount.newRewardFunction);
    assert.isNull(changeRequestAccount.newUnlockTerms);

    // Verify seq_num was incremented
    const ppAccount =
      await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(ppAccount.seqNum.toString(), "1");
  });

  it("successfully proposes change when called by recipient", async function () {
    const authority = Keypair.generate();
    const recipient = Keypair.generate();
    const newRecipient = Keypair.generate();

    const { performancePackage } = await setupPerformancePackageV2(
      this.banksClient,
      mintGovernorClient,
      ppClient,
      this.payer,
      {
        authority: authority.publicKey,
        recipient: recipient.publicKey,
        rewardFunction: createCliffLinearReward(),
        minUnlockTimestamp: new BN(0),
      },
    );

    const pdaNonce = 1;
    const [changeRequest] = ppClient.getChangeRequestAddr(
      performancePackage,
      recipient.publicKey,
      pdaNonce,
    );

    await ppClient
      .proposeChangeIx({
        performancePackage,
        proposer: recipient.publicKey,
        payer: this.payer.publicKey,
        pdaNonce,
        newRecipient: newRecipient.publicKey,
      })
      .signers([recipient])
      .rpc();

    // Verify change request was created with recipient as proposer
    const changeRequestAccount =
      await ppClient.fetchChangeRequest(changeRequest);
    assert.isNotNull(changeRequestAccount);
    assert.equal(
      changeRequestAccount.proposer.toBase58(),
      recipient.publicKey.toBase58(),
    );
  });

  it("successfully proposes recipient change", async function () {
    const authority = Keypair.generate();
    const recipient = Keypair.generate();
    const newRecipient = Keypair.generate();

    const { performancePackage } = await setupPerformancePackageV2(
      this.banksClient,
      mintGovernorClient,
      ppClient,
      this.payer,
      {
        authority: authority.publicKey,
        recipient: recipient.publicKey,
        rewardFunction: createCliffLinearReward(),
        minUnlockTimestamp: new BN(0),
      },
    );

    const pdaNonce = 1;
    const [changeRequest] = ppClient.getChangeRequestAddr(
      performancePackage,
      authority.publicKey,
      pdaNonce,
    );

    await ppClient
      .proposeChangeIx({
        performancePackage,
        proposer: authority.publicKey,
        payer: this.payer.publicKey,
        pdaNonce,
        newRecipient: newRecipient.publicKey,
      })
      .signers([authority])
      .rpc();

    const changeRequestAccount =
      await ppClient.fetchChangeRequest(changeRequest);
    assert.equal(
      changeRequestAccount.newRecipient.toBase58(),
      newRecipient.publicKey.toBase58(),
    );
    assert.isNull(changeRequestAccount.newOracleReader);
    assert.isNull(changeRequestAccount.newRewardFunction);
  });

  it("successfully proposes oracle change", async function () {
    const authority = Keypair.generate();
    const recipient = Keypair.generate();

    const { performancePackage } = await setupPerformancePackageV2(
      this.banksClient,
      mintGovernorClient,
      ppClient,
      this.payer,
      {
        authority: authority.publicKey,
        recipient: recipient.publicKey,
        rewardFunction: createCliffLinearReward(),
        minUnlockTimestamp: new BN(0),
      },
    );

    const pdaNonce = 1;
    const [changeRequest] = ppClient.getChangeRequestAddr(
      performancePackage,
      authority.publicKey,
      pdaNonce,
    );

    const newOracleReader = { time: {} };

    await ppClient
      .proposeChangeIx({
        performancePackage,
        proposer: authority.publicKey,
        payer: this.payer.publicKey,
        pdaNonce,
        newOracleReader,
      })
      .signers([authority])
      .rpc();

    const changeRequestAccount =
      await ppClient.fetchChangeRequest(changeRequest);
    assert.isNull(changeRequestAccount.newRecipient);
    assert.isNotNull(changeRequestAccount.newOracleReader);
    assert.isDefined(changeRequestAccount.newOracleReader.time);
    assert.isNull(changeRequestAccount.newRewardFunction);
  });

  it("successfully proposes reward function change", async function () {
    const authority = Keypair.generate();
    const recipient = Keypair.generate();

    const { performancePackage } = await setupPerformancePackageV2(
      this.banksClient,
      mintGovernorClient,
      ppClient,
      this.payer,
      {
        authority: authority.publicKey,
        recipient: recipient.publicKey,
        rewardFunction: createCliffLinearReward(),
        minUnlockTimestamp: new BN(0),
      },
    );

    const pdaNonce = 1;
    const [changeRequest] = ppClient.getChangeRequestAddr(
      performancePackage,
      authority.publicKey,
      pdaNonce,
    );

    const newRewardFunction = createThresholdReward([
      { threshold: new BN(100), cumulativeAmount: new BN(100_000_000) },
      { threshold: new BN(200), cumulativeAmount: new BN(200_000_000) },
    ]);

    await ppClient
      .proposeChangeIx({
        performancePackage,
        proposer: authority.publicKey,
        payer: this.payer.publicKey,
        pdaNonce,
        newRewardFunction,
      })
      .signers([authority])
      .rpc();

    const changeRequestAccount =
      await ppClient.fetchChangeRequest(changeRequest);
    assert.isNull(changeRequestAccount.newRecipient);
    assert.isNull(changeRequestAccount.newOracleReader);
    assert.isNotNull(changeRequestAccount.newRewardFunction);
    assert.isDefined(changeRequestAccount.newRewardFunction.threshold);
  });

  it("successfully proposes multiple changes at once", async function () {
    const authority = Keypair.generate();
    const recipient = Keypair.generate();
    const newRecipient = Keypair.generate();

    const { performancePackage } = await setupPerformancePackageV2(
      this.banksClient,
      mintGovernorClient,
      ppClient,
      this.payer,
      {
        authority: authority.publicKey,
        recipient: recipient.publicKey,
        rewardFunction: createCliffLinearReward(),
        minUnlockTimestamp: new BN(0),
      },
    );

    const pdaNonce = 1;
    const [changeRequest] = ppClient.getChangeRequestAddr(
      performancePackage,
      authority.publicKey,
      pdaNonce,
    );

    const newOracleReader = { time: {} };
    const newRewardFunction = createThresholdReward([
      { threshold: new BN(100), cumulativeAmount: new BN(100_000_000) },
    ]);

    await ppClient
      .proposeChangeIx({
        performancePackage,
        proposer: authority.publicKey,
        payer: this.payer.publicKey,
        pdaNonce,
        newRecipient: newRecipient.publicKey,
        newOracleReader,
        newRewardFunction,
      })
      .signers([authority])
      .rpc();

    const changeRequestAccount =
      await ppClient.fetchChangeRequest(changeRequest);
    assert.equal(
      changeRequestAccount.newRecipient.toBase58(),
      newRecipient.publicKey.toBase58(),
    );
    assert.isNotNull(changeRequestAccount.newOracleReader);
    assert.isDefined(changeRequestAccount.newOracleReader.time);
    assert.isNotNull(changeRequestAccount.newRewardFunction);
    assert.isDefined(changeRequestAccount.newRewardFunction.threshold);
  });

  it("allows multiple concurrent proposals with different nonces", async function () {
    const authority = Keypair.generate();
    const recipient = Keypair.generate();
    const newRecipient1 = Keypair.generate();
    const newRecipient2 = Keypair.generate();

    const { performancePackage } = await setupPerformancePackageV2(
      this.banksClient,
      mintGovernorClient,
      ppClient,
      this.payer,
      {
        authority: authority.publicKey,
        recipient: recipient.publicKey,
        rewardFunction: createCliffLinearReward(),
        minUnlockTimestamp: new BN(0),
      },
    );

    // Create first proposal with nonce 1
    const pdaNonce1 = 1;
    const [changeRequest1] = ppClient.getChangeRequestAddr(
      performancePackage,
      authority.publicKey,
      pdaNonce1,
    );

    await ppClient
      .proposeChangeIx({
        performancePackage,
        proposer: authority.publicKey,
        payer: this.payer.publicKey,
        pdaNonce: pdaNonce1,
        newRecipient: newRecipient1.publicKey,
      })
      .signers([authority])
      .rpc();

    // Create second proposal with nonce 2
    const pdaNonce2 = 2;
    const [changeRequest2] = ppClient.getChangeRequestAddr(
      performancePackage,
      authority.publicKey,
      pdaNonce2,
    );

    await ppClient
      .proposeChangeIx({
        performancePackage,
        proposer: authority.publicKey,
        payer: this.payer.publicKey,
        pdaNonce: pdaNonce2,
        newRecipient: newRecipient2.publicKey,
      })
      .postInstructions([
        ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
      ])
      .signers([authority])
      .rpc();

    // Verify both change requests exist independently
    const changeRequestAccount1 =
      await ppClient.fetchChangeRequest(changeRequest1);
    const changeRequestAccount2 =
      await ppClient.fetchChangeRequest(changeRequest2);

    assert.isNotNull(changeRequestAccount1);
    assert.isNotNull(changeRequestAccount2);
    assert.equal(changeRequestAccount1.pdaNonce, pdaNonce1);
    assert.equal(changeRequestAccount2.pdaNonce, pdaNonce2);
    assert.equal(
      changeRequestAccount1.newRecipient.toBase58(),
      newRecipient1.publicKey.toBase58(),
    );
    assert.equal(
      changeRequestAccount2.newRecipient.toBase58(),
      newRecipient2.publicKey.toBase58(),
    );
  });

  it("fails when all optional fields are None", async function () {
    const authority = Keypair.generate();
    const recipient = Keypair.generate();

    const { performancePackage } = await setupPerformancePackageV2(
      this.banksClient,
      mintGovernorClient,
      ppClient,
      this.payer,
      {
        authority: authority.publicKey,
        recipient: recipient.publicKey,
        rewardFunction: createCliffLinearReward(),
        minUnlockTimestamp: new BN(0),
      },
    );

    const pdaNonce = 1;

    const callbacks = expectError(
      "NoChangesProposed",
      "Should have failed because no changes were proposed",
    );

    await ppClient
      .proposeChangeIx({
        performancePackage,
        proposer: authority.publicKey,
        payer: this.payer.publicKey,
        pdaNonce,
        // All optional fields are null (default)
      })
      .signers([authority])
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("fails when proposing oracle change with excessive min_duration", async function () {
    const authority = Keypair.generate();
    const recipient = Keypair.generate();

    const { performancePackage } = await setupPerformancePackageV2(
      this.banksClient,
      mintGovernorClient,
      ppClient,
      this.payer,
      {
        authority: authority.publicKey,
        recipient: recipient.publicKey,
        rewardFunction: createCliffLinearReward(),
        minUnlockTimestamp: new BN(0),
      },
    );

    const dao = await setupDaoForTwapTests(this);

    // 365 days + 1 second - exceeds maximum
    const minDuration = 365 * 24 * 60 * 60 + 1;
    const newOracleReader = createFutarchyTwapOracle({ amm: dao, minDuration });

    const pdaNonce = 1;

    const callbacks = expectError(
      "MinDurationTooLarge",
      "Should have failed because proposed oracle min_duration exceeds maximum allowed",
    );

    await ppClient
      .proposeChangeIx({
        performancePackage,
        proposer: authority.publicKey,
        payer: this.payer.publicKey,
        pdaNonce,
        newOracleReader,
      })
      .signers([authority])
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("fails when signer is neither authority nor recipient", async function () {
    const authority = Keypair.generate();
    const recipient = Keypair.generate();
    const unauthorized = Keypair.generate();
    const newRecipient = Keypair.generate();

    const { performancePackage } = await setupPerformancePackageV2(
      this.banksClient,
      mintGovernorClient,
      ppClient,
      this.payer,
      {
        authority: authority.publicKey,
        recipient: recipient.publicKey,
        rewardFunction: createCliffLinearReward(),
        minUnlockTimestamp: new BN(0),
      },
    );

    const pdaNonce = 1;

    const callbacks = expectError(
      "Unauthorized",
      "Should have failed because signer is neither authority nor recipient",
    );

    await ppClient
      .proposeChangeIx({
        performancePackage,
        proposer: unauthorized.publicKey,
        payer: this.payer.publicKey,
        pdaNonce,
        newRecipient: newRecipient.publicKey,
      })
      .signers([unauthorized])
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  describe("with unlock terms", function () {
    let now: number;
    let limits: PerformancePackageV2LimitsParams;

    beforeEach(async function () {
      const clock = await this.banksClient.getClock();
      now = Number(clock.unixTimestamp);
      limits = {
        endTimestamp: new BN(now + ONE_YEAR),
        windowSeconds: THIRTY_DAYS,
        maxTokensPerWindow: new BN(50_000_000),
        maxQuotePerWindow: new BN(1_000_000_000),
        withdrawalMode: { both: {} },
      };
    });

    // Creates a package whose authority is the payer and builds the authority's proposal. Proposing never reads the Dao a FutarchyTwap oracle names, so a random key stands in for one.
    async function proposeIx(
      ctx: Mocha.Context,
      {
        newUnlockTerms,
        newOracleReader = null,
        oracleReader = createFutarchyTwapOracle({
          amm: Keypair.generate().publicKey,
        }),
      }: {
        newUnlockTerms: PerformancePackageV2UnlockTerms;
        newOracleReader?: PerformancePackageV2OracleReader | null;
        oracleReader?: PerformancePackageV2OracleReader;
      },
    ) {
      const { performancePackage } = await setupPerformancePackageV2(
        ctx.banksClient,
        mintGovernorClient,
        ppClient,
        ctx.payer,
        {
          recipient: Keypair.generate().publicKey,
          oracleReader,
          rewardFunction: createCliffLinearReward(),
        },
      );

      const pdaNonce = 1;
      const [changeRequest] = ppClient.getChangeRequestAddr(
        performancePackage,
        ctx.payer.publicKey,
        pdaNonce,
      );
      const builder = ppClient.proposeChangeIx({
        performancePackage,
        pdaNonce,
        newUnlockTerms,
        newOracleReader,
      });

      return { builder, changeRequest, performancePackage };
    }

    // Plain JSON, so BNs and keys compare by value.
    function asJson(value: unknown) {
      return JSON.parse(JSON.stringify(value));
    }

    async function expectInvalidLimits(
      ctx: Mocha.Context,
      override: Partial<PerformancePackageV2LimitsParams>,
      message: string,
    ) {
      const { builder } = await proposeIx(ctx, {
        newUnlockTerms: {
          minUnlockTimestamp: new BN(now),
          limits: { ...limits, ...override },
        },
      });

      const callbacks = expectError("InvalidWithdrawalLimits", message);

      await builder.rpc().then(callbacks[0], callbacks[1]);
    }

    it("stores unlock terms proposed on their own, with a cliff in the past", async function () {
      const newUnlockTerms = {
        minUnlockTimestamp: new BN(now - ONE_YEAR),
        limits,
      };
      const { builder, changeRequest, performancePackage } = await proposeIx(
        this,
        { newUnlockTerms },
      );

      await builder.rpc();

      const stored = await ppClient.fetchChangeRequest(changeRequest);
      assert.deepEqual(asJson(stored.newUnlockTerms), asJson(newUnlockTerms));
      assert.isNull(stored.newRecipient);
      assert.isNull(stored.newOracleReader);
      assert.isNull(stored.newRewardFunction);

      const storedPackage =
        await ppClient.fetchPerformancePackage(performancePackage);
      assert.equal(storedPackage.minUnlockTimestamp.toString(), "0");
      assert.isNull(storedPackage.withdrawalPolicy);
    });

    it("stores unlock terms without limits on a Time-oracle package", async function () {
      const newUnlockTerms = {
        minUnlockTimestamp: new BN(now + THIRTY_DAYS),
        limits: null,
      };
      const { builder, changeRequest } = await proposeIx(this, {
        newUnlockTerms,
        oracleReader: { time: {} },
      });

      await builder.rpc();

      const stored = await ppClient.fetchChangeRequest(changeRequest);
      assert.deepEqual(asJson(stored.newUnlockTerms), asJson(newUnlockTerms));
    });

    it("carries the unlock terms in the proposed event", async function () {
      const newUnlockTerms = { minUnlockTimestamp: new BN(now), limits };
      const { builder, changeRequest } = await proposeIx(this, {
        newUnlockTerms,
      });

      // Sent through the banks client because it returns the inner instructions, which is where the proposed event travels.
      const tx = await builder.transaction();
      const [blockhash] = await this.banksClient.getLatestBlockhash();
      tx.recentBlockhash = blockhash;
      tx.feePayer = this.payer.publicKey;
      tx.sign(this.payer);
      const meta = await this.banksClient.processTransaction(tx);

      const events = decodeCpiEvents(ppClient.program, meta);
      assert.equal(events.length, 1);
      assert.equal(events[0].name, "changeProposedEvent");
      const proposed = events[0].data;
      assert.equal(proposed.changeRequest.toBase58(), changeRequest.toBase58());
      assert.deepEqual(asJson(proposed.newUnlockTerms), asJson(newUnlockTerms));
      assert.isNull(proposed.newRecipient);
      assert.isNull(proposed.newOracleReader);
      assert.isNull(proposed.newRewardFunction);
    });

    it("rejects a zero token cap", async function () {
      await expectInvalidLimits(
        this,
        { maxTokensPerWindow: new BN(0) },
        "proposed limits with a zero token cap",
      );
    });

    it("rejects a zero quote cap", async function () {
      await expectInvalidLimits(
        this,
        { maxQuotePerWindow: new BN(0) },
        "proposed limits with a zero quote cap",
      );
    });

    it("rejects an end timestamp at or before now", async function () {
      await expectInvalidLimits(
        this,
        { endTimestamp: new BN(now) },
        "proposed limits that have already ended",
      );
    });

    it("rejects a window of zero seconds", async function () {
      await expectInvalidLimits(
        this,
        { windowSeconds: 0 },
        "proposed limits with a zero-second window",
      );
    });

    it("rejects limits on a Time-oracle package", async function () {
      const { builder } = await proposeIx(this, {
        newUnlockTerms: { minUnlockTimestamp: new BN(now), limits },
        oracleReader: { time: {} },
      });

      const callbacks = expectError(
        "LimitsRequireFutarchyOracle",
        "proposed limits on a Time-oracle package",
      );

      await builder.rpc().then(callbacks[0], callbacks[1]);
    });

    it("rejects limits when the same request changes the oracle to Time", async function () {
      const { builder } = await proposeIx(this, {
        newUnlockTerms: { minUnlockTimestamp: new BN(now), limits },
        newOracleReader: { time: {} },
      });

      const callbacks = expectError(
        "LimitsRequireFutarchyOracle",
        "proposed limits together with a change to the Time oracle",
      );

      await builder.rpc().then(callbacks[0], callbacks[1]);
    });

    it("accepts limits on a Time-oracle package when the same request changes the oracle to FutarchyTwap", async function () {
      const newUnlockTerms = { minUnlockTimestamp: new BN(now), limits };
      const { builder, changeRequest } = await proposeIx(this, {
        newUnlockTerms,
        newOracleReader: createFutarchyTwapOracle({
          amm: Keypair.generate().publicKey,
        }),
        oracleReader: { time: {} },
      });

      await builder.rpc();

      const stored = await ppClient.fetchChangeRequest(changeRequest);
      assert.deepEqual(asJson(stored.newUnlockTerms), asJson(newUnlockTerms));
      assert.isDefined(stored.newOracleReader.futarchyTwap);
    });
  });
}
