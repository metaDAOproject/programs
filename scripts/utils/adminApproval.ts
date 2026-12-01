import { AnchorProvider } from "@anchor-lang/core";
import * as multisig from "@sqds/multisig";
import BN from "bn.js";
import {
  AddressLookupTableAccount,
  PublicKey,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
} from "@solana/web3.js";
import { FutarchyClient } from "@metadaoproject/programs/futarchy/v0.6";
import {
  METADAO_MULTISIG_VAULT,
  PERMISSIONLESS_ACCOUNT,
} from "@metadaoproject/programs";
import {
  createSquadsVaultTxAndProposal,
  getSquadsPdasFromDao,
} from "./squads.js";

// MetaDAO operational multisig - its vault 0 (METADAO_MULTISIG_VAULT) is the futarchy admin
export const METADAO_MULTISIG = new PublicKey(
  "8N3Tvc6B1wEVKVC6iD4s6eyaCNqX2ovj2xze2q3Q9DWH",
);

// The multisig whose vault 0 holds the programs' upgrade and IDL authority, per network
export const PROGRAM_AUTHORITY_MULTISIGS = {
  devnet: new PublicKey("J1Muy1RiCnYqFdfm6MBHuurt36zT2RQg1vgL37aHZMNp"),
  mainnet: METADAO_MULTISIG,
};

const SEED_ENQUEUED_APPROVAL = Buffer.from("enqueued_approval");

/**
 * Routes a set of instructions the DAO's squads vault should execute through
 * the admin approval system, as two lazily built transactions:
 *
 * 1. `buildDaoTransaction()` builds the transaction that creates the squads
 *    vault transaction + proposal holding `instructions` on the DAO's
 *    multisig. Sign with the payer and PERMISSIONLESS_ACCOUNT (the creator).
 *    `lookupTable` is the table the instructions' accounts are loaded from,
 *    when they don't fit the vault transaction otherwise.
 * 2. `buildMetadaoTransaction()` (returned by `buildDaoTransaction`) builds
 *    the transaction that creates the squads vault transaction + proposal on
 *    the MetaDAO operational multisig enqueueing the futarchy admin approval
 *    of the DAO proposal. Sign with the payer, which MUST be a member of the
 *    operational multisig with permission to propose transactions.
 *
 * Each builder reads its multisig's next transaction index at call time, so
 * call it right before sending its transaction - an index read earlier can be
 * consumed by someone else's proposal while previous transactions in the flow
 * confirm, making vaultTransactionCreate fail.
 *
 * Each result also carries the instructions its squads transaction holds
 * (`daoInstructions`, `metadaoInstructions`), for probing whether it landed
 * with probeSquadsVaultTransaction.
 *
 * Once the operational multisig approves + executes its transaction, the DAO
 * proposal can be approved + executed permissionlessly via
 * executeMultisigProposalApproval.
 */
