import * as anchor from "@anchor-lang/core";
import {
  PublicKey,
  SYSVAR_CLOCK_PUBKEY,
  SYSVAR_RENT_PUBKEY,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
} from "@solana/web3.js";
import * as multisig from "@sqds/multisig";
import { PROGRAM_AUTHORITY_MULTISIGS } from "../utils/adminApproval.js";
import { createSquadsVaultTxAndProposal } from "../utils/squads.js";

// Creates a multisig transaction that sets a program's IDL from an IDL buffer
// and upgrades the program from a program buffer, and a proposal for it, in the
// devnet multisig or the mainnet ops multisig. Both buffers must already have
// that multisig's vault as their authority.
//
// Usage: proposeProgramUpgrade.ts <devnet|mainnet> <program id> <program buffer> <IDL buffer>

const BPF_LOADER_UPGRADEABLE = new PublicKey(
  "BPFLoaderUpgradeab1e11111111111111111111111",
);
// Anchor's IDL instruction tag, followed by the index of its SetBuffer instruction.
const IDL_SET_BUFFER_DATA = Buffer.from([
  0x40, 0xf4, 0xbc, 0x78, 0xa7, 0xe9, 0x69, 0x0a, 0x03,
]);
// The upgradeable loader's Upgrade instruction.
const UPGRADE_DATA = Buffer.from([3, 0, 0, 0]);

const provider = anchor.AnchorProvider.env();

async function main() {
  const [networkArg, programArg, bufferArg, idlBufferArg] =
    process.argv.slice(2);
  if (
    (networkArg !== "devnet" && networkArg !== "mainnet") ||
    !programArg ||
    !bufferArg ||
    !idlBufferArg
  ) {
    throw new Error(
      "Usage: proposeProgramUpgrade.ts <devnet|mainnet> <program id> <program buffer> <IDL buffer>",
    );
  }
  const multisigPda = PROGRAM_AUTHORITY_MULTISIGS[networkArg];
  const programId = new PublicKey(programArg);
  const buffer = new PublicKey(bufferArg);
  const idlBuffer = new PublicKey(idlBufferArg);
  const wallet = provider.wallet.publicKey;

  const [vault] = multisig.getVaultPda({
    multisigPda,
    index: 0,
  });
  const [programData] = PublicKey.findProgramAddressSync(
    [programId.toBuffer()],
    BPF_LOADER_UPGRADEABLE,
  );
  const [idlBase] = PublicKey.findProgramAddressSync([], programId);
  const idl = await PublicKey.createWithSeed(idlBase, "anchor:idl", programId);

  const setIdlBufferIx = new TransactionInstruction({
    programId,
    keys: [
      // The IDL buffer with the new IDL, with the same authority as the IDL.
      { pubkey: idlBuffer, isSigner: false, isWritable: true },
      // The program's IDL account, which gets the buffer's contents.
      { pubkey: idl, isSigner: false, isWritable: true },
      // The IDL authority: the vault, signing when the proposal executes.
      { pubkey: vault, isSigner: true, isWritable: false },
    ],
    data: IDL_SET_BUFFER_DATA,
  });

  const upgradeIx = new TransactionInstruction({
    programId: BPF_LOADER_UPGRADEABLE,
    keys: [
      // The program data account, which gets the new code.
      { pubkey: programData, isSigner: false, isWritable: true },
      // The program account being upgraded.
      { pubkey: programId, isSigner: false, isWritable: true },
      // The buffer with the new code, with the same authority as the program.
      { pubkey: buffer, isSigner: false, isWritable: true },
      // The spill account: this wallet gets the buffer's rent back.
      { pubkey: wallet, isSigner: false, isWritable: true },
      // The rent sysvar.
      { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
      // The clock sysvar.
      { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
      // The upgrade authority: the vault, signing when the proposal executes.
      { pubkey: vault, isSigner: true, isWritable: false },
    ],
    data: UPGRADE_DATA,
  });

  const multisigAccount = await multisig.accounts.Multisig.fromAccountAddress(
    provider.connection,
    multisigPda,
  );
  const transactionIndex =
    BigInt(multisigAccount.transactionIndex.toString()) + 1n;

  // The IDL instruction goes first, because an upgraded program cannot run
  // again in the same transaction.
  const transactionMessage = new TransactionMessage({
    payerKey: vault,
    recentBlockhash: (await provider.connection.getLatestBlockhash()).blockhash,
    instructions: [setIdlBufferIx, upgradeIx],
  });

  const { vaultTxCreateIx, proposalCreateIx } =
    await createSquadsVaultTxAndProposal(
      multisigPda,
      transactionIndex,
      transactionMessage,
      wallet,
      wallet,
    );

  const signature = await provider.sendAndConfirm(
    new Transaction().add(vaultTxCreateIx, proposalCreateIx),
  );
  const [proposal] = multisig.getProposalPda({
    multisigPda,
    transactionIndex,
  });

  console.log("Multisig:", multisigPda.toBase58());
  console.log("Transaction index:", transactionIndex.toString());
  console.log("Proposal:", proposal.toBase58());
  console.log("Signature:", signature);
}

// Exit explicitly, because the websocket used to confirm the transaction can keep Node running.
main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
