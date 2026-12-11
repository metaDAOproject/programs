import { AnchorProvider, Program } from "@anchor-lang/core";
import BN from "bn.js";
import { PublicKey } from "@solana/web3.js";
import { OTC_SALE_V0_1_PROGRAM_ID } from "../../constants.js";
import { OtcSaleProgram, OtcSaleIDL } from "./types/index.js";
import { getAllocationAddr, getOtcSaleAddr } from "./pda.js";
import { getEventAuthorityAddr } from "../../pda.js";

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
