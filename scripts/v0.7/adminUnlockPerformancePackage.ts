import * as anchor from "@anchor-lang/core";
import * as multisig from "@sqds/multisig";
import { PriceBasedPerformancePackageClient } from "@metadaoproject/programs";
import { PublicKey, Transaction, TransactionMessage } from "@solana/web3.js";
import BN from "bn.js";
import { PROGRAM_AUTHORITY_MULTISIGS } from "../utils/adminApproval.js";
import {
  createSquadsVaultTxAndProposal,
  probeSquadsVaultTransaction,
} from "../utils/squads.js";

// Set the network and performance package address before running the script
const network: "devnet" | "mainnet" = "devnet";
const performancePackage = new PublicKey("");

// Set the price in quote atoms per base atom times 10^12, e.g. new BN("2000000000000")
const price: BN | undefined = undefined;

// Preview by default. Set createProposal to true to propose the unlock in Squads.
const createProposal = false;

// Set the Squads transaction index (e.g. 13n) to verify an existing proposal.
// Checking a transaction never creates a new proposal.
const transactionIndexToCheck: bigint | undefined = undefined;

const provider = anchor.AnchorProvider.env();

// The payer must be able to propose transactions on MetaDAO's multisig
const payer = provider.wallet["payer"];

const priceBasedPerformancePackage =
  PriceBasedPerformancePackageClient.createClient({ provider });

const metadaoSquadsMultisig = PROGRAM_AUTHORITY_MULTISIGS[network];
const [metadaoSquadsMultisigVault] = multisig.getVaultPda({
  multisigPda: metadaoSquadsMultisig,
  index: 0,
});

export const adminUnlockPerformancePackage = async () => {
  if (price === undefined) {
    throw new Error("Set the unlock price before running the script.");
  }

  const adminUnlockIx = await priceBasedPerformancePackage
    .adminUnlockIx({
      performancePackage,
      admin: metadaoSquadsMultisigVault,
      price,
    })
    .instruction();

  // Verify the stored instruction before showing its effect on the current package
  if (transactionIndexToCheck !== undefined) {
    const [vaultTransaction] = multisig.getTransactionPda({
      multisigPda: metadaoSquadsMultisig,
      index: transactionIndexToCheck,
    });
    const status = await probeSquadsVaultTransaction(
      provider.connection,
      vaultTransaction,
      [adminUnlockIx],
    );
    if (status !== "landed") {
      throw new Error(
        "Squads transaction is missing or its instructions differ.",
      );
    }
    console.log("Matched Squads transaction:", vaultTransaction.toBase58());
  }

  const performancePackageAccount =
    await priceBasedPerformancePackage.getPerformancePackage(
      performancePackage,
    );

  console.log("Admin vault:", metadaoSquadsMultisigVault.toBase58());
  console.log("Performance package:", performancePackage.toBase58());
  console.log("Sequence number:", performancePackageAccount.seqNum.toString());
  console.log("Recipient:", performancePackageAccount.recipient.toBase58());
  console.log("Token mint:", performancePackageAccount.tokenMint.toBase58());
  console.log(
    "Earliest execution (Unix seconds):",
    performancePackageAccount.minUnlockTimestamp.toString(),
  );
  console.log(
    "Unlock price (quote atoms per base atom × 10^12):",
    price.toString(),
  );

  let newlyUnlockedAmount = new BN(0);
  for (const [index, tranche] of performancePackageAccount.tranches.entries()) {
    if (!tranche.isUnlocked && tranche.priceThreshold.lte(price)) {
      newlyUnlockedAmount = newlyUnlockedAmount.add(tranche.tokenAmount);
      console.log(
        `Tranche ${index + 1} at ${tranche.priceThreshold} unlocks ${tranche.tokenAmount} atoms`,
      );
    }
  }
  console.log("Newly unlocked token atoms:", newlyUnlockedAmount.toString());

  const { unlocking } = performancePackageAccount.state;
  if (unlocking) {
    console.warn(
      `Execution ends the TWAP started at ${unlocking.startTimestamp}, even if zero tokens unlock.`,
    );
  }

  if (!createProposal || transactionIndexToCheck !== undefined) return;

  // Create the vault transaction and proposal together
  const metadaoSquadsMultisigAccount =
    await multisig.accounts.Multisig.fromAccountAddress(
      provider.connection,
      metadaoSquadsMultisig,
    );
  const transactionIndex =
    BigInt(metadaoSquadsMultisigAccount.transactionIndex.toString()) + 1n;

  const transactionMessage = new TransactionMessage({
    instructions: [adminUnlockIx],
    payerKey: metadaoSquadsMultisigVault,
    recentBlockhash: (await provider.connection.getLatestBlockhash()).blockhash,
  });

  const { vaultTxCreateIx, proposalCreateIx } =
    await createSquadsVaultTxAndProposal(
      metadaoSquadsMultisig,
      transactionIndex,
      transactionMessage,
      payer.publicKey,
      payer.publicKey,
    );

  const signature = await provider.sendAndConfirm(
    new Transaction().add(vaultTxCreateIx, proposalCreateIx),
  );
  console.log("Transaction signature:", signature);
  console.log("Proposal index:", transactionIndex.toString());
  console.log(
    `Set createProposal to false and transactionIndexToCheck to ${transactionIndex}n, then rerun before approving in Squads.`,
  );
};

adminUnlockPerformancePackage().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
