import { AnchorProvider, Program } from "@anchor-lang/core";
import {
  AccountInfo,
  ComputeBudgetProgram,
  PublicKey,
  SystemProgram,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import BN from "bn.js";
import {
  FUTARCHY_V0_6_PROGRAM_ID,
  PERFORMANCE_PACKAGE_V2_PROGRAM_ID,
  MINT_GOVERNOR_V0_7_PROGRAM_ID,
} from "../../constants.js";
import { getPerformancePackageV2Addr, getChangeRequestV2Addr } from "./pda.js";
import { getEventAuthorityAddr } from "../../pda.js";
import {
  PerformancePackageV2Program,
  PerformancePackageV2IDL,
} from "./types/index.js";
import type {
  PerformancePackageV2Account,
  PerformancePackageV2ChangeRequestAccount,
  PerformancePackageV2LimitsParams,
  PerformancePackageV2OracleReader,
  PerformancePackageV2RewardFunction,
  PerformancePackageV2UnlockTerms,
} from "./types/index.js";

const MAX_U64 = new BN("18446744073709551615");

// A sale while the Dao has a live proposal can use about 460,000 compute units, well over the default 200,000.
const WITHDRAW_VIA_SELL_COMPUTE_UNITS = 600_000;

export type CreatePerformancePackageV2ClientParams = {
  provider: AnchorProvider;
  programId?: PublicKey;
};

export class PerformancePackageV2Client {
  public readonly provider: AnchorProvider;
  public readonly program: Program<PerformancePackageV2Program>;
  public readonly programId: PublicKey;

  constructor(provider: AnchorProvider, programId: PublicKey) {
    this.provider = provider;
    this.programId = programId;
    this.program = new Program<PerformancePackageV2Program>(
      { ...PerformancePackageV2IDL, address: programId.toBase58() },
      provider,
    );
  }

  public static createClient(
    params: CreatePerformancePackageV2ClientParams,
  ): PerformancePackageV2Client {
    const { provider, programId } = params;
    return new PerformancePackageV2Client(
      provider,
      programId || PERFORMANCE_PACKAGE_V2_PROGRAM_ID,
    );
  }

  getPerformancePackageAddr(createKey: PublicKey): [PublicKey, number] {
    return getPerformancePackageV2Addr({
      programId: this.programId,
      createKey,
    });
  }

  getChangeRequestAddr(
    performancePackage: PublicKey,
    proposer: PublicKey,
    pdaNonce: number,
  ): [PublicKey, number] {
    return getChangeRequestV2Addr({
      programId: this.programId,
      performancePackage,
      proposer,
      pdaNonce,
    });
  }

  async fetchPerformancePackage(
    performancePackage: PublicKey,
  ): Promise<PerformancePackageV2Account | null> {
    return this.program.account.performancePackage.fetchNullable(
      performancePackage,
    );
  }

  async deserializePerformancePackage(
    accountInfo: AccountInfo<Buffer>,
  ): Promise<PerformancePackageV2Account> {
    return this.program.coder.accounts.decode(
      "performancePackage",
      accountInfo.data,
    );
  }

  async fetchChangeRequest(
    changeRequest: PublicKey,
  ): Promise<PerformancePackageV2ChangeRequestAccount | null> {
    return this.program.account.changeRequest.fetchNullable(changeRequest);
  }

  async deserializeChangeRequest(
    accountInfo: AccountInfo<Buffer>,
  ): Promise<PerformancePackageV2ChangeRequestAccount> {
    return this.program.coder.accounts.decode(
      "changeRequest",
      accountInfo.data,
    );
  }

  // Withdrawal limits need a FutarchyTwap oracle reader; without them the package is uncapped.
  initializePerformancePackageIx({
    createKey,
    mint,
    mintGovernor,
    mintAuthority,
    authority,
    recipient,
    payer = this.provider.publicKey,
    oracleReader,
    rewardFunction,
    minUnlockTimestamp,
    withdrawalLimits = null,
  }: {
    createKey: PublicKey;
    mint: PublicKey;
    mintGovernor: PublicKey;
    mintAuthority: PublicKey;
    authority: PublicKey;
    recipient: PublicKey;
    payer?: PublicKey;
    oracleReader: PerformancePackageV2OracleReader;
    rewardFunction: PerformancePackageV2RewardFunction;
    minUnlockTimestamp: BN;
    withdrawalLimits?: PerformancePackageV2LimitsParams | null;
  }) {
    const [performancePackage] = this.getPerformancePackageAddr(createKey);

    return this.program.methods
      .initializePerformancePackage({
        oracleReader,
        rewardFunction,
        minUnlockTimestamp,
        withdrawalLimits,
      })
      .accountsPartial({
        performancePackage,
        mint,
        mintGovernor,
        mintAuthority,
        createKey,
        authority,
        recipient,
        payer,
        systemProgram: SystemProgram.programId,
      });
  }

  startUnlockIx({
    performancePackage,
    signer = this.provider.publicKey,
    dao,
  }: {
    performancePackage: PublicKey;
    signer?: PublicKey;
    dao?: PublicKey;
  }) {
    const builder = this.program.methods.startUnlock().accountsPartial({
      performancePackage,
      signer,
    });

    if (dao) {
      return builder.remainingAccounts([
        { pubkey: dao, isSigner: false, isWritable: false },
      ]);
    }

    return builder;
  }

  completeUnlockIx({
    performancePackage,
    signer = this.provider.publicKey,
    dao,
  }: {
    performancePackage: PublicKey;
    signer?: PublicKey;
    dao?: PublicKey;
  }) {
    const builder = this.program.methods.completeUnlock().accountsPartial({
      performancePackage,
      signer,
    });

    if (dao) {
      return builder.remainingAccounts([
        { pubkey: dao, isSigner: false, isWritable: false },
      ]);
    }

    return builder;
  }

  // The Dao is only read while withdrawal limits are active.
  withdrawTokensIx({
    performancePackage,
    mint,
    mintGovernor,
    mintAuthority,
    recipient,
    amount,
    maxQuoteValue = MAX_U64,
    dao = null,
    payer = this.provider.publicKey,
  }: {
    performancePackage: PublicKey;
    mint: PublicKey;
    mintGovernor: PublicKey;
    mintAuthority: PublicKey;
    recipient: PublicKey;
    amount: BN;
    maxQuoteValue?: BN;
    dao?: PublicKey | null;
    payer?: PublicKey;
  }) {
    const [mintGovernorEventAuthority] = getEventAuthorityAddr(
      MINT_GOVERNOR_V0_7_PROGRAM_ID,
    );

    return this.program.methods
      .withdrawTokens({ amount, maxQuoteValue })
      .accountsPartial({
        performancePackage,
        dao,
        mintGovernor,
        mintAuthority,
        mint,
        recipientTokenAccount: getAssociatedTokenAddressSync(
          mint,
          recipient,
          true,
        ),
        recipient,
        payer,
        mintGovernorProgram: MINT_GOVERNOR_V0_7_PROGRAM_ID,
        mintGovernorEventAuthority,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      });
  }

  // Mints `amount` to the recipient and sells it into the Dao's spot pool in one instruction; the proceeds land in the recipient's quote ATA.
  withdrawViaSellIx({
    performancePackage,
    dao,
    mint,
    quoteMint,
    mintGovernor,
    mintAuthority,
    recipient,
    amount,
    minQuoteOut,
    payer = this.provider.publicKey,
  }: {
    performancePackage: PublicKey;
    dao: PublicKey;
    mint: PublicKey;
    quoteMint: PublicKey;
    mintGovernor: PublicKey;
    mintAuthority: PublicKey;
    recipient: PublicKey;
    amount: BN;
    minQuoteOut: BN;
    payer?: PublicKey;
  }) {
    const [mintGovernorEventAuthority] = getEventAuthorityAddr(
      MINT_GOVERNOR_V0_7_PROGRAM_ID,
    );
    const [futarchyEventAuthority] = getEventAuthorityAddr(
      FUTARCHY_V0_6_PROGRAM_ID,
    );

    return this.program.methods
      .withdrawViaSell({ amount, minQuoteOut })
      .accountsPartial({
        performancePackage,
        dao,
        mintGovernor,
        mintAuthority,
        mint,
        quoteMint,
        ammBaseVault: getAssociatedTokenAddressSync(mint, dao, true),
        ammQuoteVault: getAssociatedTokenAddressSync(quoteMint, dao, true),
        recipientTokenAccount: getAssociatedTokenAddressSync(
          mint,
          recipient,
          true,
        ),
        recipientQuoteAccount: getAssociatedTokenAddressSync(
          quoteMint,
          recipient,
          true,
        ),
        recipient,
        payer,
        mintGovernorProgram: MINT_GOVERNOR_V0_7_PROGRAM_ID,
        mintGovernorEventAuthority,
        futarchyProgram: FUTARCHY_V0_6_PROGRAM_ID,
        futarchyEventAuthority,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      })
      .preInstructions([
        ComputeBudgetProgram.setComputeUnitLimit({
          units: WITHDRAW_VIA_SELL_COMPUTE_UNITS,
        }),
      ]);
  }

  changeAuthorityIx({
    performancePackage,
    authority = this.provider.publicKey,
    newAuthority,
  }: {
    performancePackage: PublicKey;
    authority?: PublicKey;
    newAuthority: PublicKey;
  }) {
    return this.program.methods.changeAuthority().accountsPartial({
      performancePackage,
      authority,
      newAuthority,
    });
  }

  // Unlock terms replace the cliff and the withdrawal limits together; `limits: null` leaves the package uncapped.
  proposeChangeIx({
    performancePackage,
    proposer = this.provider.publicKey,
    payer = this.provider.publicKey,
    pdaNonce,
    newRecipient = null,
    newOracleReader = null,
    newRewardFunction = null,
    newUnlockTerms = null,
  }: {
    performancePackage: PublicKey;
    proposer?: PublicKey;
    payer?: PublicKey;
    pdaNonce: number;
    newRecipient?: PublicKey | null;
    newOracleReader?: PerformancePackageV2OracleReader | null;
    newRewardFunction?: PerformancePackageV2RewardFunction | null;
    newUnlockTerms?: PerformancePackageV2UnlockTerms | null;
  }) {
    const [changeRequest] = this.getChangeRequestAddr(
      performancePackage,
      proposer,
      pdaNonce,
    );

    return this.program.methods
      .proposeChange({
        pdaNonce,
        newRecipient,
        newOracleReader,
        newRewardFunction,
        newUnlockTerms,
      })
      .accountsPartial({
        performancePackage,
        changeRequest,
        proposer,
        payer,
        systemProgram: SystemProgram.programId,
      });
  }

  executeChangeIx({
    performancePackage,
    changeRequest,
    executor = this.provider.publicKey,
    rentDestination = this.provider.publicKey,
  }: {
    performancePackage: PublicKey;
    changeRequest: PublicKey;
    executor?: PublicKey;
    rentDestination?: PublicKey;
  }) {
    return this.program.methods.executeChange().accountsPartial({
      performancePackage,
      changeRequest,
      executor,
      rentDestination,
    });
  }

  // Closing first mints whatever the recipient has unlocked but not yet withdrawn, unless the mint has no authority and can never mint again.
  closePerformancePackageIx({
    performancePackage,
    mint,
    mintGovernor,
    mintAuthority,
    recipient,
    admin = this.provider.publicKey,
    rentDestination = this.provider.publicKey,
    recipientTokenAccount,
  }: {
    performancePackage: PublicKey;
    mint: PublicKey;
    mintGovernor: PublicKey;
    mintAuthority: PublicKey;
    recipient: PublicKey;
    admin?: PublicKey;
    rentDestination?: PublicKey;
    /** A token account owned by the recipient to pay into instead of their ATA */
    recipientTokenAccount?: PublicKey;
  }) {
    const [mintGovernorEventAuthority] = getEventAuthorityAddr(
      MINT_GOVERNOR_V0_7_PROGRAM_ID,
    );
    const recipientAta = getAssociatedTokenAddressSync(mint, recipient, true);

    const builder = this.program.methods
      .closePerformancePackage()
      .accountsPartial({
        performancePackage,
        admin,
        rentDestination,
        recipient,
        recipientTokenAccount: recipientTokenAccount ?? recipientAta,
        mint,
        mintGovernor,
        mintAuthority,
        tokenProgram: TOKEN_PROGRAM_ID,
        mintGovernorProgram: MINT_GOVERNOR_V0_7_PROGRAM_ID,
        mintGovernorEventAuthority,
      });

    if (recipientTokenAccount) {
      return builder;
    }

    // Create the recipient's ATA in the same transaction, paid by the admin
    return builder.preInstructions([
      createAssociatedTokenAccountIdempotentInstruction(
        admin,
        recipientAta,
        recipient,
        mint,
      ),
    ]);
  }

  resizePerformancePackageIx({
    performancePackage,
    payer = this.provider.publicKey,
  }: {
    performancePackage: PublicKey;
    payer?: PublicKey;
  }) {
    return this.program.methods.resizePerformancePackage().accountsPartial({
      performancePackage,
      payer,
      systemProgram: SystemProgram.programId,
    });
  }

  resizeChangeRequestIx({
    changeRequest,
    payer = this.provider.publicKey,
  }: {
    changeRequest: PublicKey;
    payer?: PublicKey;
  }) {
    return this.program.methods.resizeChangeRequest().accountsPartial({
      changeRequest,
      payer,
      systemProgram: SystemProgram.programId,
    });
  }
}
