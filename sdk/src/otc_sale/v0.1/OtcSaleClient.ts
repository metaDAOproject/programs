import { AnchorProvider, Program, utils } from "@anchor-lang/core";
import BN from "bn.js";
import {
  AccountInfo,
  GetProgramAccountsFilter,
  PublicKey,
  SystemProgram,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { OTC_SALE_V0_1_PROGRAM_ID } from "../../constants.js";
import {
  OtcSaleProgram,
  OtcSaleIDL,
  OtcSaleAccount,
  AllocationAccount,
} from "./types/index.js";
import { getAllocationAddr, getOtcSaleAddr } from "./pda.js";
import { getEventAuthorityAddr } from "../../pda.js";

// Byte offsets of the fields a search filters on. They come straight after the version, so they are the same in every layout.
const OTC_SALE_SELLER_OFFSET = 10;
const OTC_SALE_BASE_MINT_OFFSET = 42;
const ALLOCATION_OTC_SALE_OFFSET = 10;
const ALLOCATION_RECIPIENT_OFFSET = 42;

// A price counts quote atoms per base atom, multiplied by this.
const PRICE_SCALE = new BN(10).pow(new BN(12));

export type CreateOtcSaleClientParams = {
  provider: AnchorProvider;
  otcSaleProgramId?: PublicKey;
};

export class OtcSaleClient {
  public readonly provider: AnchorProvider;
  public readonly otcSaleProgram: Program<OtcSaleProgram>;
  public readonly programId: PublicKey;

  constructor(provider: AnchorProvider, otcSaleProgramId: PublicKey) {
    this.provider = provider;
    this.programId = otcSaleProgramId;
    this.otcSaleProgram = new Program<OtcSaleProgram>(
      { ...OtcSaleIDL, address: otcSaleProgramId.toBase58() },
      provider,
    );
  }

  public static createClient(
    createOtcSaleClientParams: CreateOtcSaleClientParams,
  ): OtcSaleClient {
    let { provider, otcSaleProgramId } = createOtcSaleClientParams;

    return new OtcSaleClient(
      provider,
      otcSaleProgramId || OTC_SALE_V0_1_PROGRAM_ID,
    );
  }

  public getProgramId(): PublicKey {
    return this.programId;
  }

  public async fetchOtcSale(
    otcSale: PublicKey,
  ): Promise<OtcSaleAccount | null> {
    return this.otcSaleProgram.account.otcSale.fetchNullable(otcSale);
  }

  public async deserializeOtcSale(
    accountInfo: AccountInfo<Buffer>,
  ): Promise<OtcSaleAccount> {
    return this.otcSaleProgram.coder.accounts.decode(
      "otcSale",
      accountInfo.data,
    );
  }

  public async getOtcSale({
    seller,
    baseMint,
    quoteMint,
    nonce,
  }: {
    seller: PublicKey;
    baseMint: PublicKey;
    quoteMint: PublicKey;
    nonce: BN;
  }): Promise<OtcSaleAccount | null> {
    const otcSale = this.getOtcSaleAddress({
      seller,
      baseMint,
      quoteMint,
      nonce,
    });
    return this.fetchOtcSale(otcSale);
  }

  public async fetchAllocation(
    allocation: PublicKey,
  ): Promise<AllocationAccount | null> {
    return this.otcSaleProgram.account.allocation.fetchNullable(allocation);
  }

  public async deserializeAllocation(
    accountInfo: AccountInfo<Buffer>,
  ): Promise<AllocationAccount> {
    return this.otcSaleProgram.coder.accounts.decode(
      "allocation",
      accountInfo.data,
    );
  }

  public async getAllocation({
    otcSale,
    recipient,
  }: {
    otcSale: PublicKey;
    recipient: PublicKey;
  }): Promise<AllocationAccount | null> {
    const allocation = this.getAllocationAddress({ otcSale, recipient });
    return this.fetchAllocation(allocation);
  }

  // Finds every sale by a seller, of a token, or both. With neither given, returns every sale.
  public async getOtcSales({
    seller,
    baseMint,
  }: {
    seller?: PublicKey;
    baseMint?: PublicKey;
  } = {}): Promise<{ publicKey: PublicKey; account: OtcSaleAccount }[]> {
    const filters: GetProgramAccountsFilter[] = [];

    if (seller && baseMint) {
      filters.push({
        memcmp: {
          offset: OTC_SALE_SELLER_OFFSET,
          bytes: utils.bytes.bs58.encode(
            Buffer.concat([seller.toBuffer(), baseMint.toBuffer()]),
          ),
        },
      });
    } else if (seller) {
      filters.push({
        memcmp: { offset: OTC_SALE_SELLER_OFFSET, bytes: seller.toBase58() },
      });
    } else if (baseMint) {
      filters.push({
        memcmp: {
          offset: OTC_SALE_BASE_MINT_OFFSET,
          bytes: baseMint.toBase58(),
        },
      });
    }

    return this.otcSaleProgram.account.otcSale.all(filters);
  }

  // Finds every allocation of a sale, of a wallet, or both. With neither given, returns every allocation.
  public async getAllocations({
    otcSale,
    recipient,
  }: {
    otcSale?: PublicKey;
    recipient?: PublicKey;
  } = {}): Promise<{ publicKey: PublicKey; account: AllocationAccount }[]> {
    const filters: GetProgramAccountsFilter[] = [];

    if (otcSale && recipient) {
      filters.push({
        memcmp: {
          offset: ALLOCATION_OTC_SALE_OFFSET,
          bytes: utils.bytes.bs58.encode(
            Buffer.concat([otcSale.toBuffer(), recipient.toBuffer()]),
          ),
        },
      });
    } else if (otcSale) {
      filters.push({
        memcmp: {
          offset: ALLOCATION_OTC_SALE_OFFSET,
          bytes: otcSale.toBase58(),
        },
      });
    } else if (recipient) {
      filters.push({
        memcmp: {
          offset: ALLOCATION_RECIPIENT_OFFSET,
          bytes: recipient.toBase58(),
        },
      });
    }

    return this.otcSaleProgram.account.allocation.all(filters);
  }

  // The USDC owed for a token amount at a price, rounded up as the program rounds it.
  public getQuoteOwed({
    baseAmount,
    price,
  }: {
    baseAmount: BN;
    price: BN;
  }): BN {
    return baseAmount.mul(price).add(PRICE_SCALE.subn(1)).div(PRICE_SCALE);
  }

  // The tokens an allocation has bought with what was paid into it, rounded down and never more than its size, as the program works it out.
  public getBaseBought({
    baseAmount,
    quoteFunded,
    price,
  }: {
    baseAmount: BN;
    quoteFunded: BN;
    price: BN;
  }): BN {
    return BN.min(quoteFunded.mul(PRICE_SCALE).div(price), baseAmount);
  }

  public initializeSaleIx({
    nonce,
    authority,
    minBaseAmount,
    maxBaseAmount,
    minQuoteAmount,
    minPremiumBps,
    minPrice,
    minTwapWindowSeconds,
    maxTwapWindowSeconds,
    fundingWindowSeconds,
    burnUnsold,
    seller,
    dao,
    baseMint,
    quoteMint,
    sellerBaseAccount,
    payer = this.provider.publicKey,
  }: {
    nonce: BN;
    authority: PublicKey;
    minBaseAmount: BN;
    maxBaseAmount: BN;
    minQuoteAmount: BN;
    minPremiumBps: number;
    minPrice: BN;
    minTwapWindowSeconds: number;
    maxTwapWindowSeconds: number;
    fundingWindowSeconds: number;
    burnUnsold: boolean;
    seller: PublicKey;
    dao: PublicKey;
    baseMint: PublicKey;
    quoteMint: PublicKey;
    sellerBaseAccount?: PublicKey;
    payer?: PublicKey;
  }) {
    const otcSale = this.getOtcSaleAddress({
      seller,
      baseMint,
      quoteMint,
      nonce,
    });

    const resolvedSellerBaseAccount =
      sellerBaseAccount ??
      getAssociatedTokenAddressSync(baseMint, seller, true);

    return this.otcSaleProgram.methods
      .initializeSale({
        nonce,
        authority,
        minBaseAmount,
        maxBaseAmount,
        minQuoteAmount,
        minPremiumBps,
        minPrice,
        minTwapWindowSeconds,
        maxTwapWindowSeconds,
        fundingWindowSeconds,
        burnUnsold,
      })
      .accountsPartial({
        payer,
        seller,
        baseMint,
        quoteMint,
        dao,
        sellerBaseAccount: resolvedSellerBaseAccount,
        otcSale,
        baseVault: getAssociatedTokenAddressSync(baseMint, otcSale, true),
        quoteVault: getAssociatedTokenAddressSync(quoteMint, otcSale, true),
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      });
  }

  public lockPriceIx({
    price,
    authority,
    otcSale,
    dao,
  }: {
    price: BN;
    authority: PublicKey;
    otcSale: PublicKey;
    dao: PublicKey;
  }) {
    return this.otcSaleProgram.methods.lockPrice({ price }).accountsPartial({
      authority,
      otcSale,
      dao,
    });
  }

  public expireSaleIx({ otcSale }: { otcSale: PublicKey }) {
    return this.otcSaleProgram.methods.expireSale().accountsPartial({
      otcSale,
    });
  }

  public setAllocationIx({
    baseAmount,
    authority,
    otcSale,
    recipient,
    payer = this.provider.publicKey,
  }: {
    baseAmount: BN;
    authority: PublicKey;
    otcSale: PublicKey;
    recipient: PublicKey;
    payer?: PublicKey;
  }) {
    return this.otcSaleProgram.methods
      .setAllocation({ baseAmount })
      .accountsPartial({
        payer,
        authority,
        otcSale,
        recipient,
        allocation: this.getAllocationAddress({ otcSale, recipient }),
        systemProgram: SystemProgram.programId,
      });
  }

  public fundIx({
    quoteAmount,
    otcSale,
    recipient,
    quoteMint,
    funderQuoteAccount,
    funder = this.provider.publicKey,
  }: {
    quoteAmount: BN;
    otcSale: PublicKey;
    recipient: PublicKey;
    quoteMint: PublicKey;
    funderQuoteAccount?: PublicKey;
    funder?: PublicKey;
  }) {
    const resolvedFunderQuoteAccount =
      funderQuoteAccount ??
      getAssociatedTokenAddressSync(quoteMint, funder, true);

    return this.otcSaleProgram.methods.fund({ quoteAmount }).accountsPartial({
      funder,
      otcSale,
      allocation: this.getAllocationAddress({ otcSale, recipient }),
      quoteVault: getAssociatedTokenAddressSync(quoteMint, otcSale, true),
      funderQuoteAccount: resolvedFunderQuoteAccount,
      tokenProgram: TOKEN_PROGRAM_ID,
    });
  }

  public finalizeSaleIx({ otcSale }: { otcSale: PublicKey }) {
    return this.otcSaleProgram.methods.finalizeSale().accountsPartial({
      otcSale,
    });
  }

  public claimIx({
    otcSale,
    recipient,
    baseMint,
    payer = this.provider.publicKey,
  }: {
    otcSale: PublicKey;
    recipient: PublicKey;
    baseMint: PublicKey;
    payer?: PublicKey;
  }) {
    return this.otcSaleProgram.methods.claim().accountsPartial({
      payer,
      otcSale,
      allocation: this.getAllocationAddress({ otcSale, recipient }),
      recipient,
      baseMint,
      baseVault: getAssociatedTokenAddressSync(baseMint, otcSale, true),
      recipientBaseAccount: getAssociatedTokenAddressSync(
        baseMint,
        recipient,
        true,
      ),
      systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
    });
  }

  public refundIx({
    otcSale,
    recipient,
    quoteMint,
    payer = this.provider.publicKey,
  }: {
    otcSale: PublicKey;
    recipient: PublicKey;
    quoteMint: PublicKey;
    payer?: PublicKey;
  }) {
    return this.otcSaleProgram.methods.refund().accountsPartial({
      payer,
      otcSale,
      allocation: this.getAllocationAddress({ otcSale, recipient }),
      recipient,
      quoteMint,
      quoteVault: getAssociatedTokenAddressSync(quoteMint, otcSale, true),
      recipientQuoteAccount: getAssociatedTokenAddressSync(
        quoteMint,
        recipient,
        true,
      ),
      systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
    });
  }

  public settleSellerIx({
    otcSale,
    seller,
    baseMint,
    quoteMint,
    burnUnsold,
    payer = this.provider.publicKey,
  }: {
    otcSale: PublicKey;
    seller: PublicKey;
    baseMint: PublicKey;
    quoteMint: PublicKey;
    burnUnsold: boolean;
    payer?: PublicKey;
  }) {
    return this.otcSaleProgram.methods.settleSeller().accountsPartial({
      payer,
      otcSale,
      seller,
      baseMint,
      quoteMint,
      baseVault: getAssociatedTokenAddressSync(baseMint, otcSale, true),
      quoteVault: getAssociatedTokenAddressSync(quoteMint, otcSale, true),
      // A sale that burns its unsold tokens sends the seller none of them, and the program rejects the account.
      sellerBaseAccount: burnUnsold
        ? null
        : getAssociatedTokenAddressSync(baseMint, seller, true),
      sellerQuoteAccount: getAssociatedTokenAddressSync(
        quoteMint,
        seller,
        true,
      ),
      systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
    });
  }

  public getOtcSaleAddress({
    seller,
    baseMint,
    quoteMint,
    nonce,
  }: {
    seller: PublicKey;
    baseMint: PublicKey;
    quoteMint: PublicKey;
    nonce: BN;
  }): PublicKey {
    return getOtcSaleAddr({
      programId: this.programId,
      seller,
      baseMint,
      quoteMint,
      nonce,
    })[0];
  }

  public getAllocationAddress({
    otcSale,
    recipient,
  }: {
    otcSale: PublicKey;
    recipient: PublicKey;
  }): PublicKey {
    return getAllocationAddr({
      programId: this.programId,
      otcSale,
      recipient,
    })[0];
  }

  public getEventAuthorityAddress(): PublicKey {
    return getEventAuthorityAddr(this.programId)[0];
  }
}
