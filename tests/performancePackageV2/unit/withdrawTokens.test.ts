import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { ACCOUNT_SIZE, getAssociatedTokenAddressSync } from "@solana/spl-token";
import BN from "bn.js";
import { assert } from "chai";
import {
  MintGovernorClient,
  PerformancePackageV2Client,
} from "@metadaoproject/programs";
import { setupPerformancePackageV2, createThresholdReward } from "../utils.js";
import { expectError } from "../../utils.js";

const UNLOCKED_AMOUNT = 100_000_000;
const TOTAL_AMOUNT = 300_000_000;
const ONE_DAY = 24 * 60 * 60;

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
    });
  }

  function storedPackage() {
    return ppClient.fetchPerformancePackage(performancePackage);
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
      assert.equal(balanceAfterRejection, BigInt(UNLOCKED_AMOUNT));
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
}
