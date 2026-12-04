import { Keypair, PublicKey } from "@solana/web3.js";
import { assert } from "chai";
import { LaunchpadClient, MAINNET_USDC } from "@metadaoproject/programs";
import BN from "bn.js";
import { expectError } from "../../utils.js";
import {
  completeLaunch,
  getMeteoraPoolAddrs,
  initializeMintWithSeeds,
  writePreUpgradeLaunch,
} from "../utils.js";
import { getAccount } from "../../litesvm/index.js";

const PRE_UPGRADE_SIZE = 785;
const MIGRATED_SIZE = 793;
const MINIMUM_RAISE = new BN(1_000 * 10 ** 6);

// Plain JSON view of a fetched launch so two snapshots can be deep-compared.
const snapshot = (launch: any) => JSON.parse(JSON.stringify(launch));

// Initializes, starts, funds and closes a launch with a 1,000 USDC minimum raise; funding below that leaves it Refunding.
async function fundAndCloseLaunch(ctx: Mocha.Context, fundAmount: BN) {
  const { tokenMint: mint, launch } = await initializeMintWithSeeds(
    ctx.banksClient,
    ctx.launchpad_v7,
    ctx.payer,
  );
  const launchAuthority = Keypair.generate();
  const additionalTokensRecipient = Keypair.generate().publicKey;

  await ctx.launchpad_v7
    .initializeLaunchIx({
      tokenName: "META",
      tokenSymbol: "META",
      tokenUri: "https://example.com",
      minimumRaiseAmount: MINIMUM_RAISE,
      secondsForLaunch: 60 * 60 * 24 * 4,
      baseMint: mint,
      quoteMint: MAINNET_USDC,
      monthlySpendingLimitAmount: new BN(100 * 10 ** 6),
      monthlySpendingLimitMembers: [ctx.payer.publicKey],
      performancePackageGrantee: Keypair.generate().publicKey,
      performancePackageTokenAmount: new BN(5_000_000 * 10 ** 6),
      monthsUntilInsidersCanUnlock: 24,
      teamAddress: PublicKey.default,
      launchAuthority: launchAuthority.publicKey,
      additionalTokensAmount: new BN(1_000 * 10 ** 6),
      additionalTokensRecipient,
      hasBidWall: false,
    })
    .rpc();

  await ctx.launchpad_v7
    .startLaunchIx({ launch, launchAuthority: launchAuthority.publicKey })
    .signers([launchAuthority])
    .rpc();

  await ctx.launchpad_v7.fundIx({ launch, amount: fundAmount }).rpc();

  await ctx.advanceBySeconds(60 * 60 * 24 * 5);

  await ctx.launchpad_v7.closeLaunchIx({ launch }).rpc();

  return { mint, launch, launchAuthority, additionalTokensRecipient };
}

