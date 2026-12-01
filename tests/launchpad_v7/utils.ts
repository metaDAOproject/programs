import { PublicKey, Signer, SystemProgram, Transaction } from "@solana/web3.js";
import * as token from "@solana/spl-token";
import { BanksClient } from "../litesvm/index.js";
import { LaunchpadClient } from "@metadaoproject/programs";
import { getLaunchAddr, getLaunchSignerAddr } from "@metadaoproject/programs";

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
