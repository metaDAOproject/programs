import { ComputeBudgetProgram, Keypair, PublicKey } from "@solana/web3.js";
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
  getActiveWithdrawalPolicy,
  getMaxTokenWithdrawal,
} from "@metadaoproject/programs/performance_package_v2/v0.7/withdrawalLimits";
import {
  setupPerformancePackageV2,
  createCliffLinearReward,
  createThresholdReward,
  createFutarchyTwapOracle,
  runTwapUnlockCycle,
  setDaoOracle,
  setupPackageOnDao,
} from "../utils.js";
import { decodeCpiEvents, expectError } from "../../utils.js";

const ONE_HOUR = 60 * 60;
const ONE_DAY = 24 * ONE_HOUR;
const THIRTY_DAYS = 30 * ONE_DAY;
const ONE_YEAR = 365 * ONE_DAY;

// Packages that withdraw have 1,000,000 tokens unlocked, priced at $0.08 per
// token, and their limits allow 250,000 tokens or 25,000 USDC per window.
const UNLOCKED_AMOUNT = 1_000_000 * 10 ** 6;
const TOKEN_CAP = 250_000 * 10 ** 6;
const QUOTE_CAP = 25_000 * 10 ** 6;
const TOKEN_CAP_QUOTE_VALUE = "20000000000";
const PARTIAL_WITHDRAWAL = 100_000 * 10 ** 6;
const PARTIAL_WITHDRAWAL_QUOTE_VALUE = "8000000000";
const OBSERVATION = 80_000_000_000n;
// The pool's reserve price sits just below the observation, so the observation is used.
const RESERVES_BELOW_OBSERVATION = {
  base: 1_000_000n * 10n ** 6n,
  quote: 79_000n * 10n ** 6n,
};
// The first tranche unlocks at a TWAP of $0.05; the second waits for $1.
const FIRST_TRANCHE_TWAP = new BN(50_000_000_000);
const LOCKED_TRANCHE_TWAP = new BN(1_000_000_000_000);
const MIN_DURATION = 10;
const NO_USAGE = { windowIndex: "0", tokensUsed: "0", quoteUsed: "0" };

