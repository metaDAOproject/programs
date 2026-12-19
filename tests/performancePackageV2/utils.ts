import {
  Keypair,
  PublicKey,
  Transaction,
  SystemProgram,
  ComputeBudgetProgram,
} from "@solana/web3.js";
import * as token from "@solana/spl-token";
import { BanksClient } from "../litesvm/index.js";
import BN from "bn.js";
import {
  MintGovernorClient,
  PerformancePackageV2Client,
  getMintGovernorAddr,
  getMintAuthorityAddr,
  getPerformancePackageV2Addr,
  PriceMath,
  getDaoAddr,
} from "@metadaoproject/programs";
import type {
  PerformancePackageV2Account,
  PerformancePackageV2LimitsParams,
  PerformancePackageV2OracleReader,
  PerformancePackageV2RewardFunction,
} from "@metadaoproject/programs";

const OLD_PERFORMANCE_PACKAGE_SIZE = 564;

// Rewrites a package as the 564-byte 0.7.0 layout, rent-exempt at that size.
export async function writeOldLayoutPackage(
  ctx: Mocha.Context,
  performancePackage: PublicKey,
): Promise<void> {
  const ppClient: PerformancePackageV2Client = ctx.performancePackageV2;
  const account = await ctx.banksClient.getAccount(performancePackage);
  const rent = await ctx.banksClient.getRent();

  // With the two 0.7.1 fields cleared the encoding ends in zero bytes, which is how 0.7.0 padded the account.
  const encoded = await ppClient.program.coder.accounts.encode(
    "performancePackage",
    {
      ...ppClient.program.coder.accounts.decode(
        "performancePackage",
        Buffer.from(account.data),
      ),
      totalRewardsUnlocked: new BN(0),
      withdrawalPolicy: null,
    },
  );
  const data = Buffer.alloc(OLD_PERFORMANCE_PACKAGE_SIZE);
  encoded.copy(data);

  ctx.context.setAccount(performancePackage, {
    ...account,
    lamports: Number(rent.minimumBalance(BigInt(OLD_PERFORMANCE_PACKAGE_SIZE))),
    data,
  });
}

const OLD_CHANGE_REQUEST_SIZE = 458;

// Rewrites a change request as the 458-byte 0.7.0 layout, rent-exempt at that size.
export async function writeOldLayoutChangeRequest(
  ctx: Mocha.Context,
  changeRequest: PublicKey,
): Promise<void> {
  const ppClient: PerformancePackageV2Client = ctx.performancePackageV2;
  const account = await ctx.banksClient.getAccount(changeRequest);
  const rent = await ctx.banksClient.getRent();

  const encoded = await ppClient.program.coder.accounts.encode(
    "changeRequest",
    {
      ...ppClient.program.coder.accounts.decode(
        "changeRequest",
        Buffer.from(account.data),
      ),
      newUnlockTerms: null,
    },
  );
  // 0.7.0 had no unlock terms, so its encoding is this one without the final byte that marks them absent.
  const data = Buffer.alloc(OLD_CHANGE_REQUEST_SIZE);
  encoded.copy(data, 0, 0, encoded.length - 1);

  ctx.context.setAccount(changeRequest, {
    ...account,
    lamports: Number(rent.minimumBalance(BigInt(OLD_CHANGE_REQUEST_SIZE))),
    data,
  });
}

// Overwrites fields of a stored package and keeps the account's size, for states
// the instructions do not lead to.
export async function patchPackage(
  ctx: Mocha.Context,
  performancePackage: PublicKey,
  fields: Partial<PerformancePackageV2Account>,
): Promise<void> {
  const ppClient: PerformancePackageV2Client = ctx.performancePackageV2;
  const account = await ctx.banksClient.getAccount(performancePackage);

  const encoded = await ppClient.program.coder.accounts.encode(
    "performancePackage",
    {
      ...ppClient.program.coder.accounts.decode(
        "performancePackage",
        Buffer.from(account.data),
      ),
      ...fields,
    },
  );
  const data = Buffer.alloc(account.data.length);
  encoded.copy(data);

  ctx.context.setAccount(performancePackage, { ...account, data });
}

function writeU128(data: Buffer, value: bigint, offset: number) {
  data.writeBigUInt64LE(value & ((1n << 64n) - 1n), offset);
  data.writeBigUInt64LE(value >> 64n, offset + 8);
}

