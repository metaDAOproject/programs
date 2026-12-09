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
  createThresholdReward,
  createFutarchyTwapOracle,
  writeOldLayoutChangeRequest,
} from "../utils.js";
import { expectError } from "../../utils.js";

const OLD_SIZE = 458;
const NEW_SIZE = 497;

// Plain JSON view of a fetched request so two snapshots can be deep-compared.
const snapshot = (changeRequest: any) =>
  JSON.parse(JSON.stringify(changeRequest));

export default function suite() {
  let mintGovernorClient: MintGovernorClient;
  let ppClient: PerformancePackageV2Client;
  let rentPayer: Keypair;
  let performancePackage: PublicKey;
  let mintGovernor: PublicKey;
  let changeRequest: PublicKey;

  before(async function () {
    mintGovernorClient = this.mintGovernor;
    ppClient = this.performancePackageV2;
  });

  beforeEach(async function () {
    rentPayer = Keypair.generate();
    this.context.setAccount(rentPayer.publicKey, {
      executable: false,
      owner: SystemProgram.programId,
      lamports: 1_000_000_000,
      data: Buffer.alloc(0),
    });

    ({ performancePackage, mintGovernor } = await setupPerformancePackageV2(
      this.banksClient,
      mintGovernorClient,
      ppClient,
      this.payer,
      { rewardFunction: createCliffLinearReward() },
    ));

    // Every optional change is set at its largest, so the 0.7.0 encoding fills all 458 bytes.
    const pdaNonce = 1;
    await ppClient
      .proposeChangeIx({
        performancePackage,
        pdaNonce,
        newRecipient: Keypair.generate().publicKey,
        newOracleReader: createFutarchyTwapOracle({
          amm: Keypair.generate().publicKey,
        }),
        newRewardFunction: createThresholdReward(
          Array.from({ length: 10 }, (_, i) => ({
            threshold: new BN(i + 1),
            cumulativeAmount: new BN((i + 1) * 100_000_000),
          })),
        ),
      })
      .rpc();
    [changeRequest] = ppClient.getChangeRequestAddr(
      performancePackage,
      this.payer.publicKey,
      pdaNonce,
    );
  });

  it("migrates a request from the 0.7.0 layout", async function () {
    const before = await ppClient.fetchChangeRequest(changeRequest);

    await writeOldLayoutChangeRequest(this, changeRequest);
    const old = await this.banksClient.getAccount(changeRequest);
    assert.equal(old.data.length, OLD_SIZE);

    const rent = await this.banksClient.getRent();
    const rentPayerBefore = await this.banksClient.getBalance(
      rentPayer.publicKey,
    );

    await ppClient
      .resizeChangeRequestIx({ changeRequest, payer: rentPayer.publicKey })
      .signers([rentPayer])
      .rpc();

    const resized = await this.banksClient.getAccount(changeRequest);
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

    const after = await ppClient.fetchChangeRequest(changeRequest);
    assert.isNull(after.newUnlockTerms);
    assert.deepEqual(snapshot(after), snapshot(before));
  });

  it("is a no-op on a request that is already resized", async function () {
    await writeOldLayoutChangeRequest(this, changeRequest);
    await ppClient.resizeChangeRequestIx({ changeRequest }).rpc();

    // Unlock terms only exist in the current layout, so migrating a second time would erase them.
    const resized = await this.banksClient.getAccount(changeRequest);
    const request = await ppClient.fetchChangeRequest(changeRequest);
    const withUnlockTerms = await ppClient.program.coder.accounts.encode(
      "changeRequest",
      {
        ...request,
        newUnlockTerms: { minUnlockTimestamp: new BN(1), limits: null },
      },
    );
    const data = Buffer.alloc(NEW_SIZE);
    withUnlockTerms.copy(data);
    this.context.setAccount(changeRequest, { ...resized, data });

    const before = await this.banksClient.getAccount(changeRequest);
    const rentPayerBefore = await this.banksClient.getBalance(
      rentPayer.publicKey,
    );

    await ppClient
      .resizeChangeRequestIx({ changeRequest, payer: rentPayer.publicKey })
      .signers([rentPayer])
      .rpc();

    const after = await this.banksClient.getAccount(changeRequest);
    assert.equal(after.data.length, NEW_SIZE);
    assert.deepEqual(after.data, before.data);
    assert.equal(after.lamports, before.lamports);
    const rentPayerAfter = await this.banksClient.getBalance(
      rentPayer.publicKey,
    );
    const requestAfter = await ppClient.fetchChangeRequest(changeRequest);
    assert.equal(rentPayerAfter, rentPayerBefore);
    assert.equal(
      requestAfter.newUnlockTerms.minUnlockTimestamp.toString(),
      "1",
    );
  });

  it("rejects an account owned by another program", async function () {
    const callbacks = expectError(
      "AccountOwnedByWrongProgram",
      "resized an account owned by another program",
    );

    await ppClient
      .resizeChangeRequestIx({ changeRequest: mintGovernor })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a package passed as a change request", async function () {
    const callbacks = expectError(
      "AccountDiscriminatorMismatch",
      "resized a performance package",
    );

    await ppClient
      .resizeChangeRequestIx({ changeRequest: performancePackage })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("rejects a request whose size is neither the old nor the current layout", async function () {
    const account = await this.banksClient.getAccount(changeRequest);
    this.context.setAccount(changeRequest, {
      ...account,
      data: account.data.slice(0, 480),
    });

    const callbacks = expectError(
      "AccountDidNotDeserialize",
      "resized a request of unknown size",
    );

    await ppClient
      .resizeChangeRequestIx({ changeRequest })
      .rpc()
      .then(callbacks[0], callbacks[1]);
  });

  it("gates execute_change until the request is resized", async function () {
    // A request that fills all 458 bytes fails Anchor's decode before the gate runs, so this one changes only the recipient.
    const newRecipient = Keypair.generate().publicKey;
    const pdaNonce = 2;
    await ppClient
      .proposeChangeIx({ performancePackage, pdaNonce, newRecipient })
      .rpc();
    const [recipientChange] = ppClient.getChangeRequestAddr(
      performancePackage,
      this.payer.publicKey,
      pdaNonce,
    );
    await writeOldLayoutChangeRequest(this, recipientChange);
    const old = await this.banksClient.getAccount(recipientChange);
    assert.equal(old.data.length, OLD_SIZE);

    const executeChangeIx = () =>
      ppClient.executeChangeIx({
        performancePackage,
        changeRequest: recipientChange,
      });

    const callbacks = expectError(
      "AccountNotMigrated",
      "executed a request that was not resized",
    );
    await executeChangeIx().rpc().then(callbacks[0], callbacks[1]);

    await ppClient
      .resizeChangeRequestIx({ changeRequest: recipientChange })
      .rpc();

    await executeChangeIx().rpc();

    const after = await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(after.recipient.toBase58(), newRecipient.toBase58());
    const recipientChangeAccount =
      await this.banksClient.getAccount(recipientChange);
    assert.isNull(recipientChangeAccount);
  });
}