export default function suite() {
  let launchpadClient: LaunchpadClient;
  let META: PublicKey;
  let launch: PublicKey;

  before(async function () {
    launchpadClient = this.launchpad_v7;
  });

  beforeEach(async function () {
    const result = await initializeMintWithSeeds(
      this.banksClient,
      this.launchpad_v7,
      this.payer,
    );

    META = result.tokenMint;
    launch = result.launch;

    await launchpadClient
      .initializeLaunchIx({
        tokenName: "META",
        tokenSymbol: "META",
        tokenUri: "https://example.com",
        minimumRaiseAmount: new BN(100_000 * 10 ** 6),
        secondsForLaunch: 60 * 60 * 24 * 4,
        baseMint: META,
        quoteMint: MAINNET_USDC,
        monthlySpendingLimitAmount: new BN(10_000 * 10 ** 6),
        monthlySpendingLimitMembers: [
          this.payer.publicKey,
          Keypair.generate().publicKey,
        ],
        performancePackageGrantee: Keypair.generate().publicKey,
        performancePackageTokenAmount: new BN(5_000_000 * 10 ** 6),
        monthsUntilInsidersCanUnlock: 24,
        teamAddress: Keypair.generate().publicKey,
        launchAuthority: Keypair.generate().publicKey,
        additionalTokensAmount: new BN(1_000 * 10 ** 6),
        additionalTokensRecipient: Keypair.generate().publicKey,
        accumulatorActivationDelaySeconds: 60 * 60,
        hasBidWall: true,
      })
      .rpc();
  });

  it("grows a pre-upgrade launch to the new size and sets the Meteora amount to 900,000 tokens", async function () {
    const original = await launchpadClient.getLaunch(launch);
    assert.isTrue(original.hasBidWall);

    await writePreUpgradeLaunch(this, launch);

    const preUpgradeAccount = await this.banksClient.getAccount(launch);
    assert.equal(preUpgradeAccount.data.length, PRE_UPGRADE_SIZE);
    const preUpgrade = await launchpadClient.getLaunch(launch);
    assert.equal(preUpgrade.dammV2LiquidityTokenAmount.toString(), "0");

    await launchpadClient.launchpad.methods
      .resizeLaunch()
      .accounts({ launch, payer: this.payer.publicKey })
      .rpc();

    const rent = await this.banksClient.getRent();
    const migratedRentMinimum = Number(
      rent.minimumBalance(BigInt(MIGRATED_SIZE)),
    );
    const resizedAccount = await this.banksClient.getAccount(launch);
    assert.equal(resizedAccount.data.length, MIGRATED_SIZE);
    assert.equal(resizedAccount.lamports, migratedRentMinimum);

    const resized = await launchpadClient.getLaunch(launch);
    assert.equal(resized.dammV2LiquidityTokenAmount.toString(), "900000000000");
    assert.isTrue(resized.hasBidWall);
    assert.deepEqual(snapshot(resized), snapshot(original));
  });

  it("leaves a launch that already has the new size unchanged", async function () {
    const accountBefore = await this.banksClient.getAccount(launch);
    assert.equal(accountBefore.data.length, MIGRATED_SIZE);

    await launchpadClient.launchpad.methods
      .resizeLaunch()
      .accounts({ launch, payer: this.payer.publicKey })
      .rpc();

    const accountAfter = await this.banksClient.getAccount(launch);
    assert.deepEqual(accountAfter.data, accountBefore.data);
    assert.equal(accountAfter.lamports, accountBefore.lamports);
  });

  it("rejects a 784-byte launch", async function () {
    const account = await this.banksClient.getAccount(launch);
    this.context.setAccount(launch, {
      ...account,
      data: account.data.slice(0, 784),
    });

    const callbacks = expectError(
      "RequireEqViolated",
      "resized a 784-byte launch",
    );

    await launchpadClient.launchpad.methods
      .resizeLaunch()
      .accounts({ launch, payer: this.payer.publicKey })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("completes a resized launch with 900,000 tokens in its Meteora pool", async function () {
    const raiseAmount = new BN(1_000 * 10 ** 6);
    const launchAuthority = Keypair.generate();
    const result = await initializeMintWithSeeds(
      this.banksClient,
      this.launchpad_v7,
      this.payer,
    );
    const resizedMint = result.tokenMint;
    const resizedLaunch = result.launch;

    await launchpadClient
      .initializeLaunchIx({
        tokenName: "META",
        tokenSymbol: "META",
        tokenUri: "https://example.com",
        minimumRaiseAmount: raiseAmount,
        secondsForLaunch: 60 * 60 * 24 * 4,
        baseMint: resizedMint,
        quoteMint: MAINNET_USDC,
        monthlySpendingLimitAmount: new BN(100 * 10 ** 6),
        monthlySpendingLimitMembers: [this.payer.publicKey],
        performancePackageGrantee: Keypair.generate().publicKey,
        performancePackageTokenAmount: new BN(5_000_000 * 10 ** 6),
        monthsUntilInsidersCanUnlock: 24,
        teamAddress: PublicKey.default,
        launchAuthority: launchAuthority.publicKey,
        hasBidWall: false,
      })
      .rpc();

    await launchpadClient
      .startLaunchIx({
        launch: resizedLaunch,
        launchAuthority: launchAuthority.publicKey,
      })
      .signers([launchAuthority])
      .rpc();

    await launchpadClient
      .fundIx({ launch: resizedLaunch, amount: raiseAmount })
      .rpc();

    await this.advanceBySeconds(60 * 60 * 24 * 5);

    await launchpadClient.closeLaunchIx({ launch: resizedLaunch }).rpc();

    await launchpadClient
      .setFundingRecordApprovalIx({
        launch: resizedLaunch,
        funder: this.payer.publicKey,
        launchAuthority: launchAuthority.publicKey,
        approvedAmount: raiseAmount,
      })
      .signers([launchAuthority])
      .rpc();

    await writePreUpgradeLaunch(this, resizedLaunch);

    await launchpadClient.launchpad.methods
      .resizeLaunch()
      .accounts({ launch: resizedLaunch, payer: this.payer.publicKey })
      .rpc();

    await completeLaunch(this, resizedLaunch, resizedMint, launchAuthority);

    const { tokenAVault } = getMeteoraPoolAddrs(resizedMint);
    const launchAccount = await launchpadClient.getLaunch(resizedLaunch);
    const poolTokenVault = await getAccount(this.banksClient, tokenAVault);

    assert.exists(launchAccount.state.complete);
    // The pool rounds its deposit, so it takes up to one token less than the amount.
    assert.isAtMost(Number(poolTokenVault.amount), 900_000 * 10 ** 6);
    assert.isAbove(Number(poolTokenVault.amount), 899_999 * 10 ** 6);
  });

  describe("on a launch that has not been resized", function () {
    let preUpgradeMint: PublicKey;
    let preUpgradeLaunch: PublicKey;
    let launchAuthority: Keypair;
    let additionalTokensRecipient: PublicKey;

    before(async function () {
      const result = await fundAndCloseLaunch(this, MINIMUM_RAISE);

      preUpgradeMint = result.mint;
      preUpgradeLaunch = result.launch;
      launchAuthority = result.launchAuthority;
      additionalTokensRecipient = result.additionalTokensRecipient;

      await launchpadClient
        .setFundingRecordApprovalIx({
          launch: preUpgradeLaunch,
          funder: this.payer.publicKey,
          launchAuthority: launchAuthority.publicKey,
          approvedAmount: MINIMUM_RAISE,
        })
        .signers([launchAuthority])
        .rpc();

      await completeLaunch(
        this,
        preUpgradeLaunch,
        preUpgradeMint,
        launchAuthority,
      );

      await writePreUpgradeLaunch(this, preUpgradeLaunch);
    });

    it("refuses start_launch", async function () {
      const callbacks = expectError(
        "AccountNotMigrated",
        "started a launch that has not been resized",
      );

      await launchpadClient
        .startLaunchIx({
          launch: preUpgradeLaunch,
          launchAuthority: launchAuthority.publicKey,
        })
        .signers([launchAuthority])
        .rpc()
        .then(callbacks[0], callbacks[1]);
    });

    it("refuses fund", async function () {
      const callbacks = expectError(
        "AccountNotMigrated",
        "funded a launch that has not been resized",
      );

      await launchpadClient
        .fundIx({ launch: preUpgradeLaunch, amount: new BN(100 * 10 ** 6) })
        .rpc()
        .then(callbacks[0], callbacks[1]);
    });

    it("refuses set_funding_record_approval", async function () {
      const callbacks = expectError(
        "AccountNotMigrated",
        "set an approval on a launch that has not been resized",
      );

      await launchpadClient
        .setFundingRecordApprovalIx({
          launch: preUpgradeLaunch,
          funder: this.payer.publicKey,
          launchAuthority: launchAuthority.publicKey,
          approvedAmount: MINIMUM_RAISE,
        })
        .signers([launchAuthority])
        .rpc()
        .then(callbacks[0], callbacks[1]);
    });

    it("refuses close_launch", async function () {
      const callbacks = expectError(
        "AccountNotMigrated",
        "closed a launch that has not been resized",
      );

      await launchpadClient
        .closeLaunchIx({ launch: preUpgradeLaunch })
        .rpc()
        .then(callbacks[0], callbacks[1]);
    });

    it("refuses extend_launch", async function () {
      const callbacks = expectError(
        "AccountNotMigrated",
        "extended a launch that has not been resized",
      );

      await launchpadClient
        .extendLaunchIx({
          launch: preUpgradeLaunch,
          durationSeconds: 60 * 60,
          admin: this.payer.publicKey,
        })
        .rpc()
        .then(callbacks[0], callbacks[1]);
    });

    it("refuses refund", async function () {
      const callbacks = expectError(
        "AccountNotMigrated",
        "refunded from a launch that has not been resized",
      );

      await launchpadClient
        .refundIx({ launch: preUpgradeLaunch })
        .rpc()
        .then(callbacks[0], callbacks[1]);
    });

    it("refuses claim", async function () {
      const callbacks = expectError(
        "AccountNotMigrated",
        "claimed from a launch that has not been resized",
      );

      await launchpadClient
        .claimIx(preUpgradeLaunch, preUpgradeMint)
        .rpc()
        .then(callbacks[0], callbacks[1]);
    });

    it("refuses claim_additional_token_allocation", async function () {
      const callbacks = expectError(
        "AccountNotMigrated",
        "claimed additional tokens from a launch that has not been resized",
      );

      await launchpadClient
        .claimAdditionalTokenAllocationIx({
          launch: preUpgradeLaunch,
          baseMint: preUpgradeMint,
          additionalTokensRecipient,
        })
        .rpc()
        .then(callbacks[0], callbacks[1]);
    });

    it("refuses initialize_performance_package", async function () {
      const callbacks = expectError(
        "AccountNotMigrated",
        "initialized a performance package for a launch that has not been resized",
      );

      await launchpadClient
        .initializePerformancePackageIx({
          launch: preUpgradeLaunch,
          baseMint: preUpgradeMint,
        })
        .rpc()
        .then(callbacks[0], callbacks[1]);
    });
  });

  describe("on a launch resized after it completed", function () {
    let completedMint: PublicKey;
    let completedLaunch: PublicKey;
    let additionalTokensRecipient: PublicKey;

    before(async function () {
      const result = await fundAndCloseLaunch(this, new BN(1_500 * 10 ** 6));

      completedMint = result.mint;
      completedLaunch = result.launch;
      additionalTokensRecipient = result.additionalTokensRecipient;

      await launchpadClient
        .setFundingRecordApprovalIx({
          launch: completedLaunch,
          funder: this.payer.publicKey,
          launchAuthority: result.launchAuthority.publicKey,
          approvedAmount: MINIMUM_RAISE,
        })
        .signers([result.launchAuthority])
        .rpc();

      await completeLaunch(
        this,
        completedLaunch,
        completedMint,
        result.launchAuthority,
      );

      await writePreUpgradeLaunch(this, completedLaunch);

      await launchpadClient.launchpad.methods
        .resizeLaunch()
        .accounts({ launch: completedLaunch, payer: this.payer.publicKey })
        .rpc();
    });

    it("claims the funder's tokens", async function () {
      await launchpadClient.claimIx(completedLaunch, completedMint).rpc();

      const funderBalance = await this.getTokenBalance(
        completedMint,
        this.payer.publicKey,
      );
      assert.equal(funderBalance, 10_000_000n * 1_000_000n);
    });

    it("refunds the funder's unapproved USDC", async function () {
      const usdcBefore = await this.getTokenBalance(
        MAINNET_USDC,
        this.payer.publicKey,
      );

      await launchpadClient.refundIx({ launch: completedLaunch }).rpc();

      const usdcAfter = await this.getTokenBalance(
        MAINNET_USDC,
        this.payer.publicKey,
      );
      assert.equal(usdcAfter - usdcBefore, 500n * 1_000_000n);
    });

    it("claims the additional token allocation", async function () {
      await launchpadClient
        .claimAdditionalTokenAllocationIx({
          launch: completedLaunch,
          baseMint: completedMint,
          additionalTokensRecipient,
        })
        .rpc();

      const recipientBalance = await this.getTokenBalance(
        completedMint,
        additionalTokensRecipient,
      );
      assert.equal(recipientBalance, 1_000n * 1_000_000n);
    });

    it("initializes the performance package", async function () {
      await launchpadClient
        .initializePerformancePackageIx({
          launch: completedLaunch,
          baseMint: completedMint,
        })
        .rpc();

      const performancePackageAddress =
        launchpadClient.getLaunchPerformancePackageAddress({
          launch: completedLaunch,
        });
      const performancePackage =
        await this.priceBasedPerformancePackage.getPerformancePackage(
          performancePackageAddress,
        );
      assert.equal(
        performancePackage.totalTokenAmount.toString(),
        new BN(5_000_000 * 10 ** 6).toString(),
      );
    });
  });

  describe("on a launch resized while refunding", function () {
    let refundingLaunch: PublicKey;

    before(async function () {
      const result = await fundAndCloseLaunch(this, new BN(600 * 10 ** 6));

      refundingLaunch = result.launch;

      await writePreUpgradeLaunch(this, refundingLaunch);

      await launchpadClient.launchpad.methods
        .resizeLaunch()
        .accounts({ launch: refundingLaunch, payer: this.payer.publicKey })
        .rpc();
    });

    it("refunds the funder in full", async function () {
      const usdcBefore = await this.getTokenBalance(
        MAINNET_USDC,
        this.payer.publicKey,
      );

      await launchpadClient.refundIx({ launch: refundingLaunch }).rpc();

      const usdcAfter = await this.getTokenBalance(
        MAINNET_USDC,
        this.payer.publicKey,
      );
      assert.equal(usdcAfter - usdcBefore, 600n * 1_000_000n);
    });
  });
}