// Offsets of the spot pool inside a Dao account, the same in both PoolState
// variants: the discriminator and variant tag take 9 bytes, then the TwapOracle
// (aggregator at 0, last updated timestamp at 16, last observation at 48, 100
// bytes in all) and the quote and base reserves.
const DAO_SPOT_POOL_OFFSET = 9;
const DAO_AGGREGATOR_OFFSET = DAO_SPOT_POOL_OFFSET;
const DAO_LAST_UPDATED_OFFSET = DAO_SPOT_POOL_OFFSET + 16;
const DAO_LAST_OBSERVATION_OFFSET = DAO_SPOT_POOL_OFFSET + 48;
const DAO_QUOTE_RESERVES_OFFSET = DAO_SPOT_POOL_OFFSET + 100;
const DAO_BASE_RESERVES_OFFSET = DAO_SPOT_POOL_OFFSET + 108;

// Patches a Dao's spot pool in place. Fields left out keep their stored values.
// Setting the aggregator also stamps it as updated now, so the program reads
// exactly this value until the clock moves.
export async function setDaoOracle(
  ctx: Mocha.Context,
  dao: PublicKey,
  {
    aggregator,
    lastObservation,
    reserves,
  }: {
    aggregator?: bigint;
    lastObservation?: bigint;
    reserves?: { base: bigint; quote: bigint };
  },
): Promise<void> {
  const account = await ctx.banksClient.getAccount(dao);
  const data = Buffer.from(account.data);

  if (aggregator !== undefined) {
    const clock = await ctx.banksClient.getClock();
    writeU128(data, aggregator, DAO_AGGREGATOR_OFFSET);
    data.writeBigInt64LE(clock.unixTimestamp, DAO_LAST_UPDATED_OFFSET);
  }
  if (lastObservation !== undefined) {
    writeU128(data, lastObservation, DAO_LAST_OBSERVATION_OFFSET);
  }
  if (reserves !== undefined) {
    data.writeBigUInt64LE(reserves.quote, DAO_QUOTE_RESERVES_OFFSET);
    data.writeBigUInt64LE(reserves.base, DAO_BASE_RESERVES_OFFSET);
  }

  ctx.context.setAccount(dao, { ...account, data });

  // Read the Dao back through the SDK so stale offsets fail loudly
  const storedDao = await ctx.futarchy.getDao(dao);
  const state = storedDao.amm.state as any;
  const pool = state.spot?.spot ?? state.futarchy.spot;
  if (
    (aggregator !== undefined &&
      pool.oracle.aggregator.toString() !== aggregator.toString()) ||
    (lastObservation !== undefined &&
      pool.oracle.lastObservation.toString() !== lastObservation.toString()) ||
    (reserves !== undefined &&
      (pool.quoteReserves.toString() !== reserves.quote.toString() ||
        pool.baseReserves.toString() !== reserves.base.toString()))
  ) {
    throw new Error("setDaoOracle wrote to the wrong offsets");
  }
}

// While a proposal is live the pass and fail pools follow the spot pool, and
// each pool takes 132 bytes.
const DAO_POOL_SIZE = 132;
const DAO_PASS_QUOTE_RESERVES_OFFSET =
  DAO_QUOTE_RESERVES_OFFSET + DAO_POOL_SIZE;
const DAO_FAIL_QUOTE_RESERVES_OFFSET =
  DAO_QUOTE_RESERVES_OFFSET + 2 * DAO_POOL_SIZE;

// Patches the quote reserves of a Dao's pass and fail pools while a proposal is
// live, which reprices both conditional markets against the spot pool.
export async function setDaoConditionalQuoteReserves(
  ctx: Mocha.Context,
  dao: PublicKey,
  { pass, fail }: { pass: bigint; fail: bigint },
): Promise<void> {
  const account = await ctx.banksClient.getAccount(dao);
  const data = Buffer.from(account.data);
  data.writeBigUInt64LE(pass, DAO_PASS_QUOTE_RESERVES_OFFSET);
  data.writeBigUInt64LE(fail, DAO_FAIL_QUOTE_RESERVES_OFFSET);
  ctx.context.setAccount(dao, { ...account, data });

  // Read the Dao back through the SDK so stale offsets fail loudly
  const storedDao = await ctx.futarchy.getDao(dao);
  const pools = (storedDao.amm.state as any).futarchy;
  if (
    pools.pass.quoteReserves.toString() !== pass.toString() ||
    pools.fail.quoteReserves.toString() !== fail.toString()
  ) {
    throw new Error(
      "setDaoConditionalQuoteReserves wrote to the wrong offsets",
    );
  }
}

