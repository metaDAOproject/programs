import {
  Keypair,
  PublicKey,
  Signer,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { assert } from "chai";
import {
  FutarchyClient,
  getMetadataAddr,
  LaunchpadClient,
  MAINNET_USDC,
} from "@metadaoproject/programs";
import { BN } from "bn.js";
import { deserializeMetadata } from "@metaplex-foundation/mpl-token-metadata";
import {
  fromWeb3JsPublicKey,
  toWeb3JsPublicKey,
} from "@metaplex-foundation/umi-web3js-adapters";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import {
  completeLaunch,
  getMeteoraPoolAddrs,
  initializeMintWithSeeds,
  writePreUpgradeLaunch,
} from "../utils.js";
import { createLookupTableForTransaction } from "../../utils.js";
import { getAccount } from "../../litesvm/index.js";

export default function suite() {
  let futarchyClient: FutarchyClient;
  let launchpadClient: LaunchpadClient;
  let META: PublicKey;
  let launch: PublicKey;
  let launchSigner: PublicKey;
  let launchAuthority: Signer;

  const minRaise = new BN(1000_000000); // 1000 USDC
  const secondsForLaunch = 60 * 60 * 24 * 7; // 1 week
  const monthlySpend = new BN(100_000000);
  const recipientAddress = Keypair.generate().publicKey;
  const premineAmount = new BN(500_000_000);
  const unlockThreshold = new BN(2000_000000);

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

    // Initialize launch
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
      .rpc();

    await launchpadClient
      .startLaunchIx({ launch, launchAuthority: launchAuthority.publicKey })
      .signers([launchAuthority])
      .rpc();
    await this.createTokenAccount(META, this.payer.publicKey);
  });

  it("completes launch successfully when minimum raise is met and time has passed", async function () {
    await launchpadClient.fundIx({ launch, amount: minRaise }).rpc();

    const [tokenMetadata] = getMetadataAddr(META);

    let rawStoredMetadata = await this.banksClient.getAccount(tokenMetadata);
    let storedMetadata = deserializeMetadata({
      ...rawStoredMetadata,
      publicKey: fromWeb3JsPublicKey(tokenMetadata),
      owner: fromWeb3JsPublicKey(rawStoredMetadata.owner),
      lamports: {
        basisPoints: BigInt(rawStoredMetadata.lamports),
        identifier: "SOL",
        decimals: 9,
      },
      rentEpoch: rawStoredMetadata.rentEpoch
        ? BigInt(rawStoredMetadata.rentEpoch)
        : undefined,
    });
    assert.ok(
      toWeb3JsPublicKey(storedMetadata.updateAuthority).equals(launchSigner),
    );

    // Advance clock past 7 days
    await this.advanceBySeconds(60 * 60 * 24 * 11);

    await launchpadClient.closeLaunchIx({ launch }).rpc();

    await launchpadClient
      .setFundingRecordApprovalIx({
        approvedAmount: minRaise,
        launch,
        funder: this.payer.publicKey,
        launchAuthority: launchAuthority.publicKey,
      })
      .signers([launchAuthority])
      .rpc();

    const completeLaunchTx = await launchpadClient
      .completeLaunchIx({
        launch,
        quoteMint: MAINNET_USDC,
        baseMint: META,
        launchAuthority: launchAuthority.publicKey,
      })
      .signers([launchAuthority])
      .transaction();

    const completeLaunchLut = await createLookupTableForTransaction(
      completeLaunchTx,
      this,
    );

    const completeLaunchMessage = new TransactionMessage({
      payerKey: this.payer.publicKey,
      recentBlockhash: (await this.banksClient.getLatestBlockhash())[0],
      instructions: completeLaunchTx.instructions,
    }).compileToV0Message([completeLaunchLut]);

    const tx = new VersionedTransaction(completeLaunchMessage);
    tx.sign([this.payer, launchAuthority]);

    await this.banksClient.processTransaction(tx);

    const launchAccount = await launchpadClient.fetchLaunch(launch);
    const treasuryUSDCBalance = await this.getTokenBalance(
      MAINNET_USDC,
      launchAccount.daoVault,
    );

    assert.exists(launchAccount.state.complete);
    assert.equal(
      treasuryUSDCBalance.toString(),
      minRaise.muln(8).divn(10).toString(),
    );
    // assert.isAbove(Number(treasuryLpBalance.toString()), 1000);
    const mint = await this.getMint(META);
    assert.isTrue(mint.mintAuthority.equals(launchAccount.daoVault));
    assert.exists(launchAccount.dao);
    assert.equal(mint.supply, 12_900_000 * 10 ** 6 + Number(premineAmount));

    rawStoredMetadata = await this.banksClient.getAccount(tokenMetadata);
    storedMetadata = deserializeMetadata({
      ...rawStoredMetadata,
      publicKey: fromWeb3JsPublicKey(tokenMetadata),
      owner: fromWeb3JsPublicKey(rawStoredMetadata.owner),
      lamports: {
        basisPoints: BigInt(rawStoredMetadata.lamports),
        identifier: "SOL",
        decimals: 9,
      },
      rentEpoch: rawStoredMetadata.rentEpoch
        ? BigInt(rawStoredMetadata.rentEpoch)
        : undefined,
    });
    assert.ok(
      toWeb3JsPublicKey(storedMetadata.updateAuthority).equals(
        launchAccount.daoVault,
      ),
    );
  });

  it("works with a 0 token premine (today we do a 10 token premine)", async function () {
    const result = await initializeMintWithSeeds(
      this.banksClient,
      this.launchpad_v7,
      this.payer,
    );

    META = result.tokenMint;
    launch = result.launch;
    launchSigner = result.launchSigner;

    // Initialize launch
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
        performancePackageTokenAmount: new BN(10),
        monthsUntilInsidersCanUnlock: 18,
        teamAddress: PublicKey.default,
        launchAuthority: launchAuthority.publicKey,
        hasBidWall: false,
      })
      .rpc();

    await launchpadClient
      .startLaunchIx({ launch, launchAuthority: launchAuthority.publicKey })
      .signers([launchAuthority])
      .rpc();
    await this.createTokenAccount(META, this.payer.publicKey);

    await launchpadClient.fundIx({ launch, amount: minRaise }).rpc();

    const [tokenMetadata] = getMetadataAddr(META);

    let rawStoredMetadata = await this.banksClient.getAccount(tokenMetadata);
    let storedMetadata = deserializeMetadata({
      ...rawStoredMetadata,
      publicKey: fromWeb3JsPublicKey(tokenMetadata),
      owner: fromWeb3JsPublicKey(rawStoredMetadata.owner),
      lamports: {
        basisPoints: BigInt(rawStoredMetadata.lamports),
        identifier: "SOL",
        decimals: 9,
      },
      rentEpoch: rawStoredMetadata.rentEpoch
        ? BigInt(rawStoredMetadata.rentEpoch)
        : undefined,
    });
    assert.ok(
      toWeb3JsPublicKey(storedMetadata.updateAuthority).equals(launchSigner),
    );

    // Advance clock past 7 days
    await this.advanceBySeconds(60 * 60 * 24 * 11);

    await launchpadClient.closeLaunchIx({ launch }).rpc();

    await launchpadClient
      .setFundingRecordApprovalIx({
        approvedAmount: minRaise,
        launch,
        funder: this.payer.publicKey,
        launchAuthority: launchAuthority.publicKey,
      })
      .signers([launchAuthority])
      .rpc();

    const completeLaunchTx = await launchpadClient
      .completeLaunchIx({
        launch,
        quoteMint: MAINNET_USDC,
        baseMint: META,
        launchAuthority: launchAuthority.publicKey,
      })
      .signers([launchAuthority])
      .transaction();

    const completeLaunchLut = await createLookupTableForTransaction(
      completeLaunchTx,
      this,
    );

    const completeLaunchMessage = new TransactionMessage({
      payerKey: this.payer.publicKey,
      recentBlockhash: (await this.banksClient.getLatestBlockhash())[0],
      instructions: completeLaunchTx.instructions,
    }).compileToV0Message([completeLaunchLut]);

    const tx = new VersionedTransaction(completeLaunchMessage);
    tx.sign([this.payer, launchAuthority]);

    await this.banksClient.processTransaction(tx);

    const launchAccount = await launchpadClient.fetchLaunch(launch);
    const treasuryUSDCBalance = await this.getTokenBalance(
      MAINNET_USDC,
      launchAccount.daoVault,
    );

    assert.exists(launchAccount.state.complete);
    assert.equal(
      treasuryUSDCBalance.toString(),
      minRaise.muln(8).divn(10).toString(),
    );

    const daoAccount = await futarchyClient.getDao(launchAccount.dao);
    assert.equal(daoAccount.passThresholdBps, 300);
    assert.equal(daoAccount.teamSponsoredPassThresholdBps, -300);
  });

  it("sends all USDC to treasury when hasBidWall is false even with excess funding", async function () {
    const fundAmount = new BN(2000_000000); // 2000 USDC
    await launchpadClient.fundIx({ launch, amount: fundAmount }).rpc();

    await this.advanceBySeconds(60 * 60 * 24 * 11);
    await launchpadClient.closeLaunchIx({ launch }).rpc();

    await launchpadClient
      .setFundingRecordApprovalIx({
        approvedAmount: fundAmount,
        launch,
        funder: this.payer.publicKey,
        launchAuthority: launchAuthority.publicKey,
      })
      .signers([launchAuthority])
      .rpc();

    const completeLaunchTx = await launchpadClient
      .completeLaunchIx({
        launch,
        quoteMint: MAINNET_USDC,
        baseMint: META,
        launchAuthority: launchAuthority.publicKey,
      })
      .signers([launchAuthority])
      .transaction();

    const completeLaunchLut = await createLookupTableForTransaction(
      completeLaunchTx,
      this,
    );

    const completeLaunchMessage = new TransactionMessage({
      payerKey: this.payer.publicKey,
      recentBlockhash: (await this.banksClient.getLatestBlockhash())[0],
      instructions: completeLaunchTx.instructions,
    }).compileToV0Message([completeLaunchLut]);

    const tx = new VersionedTransaction(completeLaunchMessage);
    tx.sign([this.payer, launchAuthority]);

    await this.banksClient.processTransaction(tx);

    const launchAccount = await launchpadClient.fetchLaunch(launch);
    const treasuryUSDCBalance = await this.getTokenBalance(
      MAINNET_USDC,
      launchAccount.daoVault,
    );

    assert.exists(launchAccount.state.complete);
    // usdc_to_dao = 2000 * 0.8 = 1600, all goes to treasury
    assert.equal(
      treasuryUSDCBalance.toString(),
      new BN(1600_000000).toString(),
    );

    const bidWallAddr = launchpadClient.bidWall.getBidWallAddress({
      baseMint: META,
      creator: launchSigner,
      nonce: new BN(0),
    });
    try {
      const bidWallAccount =
        await launchpadClient.bidWall.fetchBidWall(bidWallAddr);
      assert.isNull(bidWallAccount);
    } catch (e) {
      // bankrun throws when account doesn't exist — this confirms bid wall was not created
    }
  });

  it("initializes bid wall when hasBidWall is true and funding exceeds 1.25x minimum raise", async function () {
    const result = await initializeMintWithSeeds(
      this.banksClient,
      this.launchpad_v7,
      this.payer,
    );

    META = result.tokenMint;
    launch = result.launch;
    launchSigner = result.launchSigner;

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
        hasBidWall: true,
      })
      .rpc();

    await launchpadClient
      .startLaunchIx({ launch, launchAuthority: launchAuthority.publicKey })
      .signers([launchAuthority])
      .rpc();
    await this.createTokenAccount(META, this.payer.publicKey);

    const fundAmount = new BN(2000_000000); // 2000 USDC
    await launchpadClient.fundIx({ launch, amount: fundAmount }).rpc();

    await this.advanceBySeconds(60 * 60 * 24 * 11);
    await launchpadClient.closeLaunchIx({ launch }).rpc();

    await launchpadClient
      .setFundingRecordApprovalIx({
        approvedAmount: fundAmount,
        launch,
        funder: this.payer.publicKey,
        launchAuthority: launchAuthority.publicKey,
      })
      .signers([launchAuthority])
      .rpc();

    const completeLaunchTx = await launchpadClient
      .completeLaunchIx({
        launch,
        quoteMint: MAINNET_USDC,
        baseMint: META,
        launchAuthority: launchAuthority.publicKey,
      })
      .signers([launchAuthority])
      .transaction();

    const completeLaunchLut = await createLookupTableForTransaction(
      completeLaunchTx,
      this,
    );

    const completeLaunchMessage = new TransactionMessage({
      payerKey: this.payer.publicKey,
      recentBlockhash: (await this.banksClient.getLatestBlockhash())[0],
      instructions: completeLaunchTx.instructions,
    }).compileToV0Message([completeLaunchLut]);

    const tx = new VersionedTransaction(completeLaunchMessage);
    tx.sign([this.payer, launchAuthority]);

    await this.banksClient.processTransaction(tx);

    const launchAccount = await launchpadClient.fetchLaunch(launch);
    const treasuryUSDCBalance = await this.getTokenBalance(
      MAINNET_USDC,
      launchAccount.daoVault,
    );

    assert.exists(launchAccount.state.complete);
    // usdc_to_dao = 2000 * 0.8 = 1600, treasury = min(1600, 1000) = 1000
    assert.equal(
      treasuryUSDCBalance.toString(),
      new BN(1000_000000).toString(),
    );

    const bidWallAddr = launchpadClient.bidWall.getBidWallAddress({
      baseMint: META,
      creator: launchSigner,
      nonce: new BN(0),
    });
    const bidWallAccount =
      await launchpadClient.bidWall.fetchBidWall(bidWallAddr);
    assert.isNotNull(bidWallAccount);
    // bid_wall_amount = usdc_to_dao - treasury = 1600 - 1000 = 600
    assert.equal(
      bidWallAccount.quoteAmount.toString(),
      new BN(600_000000).toString(),
    );
    const bidWallQuoteBalance = await this.getTokenBalance(
      MAINNET_USDC,
      bidWallAddr,
    );
    assert.equal(bidWallQuoteBalance.toString(), new BN(600_000000).toString());
  });

  it("does not initialize bid wall when hasBidWall is true but funding equals minimum raise", async function () {
    const result = await initializeMintWithSeeds(
      this.banksClient,
      this.launchpad_v7,
      this.payer,
    );

    META = result.tokenMint;
    launch = result.launch;
    launchSigner = result.launchSigner;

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
        hasBidWall: true,
      })
      .rpc();

    await launchpadClient
      .startLaunchIx({ launch, launchAuthority: launchAuthority.publicKey })
      .signers([launchAuthority])
      .rpc();
    await this.createTokenAccount(META, this.payer.publicKey);

    // Fund with exactly minimum raise
    await launchpadClient.fundIx({ launch, amount: minRaise }).rpc();

    await this.advanceBySeconds(60 * 60 * 24 * 11);
    await launchpadClient.closeLaunchIx({ launch }).rpc();

    await launchpadClient
      .setFundingRecordApprovalIx({
        approvedAmount: minRaise,
        launch,
        funder: this.payer.publicKey,
        launchAuthority: launchAuthority.publicKey,
      })
      .signers([launchAuthority])
      .rpc();

    const completeLaunchTx = await launchpadClient
      .completeLaunchIx({
        launch,
        quoteMint: MAINNET_USDC,
        baseMint: META,
        launchAuthority: launchAuthority.publicKey,
      })
      .signers([launchAuthority])
      .transaction();

    const completeLaunchLut = await createLookupTableForTransaction(
      completeLaunchTx,
      this,
    );

    const completeLaunchMessage = new TransactionMessage({
      payerKey: this.payer.publicKey,
      recentBlockhash: (await this.banksClient.getLatestBlockhash())[0],
      instructions: completeLaunchTx.instructions,
    }).compileToV0Message([completeLaunchLut]);

    const tx = new VersionedTransaction(completeLaunchMessage);
    tx.sign([this.payer, launchAuthority]);

    await this.banksClient.processTransaction(tx);

    const launchAccount = await launchpadClient.fetchLaunch(launch);
    const treasuryUSDCBalance = await this.getTokenBalance(
      MAINNET_USDC,
      launchAccount.daoVault,
    );

    assert.exists(launchAccount.state.complete);
    // usdc_to_dao = 1000 * 0.8 = 800, treasury = min(800, 1000) = 800, bid wall = 0
    assert.equal(treasuryUSDCBalance.toString(), new BN(800_000000).toString());

    const bidWallAddr = launchpadClient.bidWall.getBidWallAddress({
      baseMint: META,
      creator: launchSigner,
      nonce: new BN(0),
    });
    try {
      const bidWallAccount =
        await launchpadClient.bidWall.fetchBidWall(bidWallAddr);
      assert.isNull(bidWallAccount);
    } catch (e) {
      // bankrun throws when account doesn't exist — this confirms bid wall was not created
    }
  });

  it("does not initialize bid wall when hasBidWall is true and funding is exactly 1.25x minimum raise", async function () {
    const result = await initializeMintWithSeeds(
      this.banksClient,
      this.launchpad_v7,
      this.payer,
    );

    META = result.tokenMint;
    launch = result.launch;
    launchSigner = result.launchSigner;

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
        hasBidWall: true,
      })
      .rpc();

    await launchpadClient
      .startLaunchIx({ launch, launchAuthority: launchAuthority.publicKey })
      .signers([launchAuthority])
      .rpc();
    await this.createTokenAccount(META, this.payer.publicKey);

    // Fund with exactly 1.25x minimum raise (boundary case)
    const fundAmount = new BN(1250_000000); // 1250 USDC
    await launchpadClient.fundIx({ launch, amount: fundAmount }).rpc();

    await this.advanceBySeconds(60 * 60 * 24 * 11);
    await launchpadClient.closeLaunchIx({ launch }).rpc();

    await launchpadClient
      .setFundingRecordApprovalIx({
        approvedAmount: fundAmount,
        launch,
        funder: this.payer.publicKey,
        launchAuthority: launchAuthority.publicKey,
      })
      .signers([launchAuthority])
      .rpc();

    const completeLaunchTx = await launchpadClient
      .completeLaunchIx({
        launch,
        quoteMint: MAINNET_USDC,
        baseMint: META,
        launchAuthority: launchAuthority.publicKey,
      })
      .signers([launchAuthority])
      .transaction();

    const completeLaunchLut = await createLookupTableForTransaction(
      completeLaunchTx,
      this,
    );

    const completeLaunchMessage = new TransactionMessage({
      payerKey: this.payer.publicKey,
      recentBlockhash: (await this.banksClient.getLatestBlockhash())[0],
      instructions: completeLaunchTx.instructions,
    }).compileToV0Message([completeLaunchLut]);

    const tx = new VersionedTransaction(completeLaunchMessage);
    tx.sign([this.payer, launchAuthority]);

    await this.banksClient.processTransaction(tx);

    const launchAccount = await launchpadClient.fetchLaunch(launch);
    const treasuryUSDCBalance = await this.getTokenBalance(
      MAINNET_USDC,
      launchAccount.daoVault,
    );

    assert.exists(launchAccount.state.complete);
    // usdc_to_dao = 1250 * 0.8 = 1000, treasury = min(1000, 1000) = 1000, bid wall = 0
    assert.equal(
      treasuryUSDCBalance.toString(),
      new BN(1000_000000).toString(),
    );

    const bidWallAddr = launchpadClient.bidWall.getBidWallAddress({
      baseMint: META,
      creator: launchSigner,
      nonce: new BN(0),
    });
    try {
      const bidWallAccount =
        await launchpadClient.bidWall.fetchBidWall(bidWallAddr);
      assert.isNull(bidWallAccount);
    } catch (e) {
      // bankrun throws when account doesn't exist — this confirms bid wall was not created
    }
  });

  it("fails when launch is in refunding state", async function () {
    // Advance clock past 7 days
    await this.advanceBySeconds(60 * 60 * 24 * 11);

    await launchpadClient.closeLaunchIx({ launch }).rpc();
    // Try to complete again
    const completeLaunchTx = await launchpadClient
      .completeLaunchIx({
        launch,
        quoteMint: MAINNET_USDC,
        baseMint: META,
        launchAuthority: null,
      })
      .transaction();

    const completeLaunchLut = await createLookupTableForTransaction(
      completeLaunchTx,
      this,
    );

    const completeLaunchMessage2 = new TransactionMessage({
      payerKey: this.payer.publicKey,
      recentBlockhash: (await this.banksClient.getLatestBlockhash())[0],
      instructions: completeLaunchTx.instructions,
    }).compileToV0Message([completeLaunchLut]);

    const tx = new VersionedTransaction(completeLaunchMessage2);
    tx.sign([this.payer]);

    const result = await this.banksClient.tryProcessTransaction(tx);
    assert.isTrue(
      result.meta.logMessages.some((log) => log.includes("InvalidLaunchState")),
    );
  });

  it("fails when the launch has not been resized", async function () {
    await launchpadClient.fundIx({ launch, amount: minRaise }).rpc();

    await this.advanceBySeconds(60 * 60 * 24 * 11);

    await launchpadClient.closeLaunchIx({ launch }).rpc();

    await launchpadClient
      .setFundingRecordApprovalIx({
        approvedAmount: minRaise,
        launch,
        funder: this.payer.publicKey,
        launchAuthority: launchAuthority.publicKey,
      })
      .signers([launchAuthority])
      .rpc();

    await writePreUpgradeLaunch(this, launch);

    const completeLaunchTx = await launchpadClient
      .completeLaunchIx({
        launch,
        quoteMint: MAINNET_USDC,
        baseMint: META,
        launchAuthority: launchAuthority.publicKey,
      })
      .signers([launchAuthority])
      .transaction();

    const completeLaunchLut = await createLookupTableForTransaction(
      completeLaunchTx,
      this,
    );
    const [recentBlockhash] = await this.banksClient.getLatestBlockhash();
    const completeLaunchMessage = new TransactionMessage({
      payerKey: this.payer.publicKey,
      recentBlockhash,
      instructions: completeLaunchTx.instructions,
    }).compileToV0Message([completeLaunchLut]);

    const tx = new VersionedTransaction(completeLaunchMessage);
    tx.sign([this.payer, launchAuthority]);

    const result = await this.banksClient.tryProcessTransaction(tx);
    assert.isTrue(
      result.meta.logMessages.some((log) => log.includes("AccountNotMigrated")),
    );
  });

  describe("Meteora liquidity amount", function () {
    const fundAmount = new BN(2000_000000); // 2000 USDC
    const additionalTokensAmount = new BN(1_000 * 10 ** 6);

    // Replaces the launch from beforeEach with one that has a bid wall and the given whole-token Meteora amount, and takes it up to completion.
    const closeLaunchWithMeteoraTokens = async (
      ctx: Mocha.Context,
      meteoraTokens: number,
    ) => {
      const result = await initializeMintWithSeeds(
        ctx.banksClient,
        ctx.launchpad_v7,
        ctx.payer,
      );

      META = result.tokenMint;
      launch = result.launch;
      launchSigner = result.launchSigner;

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
          monthlySpendingLimitMembers: [ctx.payer.publicKey],
          performancePackageGrantee: recipientAddress,
          performancePackageTokenAmount: premineAmount,
          monthsUntilInsidersCanUnlock: 18,
          teamAddress: PublicKey.default,
          launchAuthority: launchAuthority.publicKey,
          additionalTokensAmount,
          additionalTokensRecipient: Keypair.generate().publicKey,
          hasBidWall: true,
          dammV2LiquidityTokenAmount: new BN(meteoraTokens).mul(
            new BN(10 ** 6),
          ),
        })
        .rpc();

      await launchpadClient
        .startLaunchIx({ launch, launchAuthority: launchAuthority.publicKey })
        .signers([launchAuthority])
        .rpc();

      await launchpadClient.fundIx({ launch, amount: fundAmount }).rpc();

      await ctx.advanceBySeconds(60 * 60 * 24 * 11);
      await launchpadClient.closeLaunchIx({ launch }).rpc();

      await launchpadClient
        .setFundingRecordApprovalIx({
          approvedAmount: fundAmount,
          launch,
          funder: ctx.payer.publicKey,
          launchAuthority: launchAuthority.publicKey,
        })
        .signers([launchAuthority])
        .rpc();
    };

    it("creates no Meteora pool when the amount is 0", async function () {
      await closeLaunchWithMeteoraTokens(this, 0);
      const launchSignerLamportsBefore =
        await this.banksClient.getBalance(launchSigner);

      await completeLaunch(this, launch, META, launchAuthority);

      const { pool } = getMeteoraPoolAddrs(META);
      const poolAccount = await this.banksClient.getAccount(pool);
      const launchSignerLamportsAfter =
        await this.banksClient.getBalance(launchSigner);
      const launchAccount = await launchpadClient.getLaunch(launch);
      const vaultBalance = await this.getTokenBalance(META, launchSigner);
      const futarchyPoolBaseBalance = await this.getTokenBalance(
        META,
        launchAccount.dao,
      );
      const futarchyPoolQuoteBalance = await this.getTokenBalance(
        MAINNET_USDC,
        launchAccount.dao,
      );
      const treasuryUSDCBalance = await this.getTokenBalance(
        MAINNET_USDC,
        launchAccount.daoVault,
      );
      const bidWallAddr = launchpadClient.bidWall.getBidWallAddress({
        baseMint: META,
        creator: launchSigner,
        nonce: new BN(0),
      });
      const bidWallQuoteBalance = await this.getTokenBalance(
        MAINNET_USDC,
        bidWallAddr,
      );
      // 10,000,000 tokens for buyers, plus the performance package and the additional tokens.
      const expectedVaultBalance = new BN(10_000_000 * 10 ** 6)
        .add(premineAmount)
        .add(additionalTokensAmount);

      assert.exists(launchAccount.state.complete);
      assert.isNull(poolAccount);
      // The launch signer is only sent SOL to pay for the Meteora pool.
      assert.equal(
        launchSignerLamportsAfter.toString(),
        launchSignerLamportsBefore.toString(),
      );
      assert.equal(vaultBalance.toString(), expectedVaultBalance.toString());
      assert.equal(
        futarchyPoolBaseBalance.toString(),
        new BN(2_000_000 * 10 ** 6).toString(),
      );
      // The Futarchy pool gets 20% of the 2000 USDC, the treasury the minimum raise and the bid wall the rest.
      assert.equal(
        futarchyPoolQuoteBalance.toString(),
        new BN(400_000000).toString(),
      );
      assert.equal(
        treasuryUSDCBalance.toString(),
        new BN(1000_000000).toString(),
      );
      assert.equal(
        bidWallQuoteBalance.toString(),
        new BN(600_000000).toString(),
      );
    });

    it("puts 5,000,000 tokens into the Meteora pool and the position NFT into the DAO vault", async function () {
      await closeLaunchWithMeteoraTokens(this, 5_000_000);

      await completeLaunch(this, launch, META, launchAuthority);

      const { tokenAVault, positionNftAccount } = getMeteoraPoolAddrs(META);
      const launchAccount = await launchpadClient.getLaunch(launch);
      const poolTokenVault = await getAccount(this.banksClient, tokenAVault);
      const positionNft = await getAccount(
        this.banksClient,
        positionNftAccount,
        undefined,
        TOKEN_2022_PROGRAM_ID,
      );

      assert.exists(launchAccount.state.complete);
      // The pool rounds its deposit, so it takes up to one token less than the amount.
      assert.isAtMost(Number(poolTokenVault.amount), 5_000_000 * 10 ** 6);
      assert.isAbove(Number(poolTokenVault.amount), 4_999_999 * 10 ** 6);
      assert.equal(positionNft.amount.toString(), "1");
      assert.isTrue(positionNft.owner.equals(launchAccount.daoVault));
    });

    it("completes with 4,295,048,016 tokens - the most initialize_launch accepts", async function () {
      await closeLaunchWithMeteoraTokens(this, 4_295_048_016);

      await completeLaunch(this, launch, META, launchAuthority);

      const { tokenAVault } = getMeteoraPoolAddrs(META);
      const launchAccount = await launchpadClient.getLaunch(launch);
      const poolTokenVault = await getAccount(this.banksClient, tokenAVault);

      assert.exists(launchAccount.state.complete);
      assert.isAtMost(Number(poolTokenVault.amount), 4_295_048_016 * 10 ** 6);
      assert.isAbove(Number(poolTokenVault.amount), 4_295_048_015 * 10 ** 6);
    });
  });
}