export default function suite() {
  let mintGovernorClient: MintGovernorClient;
  let ppClient: PerformancePackageV2Client;

  before(async function () {
    mintGovernorClient = this.mintGovernor;
    ppClient = this.performancePackageV2;
  });

  it("successfully executes (authority proposed, recipient signs)", async function () {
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

    // Authority proposes a change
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

    // Recipient executes the change
    await ppClient
      .executeChangeIx({
        performancePackage,
        changeRequest,
        executor: recipient.publicKey,
        rentDestination: this.payer.publicKey,
      })
      .signers([recipient])
      .rpc();

    // Verify change was applied
    const ppAccount =
      await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(
      ppAccount.recipient.toBase58(),
      newRecipient.publicKey.toBase58(),
    );
  });

  it("successfully executes (recipient proposed, authority signs)", async function () {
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

    // Recipient proposes a change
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

    // Authority executes the change
    await ppClient
      .executeChangeIx({
        performancePackage,
        changeRequest,
        executor: authority.publicKey,
        rentDestination: this.payer.publicKey,
      })
      .signers([authority])
      .rpc();

    // Verify change was applied
    const ppAccount =
      await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(
      ppAccount.recipient.toBase58(),
      newRecipient.publicKey.toBase58(),
    );
  });

  it("successfully executes recipient change", async function () {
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

    // Verify initial recipient
    let ppAccount = await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(
      ppAccount.recipient.toBase58(),
      recipient.publicKey.toBase58(),
    );

    // Authority proposes recipient change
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

    // Recipient executes the change
    await ppClient
      .executeChangeIx({
        performancePackage,
        changeRequest,
        executor: recipient.publicKey,
        rentDestination: this.payer.publicKey,
      })
      .signers([recipient])
      .rpc();

    // Verify recipient was changed
    ppAccount = await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(
      ppAccount.recipient.toBase58(),
      newRecipient.publicKey.toBase58(),
    );
  });

  it("successfully executes oracle change", async function () {
    const authority = Keypair.generate();
    const recipient = Keypair.generate();

    // Initialize with FutarchyTwap oracle
    const fakeAmm = Keypair.generate().publicKey;
    const initialOracleReader = createFutarchyTwapOracle({ amm: fakeAmm });

    const { performancePackage } = await setupPerformancePackageV2(
      this.banksClient,
      mintGovernorClient,
      ppClient,
      this.payer,
      {
        authority: authority.publicKey,
        recipient: recipient.publicKey,
        oracleReader: initialOracleReader,
        rewardFunction: createCliffLinearReward(),
        minUnlockTimestamp: new BN(0),
      },
    );

    // Verify initial oracle is FutarchyTwap
    let ppAccount = await ppClient.fetchPerformancePackage(performancePackage);
    assert.isDefined(ppAccount.oracleReader.futarchyTwap);
    assert.equal(
      ppAccount.oracleReader.futarchyTwap.amm.toBase58(),
      fakeAmm.toBase58(),
    );

    // Authority proposes oracle change (FutarchyTwap -> Time)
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

    // Recipient executes the change
    await ppClient
      .executeChangeIx({
        performancePackage,
        changeRequest,
        executor: recipient.publicKey,
        rentDestination: this.payer.publicKey,
      })
      .signers([recipient])
      .rpc();

    // Verify oracle was changed to Time
    ppAccount = await ppClient.fetchPerformancePackage(performancePackage);
    assert.isDefined(ppAccount.oracleReader.time);
  });

  it("successfully executes reward function change", async function () {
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

    // Verify initial reward function is CliffLinear
    let ppAccount = await ppClient.fetchPerformancePackage(performancePackage);
    assert.isDefined(ppAccount.rewardFunction.cliffLinear);

    // Authority proposes reward function change to Threshold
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

    // Recipient executes the change
    await ppClient
      .executeChangeIx({
        performancePackage,
        changeRequest,
        executor: recipient.publicKey,
        rentDestination: this.payer.publicKey,
      })
      .signers([recipient])
      .rpc();

    // Verify reward function was changed to Threshold
    ppAccount = await ppClient.fetchPerformancePackage(performancePackage);
    assert.isDefined(ppAccount.rewardFunction.threshold);
  });

  it("successfully executes multiple changes at once", async function () {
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

    // Verify initial state
    let ppAccount = await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(
      ppAccount.recipient.toBase58(),
      recipient.publicKey.toBase58(),
    );
    assert.isDefined(ppAccount.oracleReader.time);
    assert.isDefined(ppAccount.rewardFunction.cliffLinear);

    // Authority proposes multiple changes at once
    const pdaNonce = 1;
    const [changeRequest] = ppClient.getChangeRequestAddr(
      performancePackage,
      authority.publicKey,
      pdaNonce,
    );

    // We don't need a real AMM for this test, just a pubkey
    const fakeAmm = Keypair.generate().publicKey;
    const newOracleReader = createFutarchyTwapOracle({ amm: fakeAmm });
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

    // Recipient executes the change
    await ppClient
      .executeChangeIx({
        performancePackage,
        changeRequest,
        executor: recipient.publicKey,
        rentDestination: this.payer.publicKey,
      })
      .signers([recipient])
      .rpc();

    // Verify all changes were applied
    ppAccount = await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(
      ppAccount.recipient.toBase58(),
      newRecipient.publicKey.toBase58(),
    );
    assert.isDefined(ppAccount.oracleReader.futarchyTwap);
    assert.equal(
      ppAccount.oracleReader.futarchyTwap.amm.toBase58(),
      fakeAmm.toBase58(),
    );
    assert.equal(ppAccount.oracleReader.futarchyTwap.minDuration, 60);
    assert.equal(ppAccount.oracleReader.futarchyTwap.startValue.toNumber(), 0);
    assert.equal(ppAccount.oracleReader.futarchyTwap.startTime.toNumber(), 0);
    assert.equal(ppAccount.oracleReader.futarchyTwap.endValue.toNumber(), 0);
    assert.equal(ppAccount.oracleReader.futarchyTwap.endTime.toNumber(), 0);
    assert.isDefined(ppAccount.rewardFunction.threshold);
  });

  it("closes change_request account and returns rent", async function () {
    const authority = Keypair.generate();
    const recipient = Keypair.generate();
    const newRecipient = Keypair.generate();
    const rentDestination = Keypair.generate();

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

    // Authority proposes a change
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

    // Verify change request exists
    let changeRequestAccount = await ppClient.fetchChangeRequest(changeRequest);
    assert.isNotNull(changeRequestAccount);

    // Get rent destination balance before
    const rentDestBalanceBefore = await this.banksClient.getBalance(
      rentDestination.publicKey,
    );

    // Recipient executes the change
    await ppClient
      .executeChangeIx({
        performancePackage,
        changeRequest,
        executor: recipient.publicKey,
        rentDestination: rentDestination.publicKey,
      })
      .signers([recipient])
      .rpc();

    // Verify change request account was closed
    const closedAccount = await this.banksClient.getAccount(changeRequest);
    assert.isNull(closedAccount);

    // Verify rent was returned
    const rentDestBalanceAfter = await this.banksClient.getBalance(
      rentDestination.publicKey,
    );
    assert.isTrue(rentDestBalanceAfter > rentDestBalanceBefore);
  });

  it("fails when same party tries to propose and execute", async function () {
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

    // Authority proposes a change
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

    // Authority tries to execute their own proposal - should fail
    const callbacks = expectError(
      "InvalidExecutor",
      "Should have failed because same party cannot propose and execute",
    );

    await ppClient
      .executeChangeIx({
        performancePackage,
        changeRequest,
        executor: authority.publicKey,
        rentDestination: this.payer.publicKey,
      })
      .signers([authority])
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("fails when oracle change attempted while Unlocking", async function () {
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

    // Authority proposes an oracle change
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

    // Start unlock to transition to Unlocking status
    await ppClient
      .startUnlockIx({
        performancePackage,
        signer: recipient.publicKey,
      })
      .postInstructions([
        ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
      ])
      .signers([recipient])
      .rpc();

    // Verify status is Unlocking
    const ppAccount =
      await ppClient.fetchPerformancePackage(performancePackage);
    assert.isDefined(ppAccount.status.unlocking);

    // Try to execute oracle change while Unlocking - should fail
    const callbacks = expectError(
      "NotLocked",
      "Should have failed because oracle change cannot be executed while Unlocking",
    );

    await ppClient
      .executeChangeIx({
        performancePackage,
        changeRequest,
        executor: recipient.publicKey,
        rentDestination: this.payer.publicKey,
      })
      .signers([recipient])
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("fails with stale CR after authority changes via change_authority", async function () {
    const authority = Keypair.generate();
    const recipient = Keypair.generate();
    const newAuthority = Keypair.generate();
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

    // Authority proposes a recipient change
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

    // Authority transfers authority to newAuthority
    await ppClient
      .changeAuthorityIx({
        performancePackage,
        authority: authority.publicKey,
        newAuthority: newAuthority.publicKey,
      })
      .signers([authority])
      .rpc();

    // Recipient tries to execute the old CR — should fail because authority changed
    const callbacks = expectError(
      "StaleChangeRequest",
      "Should have failed because authority changed since CR was proposed",
    );

    await ppClient
      .executeChangeIx({
        performancePackage,
        changeRequest,
        executor: recipient.publicKey,
        rentDestination: this.payer.publicKey,
      })
      .signers([recipient])
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("fails with stale CR after recipient changes via execute_change", async function () {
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

    // Recipient proposes some change (oracle change)
    const pdaNonce = 1;
    const [staleCR] = ppClient.getChangeRequestAddr(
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
        newOracleReader: { time: {} },
      })
      .signers([recipient])
      .rpc();

    // Authority proposes a recipient change (separate CR)
    const pdaNonce2 = 2;
    const [recipientChangeCR] = ppClient.getChangeRequestAddr(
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
        newRecipient: newRecipient.publicKey,
      })
      .signers([authority])
      .rpc();

    // Recipient executes the recipient change CR
    await ppClient
      .executeChangeIx({
        performancePackage,
        changeRequest: recipientChangeCR,
        executor: recipient.publicKey,
        rentDestination: this.payer.publicKey,
      })
      .signers([recipient])
      .rpc();

    // Verify recipient changed
    const ppAccount =
      await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(
      ppAccount.recipient.toBase58(),
      newRecipient.publicKey.toBase58(),
    );

    // Authority tries to execute the old recipient's CR — should fail
    const callbacks = expectError(
      "StaleChangeRequest",
      "Should have failed because the proposing recipient has changed",
    );

    await ppClient
      .executeChangeIx({
        performancePackage,
        changeRequest: staleCR,
        executor: authority.publicKey,
        rentDestination: this.payer.publicKey,
      })
      .signers([authority])
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("concurrent CRs from authority and recipient both succeed", async function () {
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

    // Authority proposes CR1: change reward function
    const pdaNonce1 = 1;
    const [cr1] = ppClient.getChangeRequestAddr(
      performancePackage,
      authority.publicKey,
      pdaNonce1,
    );

    const newRewardFunction = createThresholdReward([
      { threshold: new BN(100), cumulativeAmount: new BN(100_000_000) },
    ]);

    await ppClient
      .proposeChangeIx({
        performancePackage,
        proposer: authority.publicKey,
        payer: this.payer.publicKey,
        pdaNonce: pdaNonce1,
        newRewardFunction,
      })
      .signers([authority])
      .rpc();

    // Recipient proposes CR2: change recipient
    const pdaNonce2 = 1;
    const [cr2] = ppClient.getChangeRequestAddr(
      performancePackage,
      recipient.publicKey,
      pdaNonce2,
    );

    await ppClient
      .proposeChangeIx({
        performancePackage,
        proposer: recipient.publicKey,
        payer: this.payer.publicKey,
        pdaNonce: pdaNonce2,
        newRecipient: newRecipient.publicKey,
      })
      .signers([recipient])
      .rpc();

    // Recipient executes CR1 (authority proposed)
    await ppClient
      .executeChangeIx({
        performancePackage,
        changeRequest: cr1,
        executor: recipient.publicKey,
        rentDestination: this.payer.publicKey,
      })
      .signers([recipient])
      .rpc();

    // Authority executes CR2 (recipient proposed)
    await ppClient
      .executeChangeIx({
        performancePackage,
        changeRequest: cr2,
        executor: authority.publicKey,
        rentDestination: this.payer.publicKey,
      })
      .postInstructions([
        ComputeBudgetProgram.setComputeUnitLimit({ units: 200_001 }),
      ])
      .signers([authority])
      .rpc();

    // Verify both changes applied
    const ppAccount =
      await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(
      ppAccount.recipient.toBase58(),
      newRecipient.publicKey.toBase58(),
    );
    assert.isDefined(ppAccount.rewardFunction.threshold);
  });

  it("fails with stale CR after PP is closed and recreated", async function () {
    const authority = Keypair.generate();
    const recipient = Keypair.generate();
    const newRecipient = Keypair.generate();

    const { performancePackage, createKey, mint, mintGovernor, mintAuthority } =
      await setupPerformancePackageV2(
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

    // Authority proposes a recipient change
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

    // Close the PP
    await ppClient
      .closePerformancePackageIx({
        performancePackage,
        mint,
        mintGovernor,
        mintAuthority,
        recipient: recipient.publicKey,
        admin: this.payer.publicKey,
        rentDestination: this.payer.publicKey,
      })
      .rpc();

    // Advance time so recreated PP gets a different created_at_timestamp
    await this.advanceBySeconds(2);

    // Recreate PP at same address (same createKey → same PDA)
    await ppClient
      .initializePerformancePackageIx({
        createKey: createKey.publicKey,
        mint,
        mintGovernor,
        mintAuthority,
        authority: authority.publicKey,
        recipient: recipient.publicKey,
        payer: this.payer.publicKey,
        oracleReader: { time: {} },
        rewardFunction: createCliffLinearReward(),
        minUnlockTimestamp: new BN(0),
      })
      .signers([createKey])
      .rpc();

    // Attempt to execute the old CR — should fail due to timestamp mismatch
    const callbacks = expectError(
      "StaleChangeRequest",
      "Should have failed because CR was created for previous PP incarnation",
    );

    await ppClient
      .executeChangeIx({
        performancePackage,
        changeRequest,
        executor: recipient.publicKey,
        rentDestination: this.payer.publicKey,
      })
      .signers([recipient])
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("fails when reward function change attempted while Unlocking", async function () {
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

    // Authority proposes a reward function change
    const pdaNonce = 1;
    const [changeRequest] = ppClient.getChangeRequestAddr(
      performancePackage,
      authority.publicKey,
      pdaNonce,
    );

    const newRewardFunction = createThresholdReward([
      { threshold: new BN(100), cumulativeAmount: new BN(100_000_000) },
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

    // Start unlock to transition to Unlocking status
    await ppClient
      .startUnlockIx({
        performancePackage,
        signer: recipient.publicKey,
      })
      .postInstructions([
        ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
      ])
      .signers([recipient])
      .rpc();

    // Verify status is Unlocking
    const ppAccount =
      await ppClient.fetchPerformancePackage(performancePackage);
    assert.isDefined(ppAccount.status.unlocking);

    // Try to execute reward function change while Unlocking - should fail
    const callbacks = expectError(
      "NotLocked",
      "Should have failed because reward function change cannot be executed while Unlocking",
    );

    await ppClient
      .executeChangeIx({
        performancePackage,
        changeRequest,
        executor: recipient.publicKey,
        rentDestination: this.payer.publicKey,
      })
      .signers([recipient])
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  // In every package here the payer is the authority, which proposes, and `recipient` executes.
  describe("with unlock terms", function () {
    let recipient: Keypair;
    let performancePackage: PublicKey;
    let mint: PublicKey;
    let mintGovernor: PublicKey;
    let mintAuthority: PublicKey;
    let dao: PublicKey;
    let nextPdaNonce = 0;

    beforeEach(function () {
      recipient = Keypair.generate();
    });

    async function clockNow(ctx: Mocha.Context) {
      const clock = await ctx.banksClient.getClock();
      return Number(clock.unixTimestamp);
    }

    function storedPackage() {
      return ppClient.fetchPerformancePackage(performancePackage);
    }

    // Plain JSON, so BNs and keys compare by value.
    function asJson(value: unknown) {
      return JSON.parse(JSON.stringify(value));
    }

    function cappedLimits(
      now: number,
      overrides: Partial<PerformancePackageV2LimitsParams> = {},
    ): PerformancePackageV2LimitsParams {
      return {
        endTimestamp: new BN(now + ONE_YEAR),
        windowSeconds: THIRTY_DAYS,
        maxTokensPerWindow: new BN(TOKEN_CAP),
        maxQuotePerWindow: new BN(QUOTE_CAP),
        withdrawalMode: { both: {} },
        ...overrides,
      };
    }

    // Creates a package without limits. Executing a change never reads the Dao a FutarchyTwap oracle names, so a random key stands in for one.
    async function setupPackage(
      ctx: Mocha.Context,
      {
        oracleReader = createFutarchyTwapOracle({
          amm: Keypair.generate().publicKey,
        }),
        minUnlockTimestamp = new BN(0),
      }: {
        oracleReader?: PerformancePackageV2OracleReader;
        minUnlockTimestamp?: BN;
      } = {},
    ) {
      ({ performancePackage } = await setupPerformancePackageV2(
        ctx.banksClient,
        mintGovernorClient,
        ppClient,
        ctx.payer,
        {
          recipient: recipient.publicKey,
          oracleReader,
          rewardFunction: createCliffLinearReward(),
          minUnlockTimestamp,
        },
      ));
    }

    // Creates a package on a Dao that trades its mint, unlocks the first tranche and prices the token at the observation. `withdrawalLimits: null` creates it without limits.
    async function setupUnlockedPackage(
      ctx: Mocha.Context,
      withdrawalLimits: PerformancePackageV2LimitsParams | null,
    ) {
      ({ performancePackage, mint, mintGovernor, mintAuthority, dao } =
        await setupPackageOnDao(ctx, {
          recipient: recipient.publicKey,
          minDuration: MIN_DURATION,
          rewardFunction: createThresholdReward([
            {
              threshold: FIRST_TRANCHE_TWAP,
              cumulativeAmount: new BN(UNLOCKED_AMOUNT),
            },
            {
              threshold: LOCKED_TRANCHE_TWAP,
              cumulativeAmount: new BN(2 * UNLOCKED_AMOUNT),
            },
          ]),
          withdrawalLimits,
        }));

      await runTwapUnlockCycle(ctx, {
        performancePackage,
        dao,
        recipient,
        twap: OBSERVATION,
      });
      await setDaoOracle(ctx, dao, {
        lastObservation: OBSERVATION,
        reserves: RESERVES_BELOW_OBSERVATION,
      });
    }

    // Proposes under a fresh nonce and returns the request's address.
    async function propose(
      ctx: Mocha.Context,
      changes: {
        newUnlockTerms?: PerformancePackageV2UnlockTerms;
        newOracleReader?: PerformancePackageV2OracleReader;
      },
    ) {
      const pdaNonce = nextPdaNonce++;
      const [changeRequest] = ppClient.getChangeRequestAddr(
        performancePackage,
        ctx.payer.publicKey,
        pdaNonce,
      );

      await ppClient
        .proposeChangeIx({ performancePackage, pdaNonce, ...changes })
        .rpc();

      return changeRequest;
    }

    function executeIx(changeRequest: PublicKey) {
      return ppClient
        .executeChangeIx({
          performancePackage,
          changeRequest,
          executor: recipient.publicKey,
        })
        .signers([recipient]);
    }

    // Returns the clock at execution.
    async function proposeAndExecute(
      ctx: Mocha.Context,
      newUnlockTerms: PerformancePackageV2UnlockTerms,
    ) {
      const changeRequest = await propose(ctx, { newUnlockTerms });
      const executedAt = await clockNow(ctx);
      await executeIx(changeRequest).rpc();
      return executedAt;
    }

    function startUnlock() {
      return ppClient
        .startUnlockIx({ performancePackage, signer: recipient.publicKey })
        .signers([recipient])
        .rpc();
    }

    // Passes the package's Dao unless another account or none is given.
    function withdraw(amount: number, daoAccount: PublicKey | null = dao) {
      return ppClient
        .withdrawTokensIx({
          performancePackage,
          mint,
          mintGovernor,
          mintAuthority,
          recipient: recipient.publicKey,
          amount: new BN(amount),
          dao: daoAccount,
        })
        .signers([recipient])
        .rpc();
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

    // The SDK's maximum token withdrawal at the current clock.
    async function maxWithdrawal(ctx: Mocha.Context) {
      const stored = await storedPackage();
      const storedDao = await ctx.futarchy.getDao(dao);
      const now = await clockNow(ctx);
      const maximum = getMaxTokenWithdrawal({
        performancePackage: stored,
        now,
        dao: storedDao,
      });
      return maximum.toString();
    }

    it("lets an unlock start at once under a past cliff and blocks it under a future one", async function () {
      const now = await clockNow(this);
      await setupPackage(this, {
        oracleReader: { time: {} },
        minUnlockTimestamp: new BN(now + THIRTY_DAYS),
      });

      const beforeChange = expectError(
        "UnlockTimestampNotReached",
        "started an unlock before the original cliff",
      );
      await startUnlock().then(beforeChange[0], beforeChange[1]);

      await proposeAndExecute(this, {
        minUnlockTimestamp: new BN(now - ONE_DAY),
        limits: null,
      });

      const storedUnderPastCliff = await storedPackage();
      assert.equal(
        storedUnderPastCliff.minUnlockTimestamp.toString(),
        (now - ONE_DAY).toString(),
      );
      assert.isNull(storedUnderPastCliff.withdrawalPolicy);

      await startUnlock();
      await ppClient.completeUnlockIx({ performancePackage }).rpc();

      await proposeAndExecute(this, {
        minUnlockTimestamp: new BN(now + ONE_DAY),
        limits: null,
      });

      const afterChange = expectError(
        "UnlockTimestampNotReached",
        "started an unlock before the new cliff",
      );
      await startUnlock().then(afterChange[0], afterChange[1]);

      await this.advanceBySeconds(ONE_DAY);
      await startUnlock();

      const storedAtNewCliff = await storedPackage();
      assert.isDefined(storedAtNewCliff.status.unlocking);
    });

    it("stores first limits anchored at the execution clock with zero usage", async function () {
      await setupPackage(this);
      const proposedAt = await clockNow(this);
      const limits = cappedLimits(proposedAt);
      const changeRequest = await propose(this, {
        newUnlockTerms: { minUnlockTimestamp: new BN(proposedAt), limits },
      });
      await this.advanceBySeconds(ONE_HOUR);

      const executedAt = await clockNow(this);
      await executeIx(changeRequest).rpc();

      const stored = await storedPackage();
      const usageAfter = await usage();
      const changeRequestAccount =
        await this.banksClient.getAccount(changeRequest);
      assert.equal(stored.minUnlockTimestamp.toString(), proposedAt.toString());
      assert.deepEqual(
        asJson(stored.withdrawalPolicy.limits),
        asJson({ startTimestamp: new BN(executedAt), ...limits }),
      );
      assert.deepEqual(usageAfter, NO_USAGE);
      assert.isNull(changeRequestAccount);
    });

    it("carries the unlock terms in the executed event", async function () {
      await setupPackage(this);
      const now = await clockNow(this);
      const newUnlockTerms = {
        minUnlockTimestamp: new BN(now + ONE_DAY),
        limits: cappedLimits(now),
      };
      const changeRequest = await propose(this, { newUnlockTerms });

      // Sent through the banks client because it returns the inner instructions, which is where the executed event travels.
      const tx = await executeIx(changeRequest).transaction();
      const [blockhash] = await this.banksClient.getLatestBlockhash();
      tx.recentBlockhash = blockhash;
      tx.feePayer = this.payer.publicKey;
      tx.sign(this.payer, recipient);
      const meta = await this.banksClient.processTransaction(tx);

      const events = decodeCpiEvents(ppClient.program, meta);
      assert.equal(events.length, 1);
      assert.equal(events[0].name, "changeExecutedEvent");
      const executed = events[0].data;
      assert.equal(executed.changeRequest.toBase58(), changeRequest.toBase58());
      assert.deepEqual(asJson(executed.newUnlockTerms), asJson(newUnlockTerms));
      assert.isNull(executed.newRecipient);
      assert.isNull(executed.newOracleReader);
      assert.isNull(executed.newRewardFunction);
    });

    it("keeps the anchor and the window's usage when the new limits share the window length", async function () {
      const createdAt = await clockNow(this);
      await setupUnlockedPackage(this, cappedLimits(createdAt));
      await withdraw(PARTIAL_WITHDRAWAL);
      const storedBefore = await storedPackage();
      const usageBefore = await usage();
      assert.deepEqual(usageBefore, {
        windowIndex: "0",
        tokensUsed: PARTIAL_WITHDRAWAL.toString(),
        quoteUsed: PARTIAL_WITHDRAWAL_QUOTE_VALUE,
      });

      await this.advanceBySeconds(ONE_HOUR);
      const now = await clockNow(this);
      const newLimits = cappedLimits(now, {
        endTimestamp: new BN(now + 2 * ONE_YEAR),
        maxTokensPerWindow: new BN(2 * TOKEN_CAP),
        maxQuotePerWindow: new BN(2 * QUOTE_CAP),
        withdrawalMode: { tokens: {} },
      });
      const executedAt = await proposeAndExecute(this, {
        minUnlockTimestamp: new BN(0),
        limits: newLimits,
      });

      const stored = await storedPackage();
      const usageAfter = await usage();
      const anchor = storedBefore.withdrawalPolicy.limits.startTimestamp;
      assert.notEqual(anchor.toString(), executedAt.toString());
      assert.deepEqual(
        asJson(stored.withdrawalPolicy.limits),
        asJson({ startTimestamp: anchor, ...newLimits }),
      );
      assert.deepEqual(usageAfter, usageBefore);

      const room = 2 * TOKEN_CAP - PARTIAL_WITHDRAWAL;
      const maximum = await maxWithdrawal(this);
      assert.equal(maximum, room.toString());

      const callbacks = expectError(
        "TokenWindowLimitExceeded",
        "withdrew past the cap shared with the earlier withdrawal",
      );
      await withdraw(room + 1).then(callbacks[0], callbacks[1]);
      await withdraw(room);

      const usageAfterWithdrawal = await usage();
      assert.equal(usageAfterWithdrawal.tokensUsed, (2 * TOKEN_CAP).toString());
    });

    it("re-anchors at the execution clock and keeps the counters under window 0 when the window length changes", async function () {
      const createdAt = await clockNow(this);
      await setupUnlockedPackage(
        this,
        cappedLimits(createdAt, { windowSeconds: ONE_DAY }),
      );
      await this.advanceBySeconds(3 * ONE_DAY);
      await withdraw(PARTIAL_WITHDRAWAL);
      const usageBefore = await usage();
      assert.deepEqual(usageBefore, {
        windowIndex: "3",
        tokensUsed: PARTIAL_WITHDRAWAL.toString(),
        quoteUsed: PARTIAL_WITHDRAWAL_QUOTE_VALUE,
      });

      const now = await clockNow(this);
      const newLimits = cappedLimits(now);
      const executedAt = await proposeAndExecute(this, {
        minUnlockTimestamp: new BN(0),
        limits: newLimits,
      });

      const stored = await storedPackage();
      const usageAfter = await usage();
      assert.deepEqual(
        asJson(stored.withdrawalPolicy.limits),
        asJson({ startTimestamp: new BN(executedAt), ...newLimits }),
      );
      assert.deepEqual(usageAfter, { ...usageBefore, windowIndex: "0" });

      const room = TOKEN_CAP - PARTIAL_WITHDRAWAL;
      const maximum = await maxWithdrawal(this);
      assert.equal(maximum, room.toString());

      const callbacks = expectError(
        "TokenWindowLimitExceeded",
        "withdrew past the cap carried into the new window",
      );
      await withdraw(room + 1).then(callbacks[0], callbacks[1]);
      await withdraw(room);

      const usageAfterWithdrawal = await usage();
      assert.deepEqual(usageAfterWithdrawal, {
        windowIndex: "0",
        tokensUsed: TOKEN_CAP.toString(),
        quoteUsed: TOKEN_CAP_QUOTE_VALUE,
      });
    });

    it("starts the current window empty when the replaced policy sat idle past its window", async function () {
      const createdAt = await clockNow(this);
      await setupUnlockedPackage(
        this,
        cappedLimits(createdAt, { windowSeconds: ONE_DAY }),
      );
      await withdraw(TOKEN_CAP);
      await this.advanceBySeconds(3 * ONE_DAY);
      const storedBefore = await storedPackage();
      const usageBefore = await usage();
      assert.deepEqual(usageBefore, {
        windowIndex: "0",
        tokensUsed: TOKEN_CAP.toString(),
        quoteUsed: TOKEN_CAP_QUOTE_VALUE,
      });

      const now = await clockNow(this);
      const newLimits = cappedLimits(now, { windowSeconds: ONE_DAY });
      await proposeAndExecute(this, {
        minUnlockTimestamp: new BN(0),
        limits: newLimits,
      });

      const stored = await storedPackage();
      const usageAfter = await usage();
      assert.deepEqual(
        asJson(stored.withdrawalPolicy.limits),
        asJson({
          startTimestamp: storedBefore.withdrawalPolicy.limits.startTimestamp,
          ...newLimits,
        }),
      );
      assert.deepEqual(usageAfter, {
        windowIndex: "3",
        tokensUsed: "0",
        quoteUsed: "0",
      });

      const maximum = await maxWithdrawal(this);
      assert.equal(maximum, TOKEN_CAP.toString());
    });

    it("drops the counters of an ended window when the window length changes", async function () {
      const createdAt = await clockNow(this);
      await setupUnlockedPackage(
        this,
        cappedLimits(createdAt, { windowSeconds: ONE_DAY }),
      );
      await withdraw(TOKEN_CAP);
      await this.advanceBySeconds(3 * ONE_DAY);

      const now = await clockNow(this);
      const newLimits = cappedLimits(now);
      const executedAt = await proposeAndExecute(this, {
        minUnlockTimestamp: new BN(0),
        limits: newLimits,
      });

      const stored = await storedPackage();
      const usageAfter = await usage();
      assert.deepEqual(
        asJson(stored.withdrawalPolicy.limits),
        asJson({ startTimestamp: new BN(executedAt), ...newLimits }),
      );
      assert.deepEqual(usageAfter, NO_USAGE);

      const maximum = await maxWithdrawal(this);
      assert.equal(maximum, TOKEN_CAP.toString());
      await withdraw(TOKEN_CAP);

      const usageAfterWithdrawal = await usage();
      assert.equal(usageAfterWithdrawal.tokensUsed, TOKEN_CAP.toString());
    });

    it("treats an expired policy as none, with a fresh anchor and zero usage", async function () {
      const createdAt = await clockNow(this);
      await setupUnlockedPackage(
        this,
        cappedLimits(createdAt, {
          endTimestamp: new BN(createdAt + 10 * ONE_DAY),
        }),
      );
      await withdraw(PARTIAL_WITHDRAWAL);
      await this.advanceBySeconds(10 * ONE_DAY);

      const now = await clockNow(this);
      const storedBefore = await storedPackage();
      const usageBefore = await usage();
      assert.isNull(getActiveWithdrawalPolicy(storedBefore, now));
      assert.equal(usageBefore.tokensUsed, PARTIAL_WITHDRAWAL.toString());

      // The expired policy's window length, which an active policy would keep its anchor and usage under
      const newLimits = cappedLimits(now);
      const executedAt = await proposeAndExecute(this, {
        minUnlockTimestamp: new BN(0),
        limits: newLimits,
      });

      const stored = await storedPackage();
      const usageAfter = await usage();
      assert.deepEqual(
        asJson(stored.withdrawalPolicy.limits),
        asJson({ startTimestamp: new BN(executedAt), ...newLimits }),
      );
      assert.deepEqual(usageAfter, NO_USAGE);

      const maximum = await maxWithdrawal(this);
      assert.equal(maximum, TOKEN_CAP.toString());
    });

    it("removes the policy when the terms carry no limits, which uncaps withdrawals", async function () {
      const createdAt = await clockNow(this);
      await setupUnlockedPackage(this, cappedLimits(createdAt));
      await withdraw(TOKEN_CAP);

      const callbacks = expectError(
        "TokenWindowLimitExceeded",
        "withdrew past the token cap while the limits were in force",
      );
      await withdraw(1).then(callbacks[0], callbacks[1]);

      await proposeAndExecute(this, {
        minUnlockTimestamp: new BN(0),
        limits: null,
      });

      const stored = await storedPackage();
      assert.isNull(stored.withdrawalPolicy);

      await withdraw(UNLOCKED_AMOUNT - TOKEN_CAP, null);

      const recipientBalance = await this.getTokenBalance(
        mint,
        recipient.publicKey,
      );
      assert.equal(recipientBalance, BigInt(UNLOCKED_AMOUNT));
    });

    it("stores limits that ended before they were executed, which cap nothing", async function () {
      await setupUnlockedPackage(this, null);
      const proposedAt = await clockNow(this);
      const limits = cappedLimits(proposedAt, {
        endTimestamp: new BN(proposedAt + ONE_HOUR),
      });
      const changeRequest = await propose(this, {
        newUnlockTerms: { minUnlockTimestamp: new BN(0), limits },
      });
      await this.advanceBySeconds(2 * ONE_HOUR);

      const executedAt = await clockNow(this);
      await executeIx(changeRequest).rpc();

      const stored = await storedPackage();
      assert.deepEqual(
        asJson(stored.withdrawalPolicy.limits),
        asJson({ startTimestamp: new BN(executedAt), ...limits }),
      );
      assert.isNull(getActiveWithdrawalPolicy(stored, executedAt));

      await withdraw(UNLOCKED_AMOUNT, null);

      const recipientBalance = await this.getTokenBalance(
        mint,
        recipient.publicKey,
      );
      const usageAfter = await usage();
      assert.equal(recipientBalance, BigInt(UNLOCKED_AMOUNT));
      assert.deepEqual(usageAfter, NO_USAGE);
    });

    it("applies limits together with a change from the Time oracle to FutarchyTwap", async function () {
      await setupPackage(this, { oracleReader: { time: {} } });
      const now = await clockNow(this);
      const limits = cappedLimits(now);
      const amm = Keypair.generate().publicKey;
      const changeRequest = await propose(this, {
        newOracleReader: createFutarchyTwapOracle({ amm }),
        newUnlockTerms: { minUnlockTimestamp: new BN(0), limits },
      });

      await executeIx(changeRequest).rpc();

      const stored = await storedPackage();
      assert.equal(
        stored.oracleReader.futarchyTwap.amm.toBase58(),
        amm.toBase58(),
      );
      assert.deepEqual(
        asJson(stored.withdrawalPolicy.limits),
        asJson({ startTimestamp: new BN(now), ...limits }),
      );
    });

    it("fails while the package is unlocking, then executes once the unlock completes", async function () {
      await setupPackage(this, { oracleReader: { time: {} } });
      const now = await clockNow(this);
      const changeRequest = await propose(this, {
        newUnlockTerms: {
          minUnlockTimestamp: new BN(now + ONE_DAY),
          limits: null,
        },
      });
      await startUnlock();

      const callbacks = expectError(
        "NotLocked",
        "changed the unlock terms in the middle of an unlock",
      );
      await executeIx(changeRequest).rpc().then(callbacks[0], callbacks[1]);

      const storedWhileUnlocking = await storedPackage();
      assert.isDefined(storedWhileUnlocking.status.unlocking);
      assert.equal(storedWhileUnlocking.minUnlockTimestamp.toString(), "0");

      await ppClient.completeUnlockIx({ performancePackage }).rpc();
      await executeIx(changeRequest).rpc();

      const stored = await storedPackage();
      assert.equal(
        stored.minUnlockTimestamp.toString(),
        (now + ONE_DAY).toString(),
      );
    });

    it("rejects an oracle change to Time while limits are active, and allows it once they have ended", async function () {
      await setupPackage(this);
      const now = await clockNow(this);
      await proposeAndExecute(this, {
        minUnlockTimestamp: new BN(0),
        limits: cappedLimits(now, { endTimestamp: new BN(now + ONE_DAY) }),
      });
      const changeRequest = await propose(this, {
        newOracleReader: { time: {} },
      });

      const callbacks = expectError(
        "LimitsRequireFutarchyOracle",
        "changed the oracle to Time under active limits",
      );
      await executeIx(changeRequest).rpc().then(callbacks[0], callbacks[1]);

      const storedUnderLimits = await storedPackage();
      assert.isDefined(storedUnderLimits.oracleReader.futarchyTwap);

      await this.advanceBySeconds(ONE_DAY);
      await executeIx(changeRequest).rpc();

      const stored = await storedPackage();
      assert.isDefined(stored.oracleReader.time);
    });

    it("rejects limits proposed before the package's oracle changed to Time", async function () {
      await setupPackage(this);
      const now = await clockNow(this);
      const limitsRequest = await propose(this, {
        newUnlockTerms: {
          minUnlockTimestamp: new BN(0),
          limits: cappedLimits(now),
        },
      });
      const oracleRequest = await propose(this, {
        newOracleReader: { time: {} },
      });
      await executeIx(oracleRequest).rpc();

      const callbacks = expectError(
        "LimitsRequireFutarchyOracle",
        "put limits on a Time-oracle package",
      );
      await executeIx(limitsRequest).rpc().then(callbacks[0], callbacks[1]);

      const stored = await storedPackage();
      assert.isDefined(stored.oracleReader.time);
      assert.isNull(stored.withdrawalPolicy);
    });
  });
}