// Runs one unlock cycle on a FutarchyTwap package, with the Dao's aggregator
// written so that the TWAP between the start and the completion is exactly `twap`.
export async function runTwapUnlockCycle(
  ctx: Mocha.Context,
  {
    performancePackage,
    dao,
    recipient,
    twap,
  }: {
    performancePackage: PublicKey;
    dao: PublicKey;
    recipient: Keypair;
    twap: bigint;
  },
): Promise<void> {
  const ppClient: PerformancePackageV2Client = ctx.performancePackageV2;
  const stored = await ppClient.fetchPerformancePackage(performancePackage);
  const { minDuration } = stored.oracleReader.futarchyTwap;
  const startAggregator = 10n ** 12n;

  await setDaoOracle(ctx, dao, { aggregator: startAggregator });
  await ppClient
    .startUnlockIx({ performancePackage, signer: recipient.publicKey, dao })
    .signers([recipient])
    .rpc();

  await ctx.advanceBySeconds(minDuration);
  await setDaoOracle(ctx, dao, {
    aggregator: startAggregator + twap * BigInt(minDuration),
  });
  await ppClient.completeUnlockIx({ performancePackage, dao }).rpc();
}

/**
 * Creates a mint with the specified authority
 */
export async function createMintWithAuthority(
  banksClient: BanksClient,
  payer: Keypair,
  mintAuthority: PublicKey,
  decimals: number = 6,
): Promise<PublicKey> {
  const mintKeypair = Keypair.generate();
  const rent = await banksClient.getRent();
  const lamports = Number(rent.minimumBalance(BigInt(token.MINT_SIZE)));

  const tx = new Transaction().add(
    SystemProgram.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: mintKeypair.publicKey,
      lamports,
      space: token.MINT_SIZE,
      programId: token.TOKEN_PROGRAM_ID,
    }),
    token.createInitializeMint2Instruction(
      mintKeypair.publicKey,
      decimals,
      mintAuthority,
      null, // freeze authority
    ),
  );

  const [blockhash] = await banksClient.getLatestBlockhash();
  tx.recentBlockhash = blockhash;
  tx.feePayer = payer.publicKey;
  tx.sign(payer, mintKeypair);

  await banksClient.processTransaction(tx);

  return mintKeypair.publicKey;
}

/**
 * Sets up a mint, mint governor, transfers authority to the governor, and adds a mint authority
 * for the specified authorized minter (typically a performance package PDA).
 */
export async function setupMintGovernorWithAuthority(
  banksClient: BanksClient,
  mintGovernorClient: MintGovernorClient,
  payer: Keypair,
  authorizedMinter: PublicKey,
  maxTotal: BN | null = null,
  decimals: number = 6,
): Promise<{
  mint: PublicKey;
  mintGovernor: PublicKey;
  mintGovernorCreateKey: Keypair;
  mintAuthority: PublicKey;
}> {
  // Create the mint with payer as authority initially
  const mint = await createMintWithAuthority(
    banksClient,
    payer,
    payer.publicKey,
    decimals,
  );

  // Initialize the mint governor
  const mintGovernorCreateKey = Keypair.generate();
  const [mintGovernor] = getMintGovernorAddr({
    mint,
    createKey: mintGovernorCreateKey.publicKey,
  });

  await mintGovernorClient
    .initializeMintGovernorIx({
      mint,
      createKey: mintGovernorCreateKey.publicKey,
      admin: payer.publicKey,
      payer: payer.publicKey,
    })
    .signers([mintGovernorCreateKey])
    .rpc();

  // Transfer authority to the governor
  await mintGovernorClient
    .transferAuthorityToGovernorIx({
      mintGovernor,
      mint,
      currentAuthority: payer.publicKey,
    })
    .rpc();

  // Add mint authority for the authorized minter (e.g., performance package PDA)
  await mintGovernorClient
    .addMintAuthorityIx({
      mintGovernor,
      admin: payer.publicKey,
      authorizedMinter,
      maxTotal,
    })
    .rpc();

  const [mintAuthority] = getMintAuthorityAddr({
    mintGovernor,
    authorizedMinter,
  });

  return {
    mint,
    mintGovernor,
    mintGovernorCreateKey,
    mintAuthority,
  };
}

/**
 * Creates a complete performance package setup including mint, mint governor, and PP account
 */
