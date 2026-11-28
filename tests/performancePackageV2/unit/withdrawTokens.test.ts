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
      const now = Number((await this.banksClient.getClock()).unixTimestamp);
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
      assert.isNull(await this.banksClient.getAccount(recipientTokenAccount));

      const seqNumBefore = (await storedPackage()).seqNum.toNumber();
      const rentPayerBefore = await this.banksClient.getBalance(
        rentPayer.publicKey,
      );

      await withdrawTokensIx(40_000_000, { payer: rentPayer.publicKey })
        .signers([recipient, rentPayer])
        .rpc();

      assert.equal(
        await this.getTokenBalance(mint, recipient.publicKey),
        40_000_000n,
      );
      assert.equal((await this.getMint(mint)).supply, 40_000_000n);
      assert.equal(
        (
          await mintGovernorClient.fetchMintAuthority(mintAuthority)
        ).totalMinted.toString(),
        "40000000",
      );

      const stored = await storedPackage();
      assert.equal(stored.totalRewardsPaidOut.toString(), "40000000");
      assert.equal(
        stored.totalRewardsUnlocked.toString(),
        UNLOCKED_AMOUNT.toString(),
      );
      assert.equal(stored.seqNum.toNumber(), seqNumBefore + 1);

      const rent = await this.banksClient.getRent();
      assert.equal(
        rentPayerBefore -
          (await this.banksClient.getBalance(rentPayer.publicKey)),
        rent.minimumBalance(BigInt(ACCOUNT_SIZE)),
      );
    });

    it("mints the whole withdrawable balance, then rejects one atom more", async function () {
      await withdrawTokensIx(UNLOCKED_AMOUNT).signers([recipient]).rpc();

      assert.equal(
        await this.getTokenBalance(mint, recipient.publicKey),
        BigInt(UNLOCKED_AMOUNT),
      );
      assert.equal(
        (await storedPackage()).totalRewardsPaidOut.toString(),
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

      assert.equal(
        await this.getTokenBalance(mint, recipient.publicKey),
        BigInt(UNLOCKED_AMOUNT),
      );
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

      assert.isDefined((await storedPackage()).status.unlocking);
      assert.equal(
        await this.getTokenBalance(mint, recipient.publicKey),
        BigInt(UNLOCKED_AMOUNT),
      );
    });

    it("ignores the recipient's maximum quote value without limits", async function () {
      await withdrawTokensIx(UNLOCKED_AMOUNT, { maxQuoteValue: new BN(0) })
        .signers([recipient])
        .rpc();

      assert.equal(
        await this.getTokenBalance(mint, recipient.publicKey),
        BigInt(UNLOCKED_AMOUNT),
      );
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
      assert.equal(await this.getTokenBalance(mint, recipient.publicKey), 0n);

      await mintGovernorClient
        .addMintAuthorityIx({
          mintGovernor,
          admin: this.payer.publicKey,
          authorizedMinter: performancePackage,
          maxTotal: null,
        })
        .rpc();

      await withdrawTokensIx(UNLOCKED_AMOUNT).signers([recipient]).rpc();

      assert.equal(
        await this.getTokenBalance(mint, recipient.publicKey),
        BigInt(UNLOCKED_AMOUNT),
      );
    });
  });
}
