import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import BN from "bn.js";
import { assert } from "chai";
import { getMint } from "../../litesvm/index.js";
import { expectError } from "../../utils.js";
import {
  runUnlockCycle,
  setMockOracle,
  writeOldLayoutPackage,
} from "../utils.js";

const TOKEN_UNIT = 10 ** 6;
const TRANCHE_AMOUNT = 100 * TOKEN_UNIT;
const TOTAL_AMOUNT = 2 * TRANCHE_AMOUNT;
const ONE_HOUR = 60 * 60;
const ONE_DAY = 24 * ONE_HOUR;
const MAX_U64 = new BN(1).shln(64).subn(1);
const MAX_U128 = new BN(1).shln(128).subn(1);

export default function () {
  let tokenMint: PublicKey;
  let recipient: Keypair;
  let admin: Keypair;
  let oracleAccount: PublicKey;
  let performancePackage: PublicKey;

  beforeEach(async function () {
    recipient = Keypair.generate();
    admin = Keypair.generate();
    oracleAccount = Keypair.generate().publicKey;

    tokenMint = await this.createMint(this.payer.publicKey, 6);
    await this.mintTo(
      tokenMint,
      this.payer.publicKey,
      this.payer,
      2 * TOTAL_AMOUNT,
    );

    performancePackage = await this.setupBasicPerformancePackage({
      tokenMint,
      oracleAccount,
      recipient: recipient.publicKey,
    });
  });

  function storedPackage(ctx: Mocha.Context) {
    return ctx.priceBasedPerformancePackage.getPerformancePackage(
      performancePackage,
    );
  }

  function adminUnlockIx(ctx: Mocha.Context, price: BN) {
    return ctx.priceBasedPerformancePackage.adminUnlockIx({
      performancePackage,
      admin: admin.publicKey,
      price,
    });
  }

  async function adminUnlock(
    ctx: Mocha.Context,
    price: BN,
    expectedUnlockedAmount: number,
  ) {
    const packageBefore = await storedPackage(ctx);
    const vaultBalanceBefore = await ctx.getTokenBalance(
      tokenMint,
      performancePackage,
    );

    await adminUnlockIx(ctx, price).signers([admin]).rpc();

    const packageAfter = await storedPackage(ctx);
    assert.exists(packageAfter.state.locked);
    assert.isTrue(packageAfter.seqNum.eq(packageBefore.seqNum.addn(1)));
    assert.isTrue(
      packageAfter.alreadyUnlockedAmount.eq(
        packageBefore.alreadyUnlockedAmount.add(new BN(expectedUnlockedAmount)),
      ),
    );
    assert.deepEqual(
      packageAfter.withdrawalPolicy,
      packageBefore.withdrawalPolicy,
    );
    assert.equal(
      await ctx.getTokenBalance(tokenMint, performancePackage),
      vaultBalanceBefore,
    );

    return packageAfter;
  }

  async function expectAdminUnlockError(ctx: Mocha.Context, errorCode: string) {
    const accountBefore = await ctx.banksClient.getAccount(performancePackage);
    const callbacks = expectError(
      errorCode,
      "admin unlock unexpectedly succeeded",
    );

    await adminUnlockIx(ctx, new BN(2e12))
      .signers([admin])
      .rpc()
      .then(callbacks[0], callbacks[1]);

    assert.deepEqual(
      await ctx.banksClient.getAccount(performancePackage),
      accountBefore,
    );
  }

  for (const [price, expectedTrancheCount] of [
    [1e12 - 1, 0],
    [1e12, 1],
    [1.5e12, 1],
    [2e12, 2],
    [3e12, 2],
  ]) {
    it(`unlocks the same tranches as a TWAP of ${price}`, async function () {
      const expectedUnlockedAmount = expectedTrancheCount * TRANCHE_AMOUNT;
      const oraclePackageAddress = await this.setupBasicPerformancePackage({
        tokenMint,
        oracleAccount,
        recipient: recipient.publicKey,
      });
      await this.advanceBySeconds(1);

      // The oracle account does not exist until the TWAP cycle starts.
      const adminPackage = await adminUnlock(
        this,
        new BN(price),
        expectedUnlockedAmount,
      );
      await runUnlockCycle(this, {
        performancePackage: oraclePackageAddress,
        oracleAccount,
        recipient,
        twapPrice: BigInt(price),
      });
      const oraclePackage =
        await this.priceBasedPerformancePackage.getPerformancePackage(
          oraclePackageAddress,
        );

      assert.deepEqual(
        adminPackage.tranches.map((tranche) => tranche.isUnlocked),
        [expectedTrancheCount >= 1, expectedTrancheCount >= 2],
      );
      assert.deepEqual(adminPackage.tranches, oraclePackage.tranches);
      assert.deepEqual(adminPackage.state, oraclePackage.state);
      assert.isTrue(
        adminPackage.alreadyUnlockedAmount.eq(
          oraclePackage.alreadyUnlockedAmount,
        ),
      );
      assert.equal(adminPackage.seqNum.toNumber(), 1);
      assert.equal(oraclePackage.seqNum.toNumber(), 2);
    });
  }

  it("rejects early calls and allows the exact cliff", async function () {
    await expectAdminUnlockError(this, "UnlockTimestampNotReached");
    await this.advanceBySeconds(1);
    await adminUnlock(this, new BN(1e12), TRANCHE_AMOUNT);
  });

  it("handles zero thresholds and the full u128 price range", async function () {
    performancePackage = await this.setupBasicPerformancePackage({
      tokenMint,
      oracleAccount,
      recipient: recipient.publicKey,
      tranches: [new BN(0), MAX_U128].map((priceThreshold) => ({
        priceThreshold,
        tokenAmount: new BN(TRANCHE_AMOUNT),
      })),
    });
    await this.advanceBySeconds(1);
    await adminUnlock(this, new BN(0), TRANCHE_AMOUNT);
    await adminUnlock(this, MAX_U128.subn(1), 0);
    await adminUnlock(this, MAX_U128, TRANCHE_AMOUNT);
    assert.throws(() => adminUnlockIx(this, new BN(-1)), RangeError);
    assert.throws(() => adminUnlockIx(this, MAX_U128.addn(1)), RangeError);
  });

  for (const price of [0, 1e12]) {
    it(`ends an active cycle at ${price} and permits a fresh one`, async function () {
      await this.advanceBySeconds(1);
      await setMockOracle(this, oracleAccount, { aggregator: 1n });
      await this.priceBasedPerformancePackage
        .startUnlockIx({
          performancePackage,
          oracleAccount,
          recipient: recipient.publicKey,
        })
        .signers([recipient])
        .rpc();
      await adminUnlock(this, new BN(price), price === 0 ? 0 : TRANCHE_AMOUNT);

      const callbacks = expectError(
        "InvalidPerformancePackageState",
        "reused old observation",
      );
      await this.priceBasedPerformancePackage
        .completeUnlockIx({ performancePackage, oracleAccount })
        .rpc()
        .then(callbacks[0], callbacks[1]);

      await runUnlockCycle(this, {
        performancePackage,
        oracleAccount,
        recipient,
        twapPrice: BigInt(2e12),
      });

      const packageAfterCycle = await storedPackage(this);
      assert.equal(
        packageAfterCycle.alreadyUnlockedAmount.toNumber(),
        TOTAL_AMOUNT,
      );
      assert.equal(packageAfterCycle.seqNum.toNumber(), 4);
    });
  }

  it("counts only new unlocks after an oracle cycle and a partial withdrawal", async function () {
    await this.advanceBySeconds(1);
    await runUnlockCycle(this, {
      performancePackage,
      oracleAccount,
      recipient,
      twapPrice: BigInt(1e12),
    });
    await this.priceBasedPerformancePackage
      .withdrawTokensIx({
        performancePackage,
        oracleAccount,
        tokenMint,
        recipient: recipient.publicKey,
        amount: new BN(TRANCHE_AMOUNT / 2),
      })
      .signers([recipient])
      .rpc();
    await adminUnlock(this, new BN(2e12), TRANCHE_AMOUNT);
    await adminUnlock(this, new BN(2e12), 0);
    const packageAfterUnlock = await adminUnlock(this, new BN(1e12), 0);
    assert.isTrue(
      packageAfterUnlock.tranches.every((tranche) => tranche.isUnlocked),
    );
    assert.equal(
      packageAfterUnlock.alreadyUnlockedAmount.toNumber(),
      TOTAL_AMOUNT,
    );
    assert.equal(
      await this.getTokenBalance(tokenMint, recipient.publicKey),
      BigInt(TRANCHE_AMOUNT / 2),
    );
  });

  it("preserves shared withdrawal limits and pays only the outstanding balance on burn", async function () {
    const quoteMint = await this.createMint(this.payer.publicKey, 6);
    const dao = await this.setupBasicDaoWithLiquidity({
      baseMint: tokenMint,
      quoteMint,
    });
    const now = Number((await this.banksClient.getClock()).unixTimestamp);
    performancePackage = await this.setupBasicPerformancePackage({
      tokenMint,
      oracleAccount: dao,
      byteOffset: 9,
      recipient: recipient.publicKey,
      tranches: [
        [1e12, 50],
        [2e12, 50],
        [4e12, 100],
      ].map(([price, tokens]) => ({
        priceThreshold: new BN(price),
        tokenAmount: new BN(tokens * TOKEN_UNIT),
      })),
      limits: {
        endTimestamp: new BN(now + ONE_DAY),
        windowSeconds: ONE_HOUR,
        maxTokensPerWindow: new BN(75 * TOKEN_UNIT),
        maxQuotePerWindow: new BN(75 * TOKEN_UNIT),
        withdrawalMode: { both: {} },
      },
    });
    await this.advanceBySeconds(1);

    const withdrawTokens = (tokens: number) =>
      this.priceBasedPerformancePackage
        .withdrawTokensIx({
          performancePackage,
          oracleAccount: dao,
          tokenMint,
          recipient: recipient.publicKey,
          amount: new BN(tokens * TOKEN_UNIT),
        })
        .signers([recipient])
        .rpc();

    const withdrawViaSell = (tokens: number) =>
      this.priceBasedPerformancePackage
        .withdrawViaSellIx({
          performancePackage,
          dao,
          tokenMint,
          quoteMint,
          recipient: recipient.publicKey,
          amount: new BN(tokens * TOKEN_UNIT),
          minQuoteOut: new BN(1),
        })
        .signers([recipient])
        .rpc();

    await adminUnlock(this, new BN(1e12), 50 * TOKEN_UNIT);
    await withdrawTokens(25);
    await adminUnlock(this, new BN(2e12), 50 * TOKEN_UNIT);
    // Both routes use the pool's price of 1, even after the admin supplied 2.
    await withdrawViaSell(50);
    const { usage } = (await storedPackage(this)).withdrawalPolicy;
    assert.equal(usage.tokensUsed.toNumber(), 75 * TOKEN_UNIT);
    assert.equal(usage.quoteUsed.toNumber(), 75 * TOKEN_UNIT);

    const withdrawCallbacks = expectError(
      "TokenWindowLimitExceeded",
      "withdrew above cap",
    );
    await withdrawTokens(1).then(withdrawCallbacks[0], withdrawCallbacks[1]);

    const sellCallbacks = expectError(
      "TokenWindowLimitExceeded",
      "sold above cap",
    );
    await withdrawViaSell(1).then(sellCallbacks[0], sellCallbacks[1]);

    const mintBeforeBurn = await getMint(this.banksClient, tokenMint);
    await this.priceBasedPerformancePackage
      .burnPerformancePackageIx({
        performancePackage,
        tokenMint,
        recipient: recipient.publicKey,
      })
      .rpc();
    const mintAfterBurn = await getMint(this.banksClient, tokenMint);
    assert.equal(
      mintBeforeBurn.supply - mintAfterBurn.supply,
      BigInt(100 * TOKEN_UNIT),
    );
    // 25 withdrawn plus 25 paid at burn. The 50 sold never return.
    assert.equal(
      await this.getTokenBalance(tokenMint, recipient.publicKey),
      BigInt(50 * TOKEN_UNIT),
    );
    assert.isNull(await this.banksClient.getAccount(performancePackage));
  });

  it("requires the admin signature", async function () {
    await this.advanceBySeconds(1);
    const packageBefore = await storedPackage(this);
    const instruction = await adminUnlockIx(this, new BN(2e12)).instruction();
    const adminAccount = instruction.keys.find((key) =>
      key.pubkey.equals(admin.publicKey),
    );
    assert.isTrue(adminAccount.isSigner);
    adminAccount.isSigner = false;
    const transaction = new Transaction().add(instruction);
    transaction.recentBlockhash = this.context.lastBlockhash;
    transaction.sign(this.payer);
    const { result, meta } =
      await this.banksClient.tryProcessTransaction(transaction);
    assert.isNotNull(result);
    assert.include(meta.logMessages.join("\n"), "AccountNotSigner");
    assert.deepEqual(await storedPackage(this), packageBefore);
  });

  it("requires legacy packages to be resized", async function () {
    await this.advanceBySeconds(1);
    await writeOldLayoutPackage(this, performancePackage);
    await expectAdminUnlockError(this, "AccountNotMigrated");
    await this.priceBasedPerformancePackage
      .resizePerformancePackageIx({
        performancePackage,
        payer: this.payer.publicKey,
      })
      .rpc();
    await adminUnlock(this, new BN(2e12), TOTAL_AMOUNT);
  });

  it("rolls back tranche flags on over-allocation or arithmetic overflow", async function () {
    await this.advanceBySeconds(1);
    const packageAccount =
      await this.banksClient.getAccount(performancePackage);
    const originalPackage = await storedPackage(this);

    for (const overrides of [
      { totalTokenAmount: new BN(TRANCHE_AMOUNT) },
      { alreadyUnlockedAmount: MAX_U64 },
      {
        tranches: [
          { ...originalPackage.tranches[0], tokenAmount: MAX_U64 },
          originalPackage.tranches[1],
        ],
      },
      { seqNum: MAX_U64 },
    ]) {
      const encodedPackage =
        await this.priceBasedPerformancePackage.program.coder.accounts.encode(
          "performancePackage",
          { ...originalPackage, ...overrides },
        );
      const data = Buffer.alloc(packageAccount.data.length);
      encodedPackage.copy(data);
      this.context.setAccount(performancePackage, { ...packageAccount, data });
      await expectAdminUnlockError(this, "InvariantViolated");
    }
  });
}
