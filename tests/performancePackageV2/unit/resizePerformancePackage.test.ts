import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import BN from "bn.js";
import { assert } from "chai";
import {
  MintGovernorClient,
  PerformancePackageV2Client,
} from "@metadaoproject/programs";
import {
  setupPerformancePackageV2,
  createCliffLinearReward,
  writeOldLayoutPackage,
} from "../utils.js";
import { expectError } from "../../utils.js";

const OLD_SIZE = 564;
const NEW_SIZE = 634;

// Plain JSON view of a fetched package so two snapshots can be deep-compared.
const snapshot = (performancePackage: any) =>
  JSON.parse(JSON.stringify(performancePackage));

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
          rewardFunction: createCliffLinearReward({
            cliffValue: new BN(now),
            endValue: new BN(now + 1000),
            cliffAmount: new BN(100_000_000),
            totalAmount: new BN(1_000_000_000),
          }),
        },
      ));
  });

  // Unlocks the package's full 1,000 tokens.
  async function unlockEverything(ctx: Mocha.Context) {
    await ppClient
      .startUnlockIx({ performancePackage, signer: recipient.publicKey })
      .signers([recipient])
      .rpc();
    await ctx.advanceBySeconds(1000);
    await ppClient.completeUnlockIx({ performancePackage }).rpc();
  }

  function withdrawEverythingIx() {
    return ppClient.withdrawTokensIx({
      performancePackage,
      mint,
      mintGovernor,
      mintAuthority,
      recipient: recipient.publicKey,
      amount: new BN(1_000_000_000),
    });
  }

  it("migrates a package from the 0.7.0 layout", async function () {
    // 0.7.0 minted every token as it unlocked, so a package from then has all of them paid out.
    await unlockEverything(this);
    await withdrawEverythingIx().signers([recipient]).rpc();
    const before = await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(before.totalRewardsPaidOut.toString(), "1000000000");

    await writeOldLayoutPackage(this, performancePackage);
    const old = await this.banksClient.getAccount(performancePackage);
    assert.equal(old.data.length, OLD_SIZE);

    const rent = await this.banksClient.getRent();
    const rentPayerBefore = await this.banksClient.getBalance(
      rentPayer.publicKey,
    );

    await ppClient
      .resizePerformancePackageIx({
        performancePackage,
        payer: rentPayer.publicKey,
      })
      .signers([rentPayer])
      .rpc();

    const resized = await this.banksClient.getAccount(performancePackage);
    assert.equal(resized.data.length, NEW_SIZE);
    assert.equal(
      BigInt(resized.lamports),
      rent.minimumBalance(BigInt(NEW_SIZE)),
    );
    const rentPayerAfter = await this.banksClient.getBalance(
      rentPayer.publicKey,
    );
    assert.equal(
      rentPayerBefore - rentPayerAfter,
      rent.minimumBalance(BigInt(NEW_SIZE)) -
        rent.minimumBalance(BigInt(OLD_SIZE)),
    );

    const after = await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(after.totalRewardsUnlocked.toString(), "1000000000");
    assert.isNull(after.withdrawalPolicy);
    assert.deepEqual(
      { ...snapshot(after), totalRewardsUnlocked: null },
      { ...snapshot(before), totalRewardsUnlocked: null },
    );
  });

  it("is a no-op on a package that is already resized", async function () {
    await writeOldLayoutPackage(this, performancePackage);
    await ppClient.resizePerformancePackageIx({ performancePackage }).rpc();

    // The unlock leaves counters that migrating a second time would overwrite.
    await unlockEverything(this);

    const before = await this.banksClient.getAccount(performancePackage);
    const rentPayerBefore = await this.banksClient.getBalance(
      rentPayer.publicKey,
    );

    await ppClient
      .resizePerformancePackageIx({
        performancePackage,
        payer: rentPayer.publicKey,
      })
      .signers([rentPayer])
      .rpc();

    const after = await this.banksClient.getAccount(performancePackage);
    assert.equal(after.data.length, NEW_SIZE);
    assert.deepEqual(after.data, before.data);
    assert.equal(after.lamports, before.lamports);
    const rentPayerAfter = await this.banksClient.getBalance(
      rentPayer.publicKey,
    );
    assert.equal(rentPayerAfter, rentPayerBefore);
  });

  it("rejects an account owned by another program", async function () {
    const callbacks = expectError(
      "AccountOwnedByWrongProgram",
      "resized an account owned by another program",
    );

    await ppClient
      .resizePerformancePackageIx({ performancePackage: mintGovernor })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a change request passed as a package", async function () {
    const pdaNonce = 1;
    await ppClient
      .proposeChangeIx({
        performancePackage,
        pdaNonce,
        newRecipient: Keypair.generate().publicKey,
      })
      .rpc();
    const [changeRequest] = ppClient.getChangeRequestAddr(
      performancePackage,
      this.payer.publicKey,
      pdaNonce,
    );

    const callbacks = expectError(
      "AccountDiscriminatorMismatch",
      "resized a change request",
    );

    await ppClient
      .resizePerformancePackageIx({ performancePackage: changeRequest })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a package whose size is neither the old nor the current layout", async function () {
    const account = await this.banksClient.getAccount(performancePackage);
    this.context.setAccount(performancePackage, {
      ...account,
      data: account.data.slice(0, 600),
    });

    const callbacks = expectError(
      "AccountDidNotDeserialize",
      "resized a package of unknown size",
    );

    await ppClient
      .resizePerformancePackageIx({ performancePackage })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  // Runs the instruction on a 564-byte package, expects AccountNotMigrated, then resizes the package and runs it again.
  // `afterResize` runs between the resize and the second attempt.
  async function assertGatedUntilResized(
    ctx: Mocha.Context,
    buildIx: () => any,
    signers: Keypair[] = [],
    afterResize: () => Promise<void> = async () => {},
  ) {
    await writeOldLayoutPackage(ctx, performancePackage);

    const callbacks = expectError(
      "AccountNotMigrated",
      "ran an instruction on a package that was not resized",
    );
    await buildIx().signers(signers).rpc().then(callbacks[0], callbacks[1]);

    await ppClient.resizePerformancePackageIx({ performancePackage }).rpc();
    await afterResize();

    await buildIx().signers(signers).rpc();
  }

  it("gates start_unlock until the package is resized", async function () {
    await assertGatedUntilResized(
      this,
      () =>
        ppClient.startUnlockIx({
          performancePackage,
          signer: recipient.publicKey,
        }),
      [recipient],
    );

    const after = await ppClient.fetchPerformancePackage(performancePackage);
    assert.isDefined(after.status.unlocking);
  });

  it("gates complete_unlock until the package is resized", async function () {
    await ppClient
      .startUnlockIx({ performancePackage, signer: recipient.publicKey })
      .signers([recipient])
      .rpc();
    await this.advanceBySeconds(1000);

    await assertGatedUntilResized(this, () =>
      ppClient.completeUnlockIx({ performancePackage }),
    );

    const after = await ppClient.fetchPerformancePackage(performancePackage);
    assert.isDefined(after.status.locked);
    assert.equal(after.totalRewardsUnlocked.toString(), "1000000000");
  });

  it("gates withdraw_tokens until the package is resized", async function () {
    await assertGatedUntilResized(
      this,
      withdrawEverythingIx,
      [recipient],
      // A resized package starts with nothing withdrawable, so the second attempt needs an unlock first.
      () => unlockEverything(this),
    );

    const after = await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(after.totalRewardsPaidOut.toString(), "1000000000");
  });

  it("gates change_authority until the package is resized", async function () {
    const newAuthority = Keypair.generate().publicKey;

    await assertGatedUntilResized(this, () =>
      ppClient.changeAuthorityIx({ performancePackage, newAuthority }),
    );

    const after = await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(after.authority.toBase58(), newAuthority.toBase58());
  });

  it("gates propose_change until the package is resized", async function () {
    const newRecipient = Keypair.generate().publicKey;
    const pdaNonce = 1;

    await assertGatedUntilResized(this, () =>
      ppClient.proposeChangeIx({ performancePackage, pdaNonce, newRecipient }),
    );

    const [changeRequest] = ppClient.getChangeRequestAddr(
      performancePackage,
      this.payer.publicKey,
      pdaNonce,
    );
    const stored = await ppClient.fetchChangeRequest(changeRequest);
    assert.equal(stored.newRecipient.toBase58(), newRecipient.toBase58());
  });

  it("gates execute_change until the package is resized", async function () {
    const newRecipient = Keypair.generate().publicKey;
    const pdaNonce = 1;
    await ppClient
      .proposeChangeIx({ performancePackage, pdaNonce, newRecipient })
      .rpc();
    const [changeRequest] = ppClient.getChangeRequestAddr(
      performancePackage,
      this.payer.publicKey,
      pdaNonce,
    );

    await assertGatedUntilResized(
      this,
      () =>
        ppClient.executeChangeIx({
          performancePackage,
          changeRequest,
          executor: recipient.publicKey,
        }),
      [recipient],
    );

    const after = await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(after.recipient.toBase58(), newRecipient.toBase58());
    const changeRequestAccount =
      await this.banksClient.getAccount(changeRequest);
    assert.isNull(changeRequestAccount);
  });

  it("gates close_performance_package until the package is resized", async function () {
    await assertGatedUntilResized(this, () =>
      ppClient.closePerformancePackageIx({
        performancePackage,
        mint,
        mintGovernor,
        mintAuthority,
        recipient: recipient.publicKey,
      }),
    );

    const packageAccount =
      await this.banksClient.getAccount(performancePackage);
    assert.isNull(packageAccount);
  });
}
