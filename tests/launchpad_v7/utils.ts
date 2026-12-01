import {
  PublicKey,
  Signer,
  SystemProgram,
  Transaction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import * as token from "@solana/spl-token";
import { BanksClient } from "../litesvm/index.js";
import {
  DAMM_V2_PROGRAM_ID,
  LAUNCHPAD_V0_7_MAINNET_METEORA_CONFIG,
  LAUNCHPAD_V0_7_PROGRAM_ID,
  LaunchpadClient,
  MAINNET_USDC,
} from "@metadaoproject/programs";
import { getLaunchAddr, getLaunchSignerAddr } from "@metadaoproject/programs";
import { createLookupTableForTransaction } from "../utils.js";

export async function initializeMintWithSeeds(
  banksClient: BanksClient,
  launchpadClient: LaunchpadClient,
  payer: Signer,
): Promise<{
  tokenMint: PublicKey;
  launch: PublicKey;
  launchSigner: PublicKey;
}> {
  const seed = Math.random().toString(36).substring(2, 15);
  const tokenMint = await PublicKey.createWithSeed(
    payer.publicKey,
    seed,
    token.TOKEN_PROGRAM_ID,
  );

  const [launch] = getLaunchAddr(launchpadClient.getProgramId(), tokenMint);
  const [launchSigner] = getLaunchSignerAddr(
    launchpadClient.getProgramId(),
    launch,
  );

  const rent = await banksClient.getRent();
  const lamports = Number(rent.minimumBalance(BigInt(token.MINT_SIZE)));

  const tx = new Transaction().add(
    SystemProgram.createAccountWithSeed({
      fromPubkey: payer.publicKey,
      newAccountPubkey: tokenMint,
      basePubkey: payer.publicKey,
      seed,
      lamports: lamports,
      space: token.MINT_SIZE,
      programId: token.TOKEN_PROGRAM_ID,
    }),
    token.createInitializeMint2Instruction(tokenMint, 6, launchSigner, null),
  );
  tx.recentBlockhash = (await banksClient.getLatestBlockhash())[0];
  tx.feePayer = payer.publicKey;
  tx.sign(payer);

  await banksClient.processTransaction(tx);

  return {
    tokenMint,
    launch,
    launchSigner,
  };
}

const PRE_UPGRADE_LAUNCH_SIZE = 785;

// Rewrites a Launch as the 785-byte layout from before damm_v2_liquidity_token_amount, rent-exempt at that size.
export async function writePreUpgradeLaunch(
  ctx: Mocha.Context,
  launch: PublicKey,
): Promise<void> {
  const account = await ctx.banksClient.getAccount(launch);
  const data = Buffer.from(account.data);
  // The new field is serialized last, so it is the final 8 bytes of the encoded data.
  const coder = ctx.launchpad_v7.launchpad.coder.accounts;
  const encoded = await coder.encode("launch", coder.decode("launch", data));
  data.fill(0, encoded.length - 8, encoded.length);
  const rent = await ctx.banksClient.getRent();
  ctx.context.setAccount(launch, {
    ...account,
    lamports: rent.minimumBalance(BigInt(PRE_UPGRADE_LAUNCH_SIZE)),
    data: data.subarray(0, PRE_UPGRADE_LAUNCH_SIZE),
  });
}

// Sends complete_launch as a v0 transaction with a lookup table, because its accounts don't fit in a legacy transaction.
export async function completeLaunch(
  ctx: Mocha.Context,
  launch: PublicKey,
  baseMint: PublicKey,
  launchAuthority: Signer,
): Promise<void> {
  const completeLaunchTx = await ctx.launchpad_v7
    .completeLaunchIx({
      launch,
      baseMint,
      launchAuthority: launchAuthority.publicKey,
    })
    .transaction();

  const completeLaunchLut = await createLookupTableForTransaction(
    completeLaunchTx,
    ctx,
  );
  const [recentBlockhash] = await ctx.banksClient.getLatestBlockhash();
  const completeLaunchMessage = new TransactionMessage({
    payerKey: ctx.payer.publicKey,
    recentBlockhash,
    instructions: completeLaunchTx.instructions,
  }).compileToV0Message([completeLaunchLut]);

  const tx = new VersionedTransaction(completeLaunchMessage);
  tx.sign([ctx.payer, launchAuthority]);

  await ctx.banksClient.processTransaction(tx);
}

// The Meteora pool complete_launch creates for a launch, the pool's vault for the launch token and the token account that holds the position NFT.
export function getMeteoraPoolAddrs(baseMint: PublicKey): {
  pool: PublicKey;
  tokenAVault: PublicKey;
  positionNftAccount: PublicKey;
} {
  const [largerMint, smallerMint] =
    Buffer.compare(baseMint.toBuffer(), MAINNET_USDC.toBuffer()) === 1
      ? [baseMint, MAINNET_USDC]
      : [MAINNET_USDC, baseMint];
  const [pool] = PublicKey.findProgramAddressSync(
    [
      Buffer.from("pool"),
      LAUNCHPAD_V0_7_MAINNET_METEORA_CONFIG.toBuffer(),
      largerMint.toBuffer(),
      smallerMint.toBuffer(),
    ],
    DAMM_V2_PROGRAM_ID,
  );
  const [tokenAVault] = PublicKey.findProgramAddressSync(
    [Buffer.from("token_vault"), baseMint.toBuffer(), pool.toBuffer()],
    DAMM_V2_PROGRAM_ID,
  );
  const [positionNftMint] = PublicKey.findProgramAddressSync(
    [Buffer.from("position_nft_mint"), baseMint.toBuffer()],
    LAUNCHPAD_V0_7_PROGRAM_ID,
  );
  const [positionNftAccount] = PublicKey.findProgramAddressSync(
    [Buffer.from("position_nft_account"), positionNftMint.toBuffer()],
    DAMM_V2_PROGRAM_ID,
  );

  return { pool, tokenAVault, positionNftAccount };
}