export async function setupPerformancePackageV2(
  banksClient: BanksClient,
  mintGovernorClient: MintGovernorClient,
  ppClient: PerformancePackageV2Client,
  payer: Keypair,
  {
    authority = payer.publicKey,
    recipient = payer.publicKey,
    oracleReader = { time: {} } as PerformancePackageV2OracleReader,
    rewardFunction,
    minUnlockTimestamp = new BN(0),
    maxTotal = null,
  }: {
    authority?: PublicKey;
    recipient?: PublicKey;
    oracleReader?: PerformancePackageV2OracleReader;
    rewardFunction: PerformancePackageV2RewardFunction;
    minUnlockTimestamp?: BN;
    maxTotal?: BN | null;
  },
): Promise<{
  performancePackage: PublicKey;
  createKey: Keypair;
  mint: PublicKey;
  mintGovernor: PublicKey;
  mintAuthority: PublicKey;
}> {
  const createKey = Keypair.generate();
  const [performancePackage] = getPerformancePackageV2Addr({
    createKey: createKey.publicKey,
  });

  // Setup mint governor with the PP as authorized minter
  const { mint, mintGovernor, mintAuthority } =
    await setupMintGovernorWithAuthority(
      banksClient,
      mintGovernorClient,
      payer,
      performancePackage,
      maxTotal,
    );

  // Initialize the performance package
  await ppClient
    .initializePerformancePackageIx({
      createKey: createKey.publicKey,
      mint,
      mintGovernor,
      mintAuthority,
      authority,
      recipient,
      payer: payer.publicKey,
      oracleReader,
      rewardFunction,
      minUnlockTimestamp,
    })
    .signers([createKey])
    .rpc();

  return {
    performancePackage,
    createKey,
    mint,
    mintGovernor,
    mintAuthority,
  };
}

// Creates a Dao that trades the package's own mint and a package whose
// FutarchyTwap oracle reads that Dao, which is the pairing withdrawal limits
// need. Without `withdrawalLimits` the package is uncapped. `daoBaseMint` makes
// the Dao trade another token instead.
export async function setupPackageOnDao(
  ctx: Mocha.Context,
  {
    authority = ctx.payer.publicKey,
    recipient = ctx.payer.publicKey,
    rewardFunction,
    minUnlockTimestamp = new BN(0),
    minDuration,
    withdrawalLimits = null,
    daoBaseMint,
  }: {
    authority?: PublicKey;
    recipient?: PublicKey;
    rewardFunction: PerformancePackageV2RewardFunction;
    minUnlockTimestamp?: BN;
    minDuration?: number;
    withdrawalLimits?: PerformancePackageV2LimitsParams | null;
    daoBaseMint?: PublicKey;
  },
): Promise<{
  performancePackage: PublicKey;
  createKey: Keypair;
  mint: PublicKey;
  quoteMint: PublicKey;
  dao: PublicKey;
  mintGovernor: PublicKey;
  mintAuthority: PublicKey;
}> {
  const ppClient: PerformancePackageV2Client = ctx.performancePackageV2;
  const createKey = Keypair.generate();
  const [performancePackage] = getPerformancePackageV2Addr({
    createKey: createKey.publicKey,
  });

  const { mint, mintGovernor, mintAuthority } =
    await setupMintGovernorWithAuthority(
      ctx.banksClient,
      ctx.mintGovernor,
      ctx.payer,
      performancePackage,
    );

  const quoteMint = await ctx.createMint(ctx.payer.publicKey, 6);
  const dao = await ctx.setupBasicDao({
    baseMint: daoBaseMint ?? mint,
    quoteMint,
  });

  await ppClient
    .initializePerformancePackageIx({
      createKey: createKey.publicKey,
      mint,
      mintGovernor,
      mintAuthority,
      authority,
      recipient,
      payer: ctx.payer.publicKey,
      oracleReader: createFutarchyTwapOracle({ amm: dao, minDuration }),
      rewardFunction,
      minUnlockTimestamp,
      withdrawalLimits,
    })
    .signers([createKey])
    .rpc();

  return {
    performancePackage,
    createKey,
    mint,
    quoteMint,
    dao,
    mintGovernor,
    mintAuthority,
  };
}

/**
 * Helper to create a CliffLinear reward function
 */
export function createCliffLinearReward({
  cliffValue = new BN(100),
  endValue = new BN(1000),
  cliffAmount = new BN(100_000_000), // 100 tokens with 6 decimals
  totalAmount = new BN(1_000_000_000), // 1000 tokens with 6 decimals
}: {
  cliffValue?: BN;
  endValue?: BN;
  cliffAmount?: BN;
  totalAmount?: BN;
} = {}): PerformancePackageV2RewardFunction {
  return {
    cliffLinear: {
      cliffValue,
      endValue,
      cliffAmount,
      totalAmount,
    },
  } as PerformancePackageV2RewardFunction;
}