export const buildAdminApprovalTransactions = async ({
  provider,
  futarchy,
  dao,
  instructions,
  lookupTable,
  payer,
}: {
  provider: AnchorProvider;
  futarchy: FutarchyClient;
  dao: PublicKey;
  instructions: TransactionInstruction[];
  lookupTable?: AddressLookupTableAccount;
  payer: PublicKey;
}) => {
  const { multisigPda: daoMultisig, vaultPda: daoMultisigVault } =
    await getSquadsPdasFromDao(dao);

  const buildDaoTransaction = async () => {
    const daoMultisigAccount =
      await multisig.accounts.Multisig.fromAccountAddress(
        provider.connection,
        daoMultisig,
      );

    const daoTransactionIndex =
      BigInt(daoMultisigAccount.transactionIndex.toString()) + 1n;

    const daoMessage = new TransactionMessage({
      payerKey: daoMultisigVault,
      recentBlockhash: (await provider.connection.getLatestBlockhash())
        .blockhash,
      instructions,
    });

    const {
      vaultTxCreateIx: daoVaultTxCreateIx,
      proposalCreateIx: daoProposalCreateIx,
    } = await createSquadsVaultTxAndProposal(
      daoMultisig,
      daoTransactionIndex,
      daoMessage,
      payer,
      PERMISSIONLESS_ACCOUNT.publicKey,
      lookupTable && [lookupTable],
    );

    const [daoVaultTransactionPda] = multisig.getTransactionPda({
      multisigPda: daoMultisig,
      index: daoTransactionIndex,
    });

    const [daoProposalPda] = multisig.getProposalPda({
      multisigPda: daoMultisig,
      transactionIndex: daoTransactionIndex,
    });

    const daoTransaction = new Transaction().add(
      daoVaultTxCreateIx,
      daoProposalCreateIx,
    );
    daoTransaction.recentBlockhash = (
      await provider.connection.getLatestBlockhash()
    ).blockhash;
    daoTransaction.feePayer = payer;

    const [enqueuedApprovalPda] = PublicKey.findProgramAddressSync(
      [
        SEED_ENQUEUED_APPROVAL,
        dao.toBuffer(),
        new BN(daoTransactionIndex.toString()).toArrayLike(Buffer, "le", 8),
      ],
      futarchy.futarchy.programId,
    );

    const buildMetadaoTransaction = async () => {
      const metadaoMultisigAccount =
        await multisig.accounts.Multisig.fromAccountAddress(
          provider.connection,
          METADAO_MULTISIG,
        );

      const metadaoTransactionIndex =
        BigInt(metadaoMultisigAccount.transactionIndex.toString()) + 1n;

      // The vault signs as the futarchy admin and pays rent for the enqueued
      // approval account, so it needs to hold a small amount of SOL
      const enqueueApprovalIx = await futarchy.futarchy.methods
        .adminEnqueueMultisigProposalApproval({
          transactionIndex: new BN(daoTransactionIndex.toString()),
        })
        .accountsPartial({
          dao,
          admin: METADAO_MULTISIG_VAULT,
          squadsMultisig: daoMultisig,
          squadsMultisigProposal: daoProposalPda,
          enqueuedApproval: enqueuedApprovalPda,
        })
        .instruction();

      const enqueueApprovalMessage = new TransactionMessage({
        payerKey: METADAO_MULTISIG_VAULT,
        recentBlockhash: (await provider.connection.getLatestBlockhash())
          .blockhash,
        instructions: [enqueueApprovalIx],
      });

      const {
        vaultTxCreateIx: enqueueApprovalVaultTxCreateIx,
        proposalCreateIx: enqueueApprovalProposalCreateIx,
      } = await createSquadsVaultTxAndProposal(
        METADAO_MULTISIG,
        metadaoTransactionIndex,
        enqueueApprovalMessage,
        payer,
        payer,
      );

      const [metadaoVaultTransactionPda] = multisig.getTransactionPda({
        multisigPda: METADAO_MULTISIG,
        index: metadaoTransactionIndex,
      });

      const [metadaoProposalPda] = multisig.getProposalPda({
        multisigPda: METADAO_MULTISIG,
        transactionIndex: metadaoTransactionIndex,
      });

      const metadaoTransaction = new Transaction().add(
        enqueueApprovalVaultTxCreateIx,
        enqueueApprovalProposalCreateIx,
      );
      metadaoTransaction.recentBlockhash = (
        await provider.connection.getLatestBlockhash()
      ).blockhash;
      metadaoTransaction.feePayer = payer;

      return {
        metadaoTransaction,
        metadaoTransactionIndex,
        metadaoVaultTransactionPda,
        metadaoProposalPda,
        metadaoInstructions: [enqueueApprovalIx],
      };
    };

    return {
      daoTransaction,
      daoTransactionIndex,
      daoVaultTransactionPda,
      daoProposalPda,
      enqueuedApprovalPda,
      daoInstructions: instructions,
      buildMetadaoTransaction,
    };
  };

  return { buildDaoTransaction };
};
