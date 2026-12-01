import {
  PublicKey,
  Keypair,
  SystemProgram,
  Transaction,
  Signer,
} from "@solana/web3.js";
import { assert } from "chai";
import {
  FutarchyClient,
  getLaunchAddr,
  getLaunchSignerAddr,
  getMetadataAddr,
  LaunchpadClient,
} from "@metadaoproject/programs";
import BN from "bn.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import * as token from "@solana/spl-token";
import {
  MAINNET_USDC,
  MPL_TOKEN_METADATA_PROGRAM_ID,
} from "@metadaoproject/programs";
import { initializeMintWithSeeds } from "../utils.js";
import { expectError } from "../../utils.js";

export default function suite() {
  let futarchyClient: FutarchyClient;
  let launchpadClient: LaunchpadClient;
  let META: PublicKey;
  let launch: PublicKey;
  let launchSigner: PublicKey;
  let launchAuthority: Signer;

  before(async function () {
    futarchyClient = this.futarchy;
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
    launchSigner = result.launchSigner;
    launchAuthority = new Keypair();
  });

  it("initializes a launch with valid parameters", async function () {
    const minRaise = new BN(1000_000000); // 1000 USDC
    const secondsForLaunch = 60 * 60 * 24 * 7; // 1 week
    const monthlySpend = new BN(100_000000);
    const recipientAddress = Keypair.generate().publicKey;
    const premineAmount = new BN(500_000_000);

    const [, pdaBump] = getLaunchAddr(launchpadClient.getProgramId(), META);
    const [, launchSignerPdaBump] = getLaunchSignerAddr(
      launchpadClient.getProgramId(),
      launch,
    );

    await launchpadClient
      .initializeLaunchIx({
        tokenName: "META",
        tokenSymbol: "META",
        tokenUri: "https://example.com",
        minimumRaiseAmount: minRaise,
        secondsForLaunch: secondsForLaunch,
        baseMint: META,
        quoteMint: MAINNET_USDC,
        monthlySpendingLimitAmount: monthlySpend, // 100 USDC burn
        monthlySpendingLimitMembers: [this.payer.publicKey],
        performancePackageGrantee: recipientAddress,
        performancePackageTokenAmount: premineAmount,
        monthsUntilInsidersCanUnlock: 18,
        teamAddress: PublicKey.default,
        launchAuthority: launchAuthority.publicKey,
        hasBidWall: true,
      })
      .rpc();

    const storedLaunch = await launchpadClient.fetchLaunch(launch);

    assert.equal(
      storedLaunch.minimumRaiseAmount.toString(),
      minRaise.toString(),
    );
    assert.ok(storedLaunch.launchAuthority.equals(launchAuthority.publicKey));
    assert.ok(storedLaunch.launchSigner.equals(launchSigner));
    assert.equal(storedLaunch.launchSignerPdaBump, launchSignerPdaBump);
    assert.ok(
      storedLaunch.launchQuoteVault.equals(
        token.getAssociatedTokenAddressSync(MAINNET_USDC, launchSigner, true),
      ),
    );
    assert.ok(
      storedLaunch.launchBaseVault.equals(
        token.getAssociatedTokenAddressSync(META, launchSigner, true),
      ),
    );
    assert.ok(storedLaunch.baseMint.equals(META));
    assert.equal(storedLaunch.pdaBump, pdaBump);
    assert.equal(storedLaunch.totalCommittedAmount.toString(), "0");
    assert.equal(storedLaunch.seqNum.toString(), "0");
    assert.exists(storedLaunch.state.initialized);
    assert.isNull(storedLaunch.unixTimestampStarted);
    assert.isNull(storedLaunch.dao);
    assert.equal(storedLaunch.accumulatorActivationDelaySeconds, 0);
    assert.isTrue(storedLaunch.hasBidWall);
  });

  it("fails when monthly spending limit members contains duplicates", async function () {
    const minRaise = new BN(1000_000000);
    const secondsForLaunch = 60 * 60 * 24 * 7;
    const monthlySpend = new BN(100_000000);
    const recipientAddress = Keypair.generate().publicKey;
    const premineAmount = new BN(500_000_000);

    try {
      await launchpadClient
        .initializeLaunchIx({
          tokenName: "META",
          tokenSymbol: "META",
          tokenUri: "https://example.com",
          minimumRaiseAmount: minRaise,
          secondsForLaunch: secondsForLaunch,
          baseMint: META,
          quoteMint: MAINNET_USDC,
          monthlySpendingLimitAmount: monthlySpend,
          monthlySpendingLimitMembers: [
            this.payer.publicKey,
            this.payer.publicKey,
          ],
          performancePackageGrantee: recipientAddress,
          performancePackageTokenAmount: premineAmount,
          monthsUntilInsidersCanUnlock: 18,
          teamAddress: PublicKey.default,
          launchAuthority: launchAuthority.publicKey,
          hasBidWall: false,
        })
        .rpc();
      assert.fail("Should have thrown error");
    } catch (e) {
      assert.include(e.message, "InvalidMonthlySpendingLimitMembers");
    }
  });

  it("fails when monthly spending limit members is empty", async function () {
    const minRaise = new BN(1000_000000);
    const secondsForLaunch = 60 * 60 * 24 * 7;
    const monthlySpend = new BN(100_000000);
    const recipientAddress = Keypair.generate().publicKey;
    const premineAmount = new BN(500_000_000);

    try {
      await launchpadClient
        .initializeLaunchIx({
          tokenName: "META",
          tokenSymbol: "META",
          tokenUri: "https://example.com",
          minimumRaiseAmount: minRaise,
          secondsForLaunch: secondsForLaunch,
          baseMint: META,
          quoteMint: MAINNET_USDC,
          monthlySpendingLimitAmount: monthlySpend,
          monthlySpendingLimitMembers: [],
          performancePackageGrantee: recipientAddress,
          performancePackageTokenAmount: premineAmount,
          monthsUntilInsidersCanUnlock: 18,
          teamAddress: PublicKey.default,
          launchAuthority: launchAuthority.publicKey,
          hasBidWall: false,
        })
        .rpc();
      assert.fail("Should have thrown error");
    } catch (e) {
      assert.include(e.message, "InvalidMonthlySpendingLimitMembers");
    }
  });

  it("rejects accumulator activation delay >= seconds_for_launch", async function () {
    const minRaise = new BN(1000_000000);
    const secondsForLaunch = 60 * 60 * 24 * 7;
    const monthlySpend = new BN(100_000000);
    const recipientAddress = Keypair.generate().publicKey;
    const premineAmount = new BN(500_000_000);

    try {
      await launchpadClient
        .initializeLaunchIx({
          tokenName: "META",
          tokenSymbol: "META",
          tokenUri: "https://example.com",
          minimumRaiseAmount: minRaise,
          secondsForLaunch: secondsForLaunch,
          baseMint: META,
          quoteMint: MAINNET_USDC,
          monthlySpendingLimitAmount: monthlySpend,
          monthlySpendingLimitMembers: [this.payer.publicKey],
          performancePackageGrantee: recipientAddress,
          performancePackageTokenAmount: premineAmount,
          monthsUntilInsidersCanUnlock: 18,
          teamAddress: PublicKey.default,
          launchAuthority: launchAuthority.publicKey,
          accumulatorActivationDelaySeconds: secondsForLaunch,
          hasBidWall: false,
        })
        .rpc();
      assert.fail("Expected initialize_launch to fail");
    } catch (e) {
      assert.include(e.message, "InvalidAccumulatorActivationDelaySeconds");
    }
  });

  it("fails when launch signer is faked", async function () {
    const minRaise = new BN(1000_000000); // 1000 USDC
    const secondsForLaunch = 60 * 60 * 24 * 7; // 1 week
    const fakeLaunchSigner = Keypair.generate();
    const monthlySpend = new BN(100_000000);
    const recipientAddress = Keypair.generate().publicKey;
    const premineAmount = new BN(500_000_000);

    const fakeSignerFrom = Keypair.generate();
    const fakeSignerFromPubkey = fakeSignerFrom.publicKey;

    META = await PublicKey.createWithSeed(
      fakeSignerFrom.publicKey,
      "fake-launch-signer",
      token.TOKEN_PROGRAM_ID,
    );

    const rent = await this.banksClient.getRent();

    const lamports = Number(await rent.minimumBalance(BigInt(token.MINT_SIZE)));

    const tx = new Transaction().add(
      SystemProgram.createAccountWithSeed({
        fromPubkey: this.payer.publicKey,
        newAccountPubkey: META,
        basePubkey: fakeSignerFromPubkey,
        seed: "fake-launch-signer",
        lamports: lamports,
        space: token.MINT_SIZE,
        programId: token.TOKEN_PROGRAM_ID,
      }),
      token.createInitializeMint2Instruction(
        META,
        6,
        fakeLaunchSigner.publicKey,
        null,
      ),
    );
    tx.recentBlockhash = (await this.banksClient.getLatestBlockhash())[0];
    tx.feePayer = this.payer.publicKey;
    tx.sign(this.payer, fakeSignerFrom);

    await this.banksClient.processTransaction(tx);

    const [tokenMetadata] = getMetadataAddr(META);

    try {
      await launchpadClient
        .initializeLaunchIx({
          tokenName: "META",
          tokenSymbol: "META",
          tokenUri: "https://example.com",
          minimumRaiseAmount: minRaise,
          secondsForLaunch: secondsForLaunch,
          baseMint: META,
          quoteMint: MAINNET_USDC,
          monthlySpendingLimitAmount: monthlySpend, // 100 USDC burn
          monthlySpendingLimitMembers: [this.payer.publicKey],
          performancePackageGrantee: recipientAddress,
          performancePackageTokenAmount: premineAmount,
          monthsUntilInsidersCanUnlock: 18,
          teamAddress: PublicKey.default,
          launchAuthority: launchAuthority.publicKey,
          hasBidWall: false,
        })
        .accountsPartial({
          launch,
          launchSigner: fakeLaunchSigner.publicKey,
          quoteVault: token.getAssociatedTokenAddressSync(
            MAINNET_USDC,
            fakeLaunchSigner.publicKey,
            true,
          ),
          baseVault: token.getAssociatedTokenAddressSync(
            META,
            fakeLaunchSigner.publicKey,
            true,
          ),
          launchAuthority: launchAuthority.publicKey,
          quoteMint: MAINNET_USDC,
          baseMint: META,
          tokenMetadata,
          tokenMetadataProgram: MPL_TOKEN_METADATA_PROGRAM_ID,
        })
        .preInstructions([
          token.createAssociatedTokenAccountIdempotentInstruction(
            this.payer.publicKey,
            getAssociatedTokenAddressSync(
              MAINNET_USDC,
              fakeLaunchSigner.publicKey,
              true,
            ),
            fakeLaunchSigner.publicKey,
            MAINNET_USDC,
          ),
        ])
        .remainingAccounts([
          {
            pubkey: fakeLaunchSigner.publicKey,
            isWritable: false,
            isSigner: true,
          },
        ])
        .signers([fakeLaunchSigner])
        .rpc();
      assert.fail("Should have thrown error");
    } catch (e) {
      assert.include(e.message, "ConstraintSeeds");
    }
  });

  describe("Meteora liquidity amount", function () {
    const tokenScale = new BN(10 ** 6);
    const performancePackageTokenAmount = new BN(1_000_000 * 10 ** 6);
    const additionalTokensAmount = new BN(100_000 * 10 ** 6);

    const initializeLaunch = (
      payer: PublicKey,
      meteoraArgs: { dammV2LiquidityTokenAmount?: BN },
    ) =>
      launchpadClient.initializeLaunchIx({
        tokenName: "META",
        tokenSymbol: "META",
        tokenUri: "https://example.com",
        minimumRaiseAmount: new BN(1_000 * 10 ** 6),
        secondsForLaunch: 60 * 60 * 24 * 7,
        baseMint: META,
        quoteMint: MAINNET_USDC,
        monthlySpendingLimitAmount: new BN(100 * 10 ** 6),
        monthlySpendingLimitMembers: [payer],
        performancePackageGrantee: Keypair.generate().publicKey,
        performancePackageTokenAmount,
        monthsUntilInsidersCanUnlock: 18,
        teamAddress: PublicKey.default,
        launchAuthority: launchAuthority.publicKey,
        additionalTokensAmount,
        additionalTokensRecipient: Keypair.generate().publicKey,
        hasBidWall: false,
        ...meteoraArgs,
      });

    it("stores 5,000,000 tokens and mints them to the launch vault", async function () {
      const dammV2LiquidityTokenAmount = new BN(5_000_000 * 10 ** 6);
      // 10,000,000 for buyers, 2,000,000 for the Futarchy pool and 5,000,000 for Meteora.
      const expectedVaultBalance = new BN(17_000_000 * 10 ** 6)
        .add(performancePackageTokenAmount)
        .add(additionalTokensAmount);

      await initializeLaunch(this.payer.publicKey, {
        dammV2LiquidityTokenAmount,
      }).rpc();

      const storedLaunch = await launchpadClient.getLaunch(launch);
      const vaultBalance = await this.getTokenBalance(META, launchSigner);

      assert.equal(
        storedLaunch.dammV2LiquidityTokenAmount.toString(),
        dammV2LiquidityTokenAmount.toString(),
      );
      assert.equal(vaultBalance.toString(), expectedVaultBalance.toString());
    });

    it("stores 0 and mints no Meteora tokens", async function () {
      // 10,000,000 for buyers and 2,000,000 for the Futarchy pool.
      const expectedVaultBalance = new BN(12_000_000 * 10 ** 6)
        .add(performancePackageTokenAmount)
        .add(additionalTokensAmount);

      await initializeLaunch(this.payer.publicKey, {
        dammV2LiquidityTokenAmount: new BN(0),
      }).rpc();

      const storedLaunch = await launchpadClient.getLaunch(launch);
      const vaultBalance = await this.getTokenBalance(META, launchSigner);

      assert.equal(storedLaunch.dammV2LiquidityTokenAmount.toString(), "0");
      assert.equal(vaultBalance.toString(), expectedVaultBalance.toString());
    });

    it("stores 900,000 tokens when the amount is left to the SDK default", async function () {
      await initializeLaunch(this.payer.publicKey, {}).rpc();

      const storedLaunch = await launchpadClient.getLaunch(launch);

      assert.equal(
        storedLaunch.dammV2LiquidityTokenAmount.toString(),
        (900_000 * 10 ** 6).toString(),
      );
    });

    it("rejects an amount that is not a whole number of tokens", async function () {
      const callbacks = expectError(
        "InvalidDammV2LiquidityTokenAmount",
        "initialized a launch with 1.5 Meteora tokens",
      );

      await initializeLaunch(this.payer.publicKey, {
        dammV2LiquidityTokenAmount: new BN(1_500_000),
      })
        .rpc()
        .then(callbacks[0], callbacks[1]);
    });

    it("rejects 4,295,048,017 tokens - larger than u128::MAX / MAX_SQRT_PRICE", async function () {
      const callbacks = expectError(
        "InvalidDammV2LiquidityTokenAmount",
        "initialized a launch with 4,295,048,017 Meteora tokens",
      );

      await initializeLaunch(this.payer.publicKey, {
        dammV2LiquidityTokenAmount: new BN(4_295_048_017).mul(tokenScale),
      })
        .rpc()
        .then(callbacks[0], callbacks[1]);
    });

    it("accepts 4,295,048,016 tokens - smaller than u128::MAX / MAX_SQRT_PRICE", async function () {
      const dammV2LiquidityTokenAmount = new BN(4_295_048_016).mul(tokenScale);

      await initializeLaunch(this.payer.publicKey, {
        dammV2LiquidityTokenAmount,
      }).rpc();

      const storedLaunch = await launchpadClient.getLaunch(launch);

      assert.equal(
        storedLaunch.dammV2LiquidityTokenAmount.toString(),
        dammV2LiquidityTokenAmount.toString(),
      );
    });
  });
}
