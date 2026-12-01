import { Keypair, PublicKey } from "@solana/web3.js";
import { assert } from "chai";
import { LaunchpadClient, MAINNET_USDC } from "@metadaoproject/programs";
import BN from "bn.js";
import { expectError } from "../../utils.js";
import { initializeMintWithSeeds, writePreUpgradeLaunch } from "../utils.js";

const PRE_UPGRADE_SIZE = 785;
const MIGRATED_SIZE = 793;

// Plain JSON view of a fetched launch so two snapshots can be deep-compared.
const snapshot = (launch: any) => JSON.parse(JSON.stringify(launch));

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
}
