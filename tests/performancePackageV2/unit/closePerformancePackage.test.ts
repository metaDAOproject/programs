import {
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import {
  ACCOUNT_SIZE,
  AuthorityType,
  TOKEN_PROGRAM_ID,
  createInitializeAccount3Instruction,
  createSetAuthorityInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import BN from "bn.js";
import { assert } from "chai";
import {
  MintGovernorClient,
  PerformancePackageV2Client,
} from "@metadaoproject/programs";
import { getAccount } from "../../litesvm/index.js";
import {
  createThresholdReward,
  runTwapUnlockCycle,
  setupPackageOnDao,
  setupPerformancePackageV2,
} from "../utils.js";
import { decodeCpiEvents, expectError } from "../../utils.js";

const UNLOCKED_AMOUNT = 100_000_000;
const TOTAL_AMOUNT = 300_000_000;
const ONE_DAY = 24 * 60 * 60;
// A TWAP of one quote atom per base atom, at the oracle's 1e12 scale.
const ONE_DOLLAR_TWAP = 10n ** 12n;

export default function suite() {
  let mintGovernorClient: MintGovernorClient;
  let ppClient: PerformancePackageV2Client;
  let recipient: Keypair;
  let admin: Keypair;
  let rentDestination: PublicKey;
  let performancePackage: PublicKey;
  let mint: PublicKey;
  let mintGovernor: PublicKey;
  let mintAuthority: PublicKey;

  before(async function () {
    mintGovernorClient = this.mintGovernor;
    ppClient = this.performancePackageV2;
  });

  // A Time-oracle package: one unlock makes 100 tokens withdrawable, and 200 more stay locked for a day.
  beforeEach(async function () {
    recipient = Keypair.generate();
    admin = Keypair.generate();
    rentDestination = Keypair.generate().publicKey;
    this.context.setAccount(admin.publicKey, {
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
  });

  function startUnlock() {
    return ppClient
      .startUnlockIx({ performancePackage, signer: recipient.publicKey })
      .signers([recipient])
      .rpc();
  }

  async function unlock() {
    await startUnlock();
    await ppClient.completeUnlockIx({ performancePackage }).rpc();
  }

  function withdraw(amount: number, dao?: PublicKey) {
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

  function removeMintAuthority(ctx: Mocha.Context) {
    return mintGovernorClient
      .removeMintAuthorityIx({
        mintGovernor,
        mintAuthority,
        admin: ctx.payer.publicKey,
        rentDestination: ctx.payer.publicKey,
      })
      .rpc();
  }

  function reclaimMintAuthority(ctx: Mocha.Context) {
    return mintGovernorClient.reclaimAuthorityIx({
      mintGovernor,
      mint,
      admin: ctx.payer.publicKey,
      newAuthority: ctx.payer.publicKey,
    });
  }

  function closeIx(
    overrides: {
      recipient?: PublicKey;
      recipientTokenAccount?: PublicKey;
    } = {},
  ) {
    return ppClient.closePerformancePackageIx({
      performancePackage,
      mint,
      mintGovernor,
      mintAuthority,
      recipient: overrides.recipient ?? recipient.publicKey,
      admin: admin.publicKey,
      rentDestination,
      recipientTokenAccount: overrides.recipientTokenAccount,
    });
  }

  // Sent through the banks client because it returns the inner instructions, which is where the closed event travels.
  async function closeAndReadEvent(ctx: Mocha.Context) {
    const tx = await closeIx().transaction();
    const [blockhash] = await ctx.banksClient.getLatestBlockhash();
    tx.recentBlockhash = blockhash;
    tx.feePayer = ctx.payer.publicKey;
    tx.sign(ctx.payer, admin);

    const meta = await ctx.banksClient.processTransaction(tx);
    const events = decodeCpiEvents(ppClient.program, meta);
    assert.equal(events.length, 1);
    assert.equal(events[0].name, "performancePackageClosedEvent");
    return events[0].data;
  }

  it("mints what the recipient has not withdrawn, then closes the package to the rent destination", async function () {
    await unlock();
    await withdraw(40_000_000);

    const stored = await ppClient.fetchPerformancePackage(performancePackage);
    const packageAccountBefore =
      await this.banksClient.getAccount(performancePackage);

    const closed = await closeAndReadEvent(this);

    const recipientBalance = await this.getTokenBalance(
      mint,
      recipient.publicKey,
    );
    const mintAccount = await this.getMint(mint);
    const storedMintAuthority =
      await mintGovernorClient.fetchMintAuthority(mintAuthority);
    assert.equal(recipientBalance, BigInt(UNLOCKED_AMOUNT));
    assert.equal(mintAccount.supply, BigInt(UNLOCKED_AMOUNT));
    assert.equal(
      storedMintAuthority.totalMinted.toString(),
      UNLOCKED_AMOUNT.toString(),
    );

    const packageAccountAfter =
      await this.banksClient.getAccount(performancePackage);
    const rentDestinationBalance =
      await this.banksClient.getBalance(rentDestination);
    assert.isNull(packageAccountAfter);
    assert.equal(rentDestinationBalance, BigInt(packageAccountBefore.lamports));

    assert.equal(closed.amountMinted.toString(), "60000000");
    assert.equal(closed.amountUnpaid.toString(), "0");
    assert.equal(
      closed.totalRewardsPaidOut.toString(),
      UNLOCKED_AMOUNT.toString(),
    );
    assert.equal(
      closed.common.performancePackageSeqNum.toNumber(),
      stored.seqNum.toNumber() + 1,
    );
  });

  it("mints everything owed when the window's token cap is full and the mode only allows selling", async function () {
    const clock = await this.banksClient.getClock();
    const now = Number(clock.unixTimestamp);
    const tokenCap = 40_000_000;
    const limits = {
      endTimestamp: new BN(now + 365 * ONE_DAY),
      windowSeconds: 30 * ONE_DAY,
      maxTokensPerWindow: new BN(tokenCap),
      maxQuotePerWindow: new BN(1_000_000_000_000),
      withdrawalMode: { both: {} },
    };
    let dao: PublicKey;
    ({ performancePackage, mint, mintGovernor, mintAuthority, dao } =
      await setupPackageOnDao(this, {
        recipient: recipient.publicKey,
        minDuration: 10,
        rewardFunction: createThresholdReward([
          {
            threshold: new BN(ONE_DOLLAR_TWAP.toString()),
            cumulativeAmount: new BN(UNLOCKED_AMOUNT),
          },
          {
            threshold: new BN((2n * ONE_DOLLAR_TWAP).toString()),
            cumulativeAmount: new BN(TOTAL_AMOUNT),
          },
        ]),
        withdrawalLimits: limits,
      }));
    await runTwapUnlockCycle(this, {
      performancePackage,
      dao,
      recipient,
      twap: ONE_DOLLAR_TWAP,
    });
    await withdraw(tokenCap, dao);

    // The new terms keep the window length, so the cap filled above stays full under the new mode.
    const pdaNonce = 1;
    const [changeRequest] = ppClient.getChangeRequestAddr(
      performancePackage,
      this.payer.publicKey,
      pdaNonce,
    );
    await ppClient
      .proposeChangeIx({
        performancePackage,
        pdaNonce,
        newUnlockTerms: {
          minUnlockTimestamp: new BN(0),
          limits: { ...limits, withdrawalMode: { sell: {} } },
        },
      })
      .rpc();
    await ppClient
      .executeChangeIx({
        performancePackage,
        changeRequest,
        executor: recipient.publicKey,
      })
      .signers([recipient])
      .rpc();

    const stored = await ppClient.fetchPerformancePackage(performancePackage);
    assert.isDefined(stored.withdrawalPolicy.limits.withdrawalMode.sell);
    assert.equal(
      stored.withdrawalPolicy.usage.tokensUsed.toString(),
      tokenCap.toString(),
    );

    const closed = await closeAndReadEvent(this);

    const recipientBalance = await this.getTokenBalance(
      mint,
      recipient.publicKey,
    );
    const mintAccount = await this.getMint(mint);
    const packageAccount =
      await this.banksClient.getAccount(performancePackage);
    assert.equal(recipientBalance, BigInt(UNLOCKED_AMOUNT));
    assert.equal(mintAccount.supply, BigInt(UNLOCKED_AMOUNT));
    assert.isNull(packageAccount);
    assert.equal(closed.amountMinted.toString(), "60000000");
    assert.equal(
      closed.totalRewardsPaidOut.toString(),
      UNLOCKED_AMOUNT.toString(),
    );
  });

  it("creates a missing recipient ATA at the admin's expense", async function () {
    await unlock();

    const recipientAta = getAssociatedTokenAddressSync(
      mint,
      recipient.publicKey,
    );
    const ataBeforeClose = await this.banksClient.getAccount(recipientAta);
    assert.isNull(ataBeforeClose);
    const adminBefore = await this.banksClient.getBalance(admin.publicKey);

    await closeIx().signers([admin]).rpc();

    const recipientBalance = await this.getTokenBalance(
      mint,
      recipient.publicKey,
    );
    assert.equal(recipientBalance, BigInt(UNLOCKED_AMOUNT));

    const rent = await this.banksClient.getRent();
    const adminAfter = await this.banksClient.getBalance(admin.publicKey);
    assert.equal(
      adminBefore - adminAfter,
      rent.minimumBalance(BigInt(ACCOUNT_SIZE)),
    );
  });

  it("closes without minting when nothing is owed and the mint authority was removed", async function () {
    await unlock();
    await withdraw(UNLOCKED_AMOUNT);
    await removeMintAuthority(this);
    const mintAuthorityAccount =
      await this.banksClient.getAccount(mintAuthority);
    assert.isNull(mintAuthorityAccount);

    const closed = await closeAndReadEvent(this);

    const packageAccount =
      await this.banksClient.getAccount(performancePackage);
    const mintAccount = await this.getMint(mint);
    const recipientBalance = await this.getTokenBalance(
      mint,
      recipient.publicKey,
    );
    assert.isNull(packageAccount);
    assert.equal(mintAccount.supply, BigInt(UNLOCKED_AMOUNT));
    assert.equal(recipientBalance, BigInt(UNLOCKED_AMOUNT));
    assert.equal(closed.amountMinted.toString(), "0");
    assert.equal(closed.amountUnpaid.toString(), "0");
    assert.equal(
      closed.totalRewardsPaidOut.toString(),
      UNLOCKED_AMOUNT.toString(),
    );
  });

  it("fails while tokens are owed and the mint authority is removed, then pays once it is restored", async function () {
    await unlock();
    await removeMintAuthority(this);

    const callbacks = expectError(
      "AccountNotInitialized",
      "closed a package without paying what it owed",
    );
    await closeIx().signers([admin]).rpc().then(callbacks[0], callbacks[1]);

    const stored = await ppClient.fetchPerformancePackage(performancePackage);
    assert.equal(
      stored.totalRewardsUnlocked.toString(),
      UNLOCKED_AMOUNT.toString(),
    );
    assert.equal(stored.totalRewardsPaidOut.toString(), "0");

    await mintGovernorClient
      .addMintAuthorityIx({
        mintGovernor,
        admin: this.payer.publicKey,
        authorizedMinter: performancePackage,
        maxTotal: null,
      })
      .rpc();

    await closeIx().signers([admin]).rpc();

    const recipientBalance = await this.getTokenBalance(
      mint,
      recipient.publicKey,
    );
    const packageAccount =
      await this.banksClient.getAccount(performancePackage);
    assert.equal(recipientBalance, BigInt(UNLOCKED_AMOUNT));
    assert.isNull(packageAccount);
  });

  it("closes without paying what is owed once the mint's authority has been given up", async function () {
    await unlock();
    await withdraw(40_000_000);
    await reclaimMintAuthority(this)
      .postInstructions([
        createSetAuthorityInstruction(
          mint,
          this.payer.publicKey,
          AuthorityType.MintTokens,
          null,
        ),
      ])
      .rpc();
    const mintBeforeClose = await this.getMint(mint);
    const packageAccountBefore =
      await this.banksClient.getAccount(performancePackage);
    assert.isNull(mintBeforeClose.mintAuthority);

    const closed = await closeAndReadEvent(this);

    const packageAccountAfter =
      await this.banksClient.getAccount(performancePackage);
    const rentDestinationBalance =
      await this.banksClient.getBalance(rentDestination);
    const mintAccount = await this.getMint(mint);
    const recipientBalance = await this.getTokenBalance(
      mint,
      recipient.publicKey,
    );
    assert.isNull(packageAccountAfter);
    assert.equal(rentDestinationBalance, BigInt(packageAccountBefore.lamports));
    assert.equal(mintAccount.supply, 40_000_000n);
    assert.equal(recipientBalance, 40_000_000n);
    assert.equal(closed.amountMinted.toString(), "0");
    assert.equal(closed.amountUnpaid.toString(), "60000000");
    assert.equal(closed.totalRewardsPaidOut.toString(), "40000000");
  });

  it("fails while tokens are owed and another key holds the mint's authority, then pays once the mint governor has it back", async function () {
    await unlock();
    await reclaimMintAuthority(this).rpc();

    // The token program refuses the mint governor as the mint's authority with error 0x4, "owner does not match".
    await closeIx()
      .signers([admin])
      .rpc()
      .then(
        () => assert.fail("closed a package without paying what it owed"),
        (e) => assert.include(e.message, "custom program error: 0x4"),
      );

    await mintGovernorClient
      .transferAuthorityToGovernorIx({
        mintGovernor,
        mint,
        currentAuthority: this.payer.publicKey,
      })
      .rpc();

    const closed = await closeAndReadEvent(this);

    const recipientBalance = await this.getTokenBalance(
      mint,
      recipient.publicKey,
    );
    const packageAccount =
      await this.banksClient.getAccount(performancePackage);
    assert.equal(recipientBalance, BigInt(UNLOCKED_AMOUNT));
    assert.isNull(packageAccount);
    assert.equal(closed.amountMinted.toString(), UNLOCKED_AMOUNT.toString());
    assert.equal(closed.amountUnpaid.toString(), "0");
  });

  it("pays into a token account created in the close transaction when the recipient has handed their ATA to another key", async function () {
    await unlock();

    const recipientAta = await this.createTokenAccount(
      mint,
      recipient.publicKey,
    );
    const handoverTx = new Transaction().add(
      createSetAuthorityInstruction(
        recipientAta,
        recipient.publicKey,
        AuthorityType.AccountOwner,
        Keypair.generate().publicKey,
      ),
    );
    const [blockhash] = await this.banksClient.getLatestBlockhash();
    handoverTx.recentBlockhash = blockhash;
    handoverTx.feePayer = this.payer.publicKey;
    handoverTx.sign(this.payer, recipient);
    await this.banksClient.processTransaction(handoverTx);

    const callbacks = expectError(
      "ConstraintTokenOwner",
      "paid into an ATA the recipient no longer owns",
    );
    await closeIx({ recipientTokenAccount: recipientAta })
      .signers([admin])
      .rpc()
      .then(callbacks[0], callbacks[1]);

    const freshAccount = Keypair.generate();
    const rent = await this.banksClient.getRent();
    await closeIx({ recipientTokenAccount: freshAccount.publicKey })
      .preInstructions([
        SystemProgram.createAccount({
          fromPubkey: admin.publicKey,
          newAccountPubkey: freshAccount.publicKey,
          space: ACCOUNT_SIZE,
          lamports: Number(rent.minimumBalance(BigInt(ACCOUNT_SIZE))),
          programId: TOKEN_PROGRAM_ID,
        }),
        createInitializeAccount3Instruction(
          freshAccount.publicKey,
          mint,
          recipient.publicKey,
        ),
      ])
      .signers([admin, freshAccount])
      .rpc();

    const freshTokenAccount = await getAccount(
      this.banksClient,
      freshAccount.publicKey,
    );
    const handedOverAta = await getAccount(this.banksClient, recipientAta);
    const packageAccount =
      await this.banksClient.getAccount(performancePackage);
    assert.equal(freshTokenAccount.amount, BigInt(UNLOCKED_AMOUNT));
    assert.equal(handedOverAta.amount, 0n);
    assert.isNull(packageAccount);
  });

  it("rejects a recipient other than the package's", async function () {
    await unlock();

    const callbacks = expectError(
      "ConstraintHasOne",
      "paid someone other than the package's recipient",
    );
    await closeIx({ recipient: Keypair.generate().publicKey })
      .signers([admin])
      .rpc()
      .then(callbacks[0], callbacks[1]);

    const packageAccount =
      await this.banksClient.getAccount(performancePackage);
    assert.isNotNull(packageAccount);
  });

  it("fails while the package is unlocking", async function () {
    await unlock();
    await startUnlock();

    const callbacks = expectError(
      "NotLocked",
      "closed a package in the middle of an unlock",
    );
    await closeIx().signers([admin]).rpc().then(callbacks[0], callbacks[1]);

    const packageAccount =
      await this.banksClient.getAccount(performancePackage);
    const recipientBalance = await this.getTokenBalance(
      mint,
      recipient.publicKey,
    );
    assert.isNotNull(packageAccount);
    assert.equal(recipientBalance, 0n);
  });
}