/**
 * Helper to create a Threshold reward function
 */
export function createThresholdReward(
  tranches: Array<{ threshold: BN; cumulativeAmount: BN }>,
): PerformancePackageV2RewardFunction {
  return {
    threshold: {
      tranches,
    },
  } as PerformancePackageV2RewardFunction;
}

/**
 * Helper to create a FutarchyTwap oracle reader
 */
export function createFutarchyTwapOracle({
  amm,
  minDuration = 60, // Default 60 seconds
}: {
  amm: PublicKey;
  minDuration?: number;
}): PerformancePackageV2OracleReader {
  return {
    futarchyTwap: {
      amm,
      minDuration,
      startValue: new BN(0),
      startTime: new BN(0),
      endValue: new BN(0),
      endTime: new BN(0),
    },
  } as PerformancePackageV2OracleReader;
}

const THOUSAND_BUCK_PRICE = PriceMath.getAmmPrice(1000, 6, 6);

/**
 * Sets up a basic DAO for testing FutarchyTwap oracle
 */
export async function setupDaoForTwapTests(context: any): Promise<PublicKey> {
  // Create base and quote mints
  const baseMint = await createMintWithAuthority(
    context.banksClient,
    context.payer,
    context.payer.publicKey,
  );
  const quoteMint = await createMintWithAuthority(
    context.banksClient,
    context.payer,
    context.payer.publicKey,
  );

  // Create token accounts and mint tokens to payer
  const payerBaseAta = token.getAssociatedTokenAddressSync(
    baseMint,
    context.payer.publicKey,
    true,
  );
  const payerQuoteAta = token.getAssociatedTokenAddressSync(
    quoteMint,
    context.payer.publicKey,
    true,
  );

  const createAtaTx = new Transaction().add(
    token.createAssociatedTokenAccountIdempotentInstruction(
      context.payer.publicKey,
      payerBaseAta,
      context.payer.publicKey,
      baseMint,
    ),
    token.createAssociatedTokenAccountIdempotentInstruction(
      context.payer.publicKey,
      payerQuoteAta,
      context.payer.publicKey,
      quoteMint,
    ),
  );
  const [createAtaBlockhash] = await context.banksClient.getLatestBlockhash();
  createAtaTx.recentBlockhash = createAtaBlockhash;
  createAtaTx.feePayer = context.payer.publicKey;
  createAtaTx.sign(context.payer);
  await context.banksClient.processTransaction(createAtaTx);

  // Mint tokens to payer
  const mintBaseTx = new Transaction().add(
    token.createMintToInstruction(
      baseMint,
      payerBaseAta,
      context.payer.publicKey,
      100_000_000_000, // 100k tokens
    ),
    token.createMintToInstruction(
      quoteMint,
      payerQuoteAta,
      context.payer.publicKey,
      100_000_000_000, // 100k tokens
    ),
  );
  const [mintBaseBlockhash] = await context.banksClient.getLatestBlockhash();
  mintBaseTx.recentBlockhash = mintBaseBlockhash;
  mintBaseTx.feePayer = context.payer.publicKey;
  mintBaseTx.sign(context.payer);
  await context.banksClient.processTransaction(mintBaseTx);

  // Initialize DAO
  const nonce = new BN(Math.floor(Math.random() * 1000000));

  await context.futarchy
    .initializeDaoIx({
      baseMint,
      quoteMint,
      params: {
        secondsPerProposal: 60 * 60 * 24 * 3,
        twapStartDelaySeconds: 60 * 60 * 24,
        twapInitialObservation: THOUSAND_BUCK_PRICE,
        twapMaxObservationChangePerUpdate: THOUSAND_BUCK_PRICE.divn(100),
        minQuoteFutarchicLiquidity: new BN(10_000),
        minBaseFutarchicLiquidity: new BN(10_000),
        passThresholdBps: 300,
        nonce,
        initialSpendingLimit: null,
        baseToStake: new BN(0),
        teamSponsoredPassThresholdBps: 300,
        teamAddress: context.payer.publicKey,
      },
      provideLiquidity: true,
    })
    .preInstructions([
      ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 }),
    ])
    .rpc();

  const [dao] = getDaoAddr({
    nonce,
    daoCreator: context.payer.publicKey,
  });

  return dao;
}
