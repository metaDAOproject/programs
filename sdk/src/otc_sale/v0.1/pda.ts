import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { OTC_SALE_V0_1_PROGRAM_ID } from "../../constants.js";

export const getOtcSaleAddr = ({
  programId = OTC_SALE_V0_1_PROGRAM_ID,
  seller,
  baseMint,
  quoteMint,
  nonce,
}: {
  programId?: PublicKey;
  seller: PublicKey;
  baseMint: PublicKey;
  quoteMint: PublicKey;
  nonce: BN;
}) => {
  return PublicKey.findProgramAddressSync(
    [
      Buffer.from("otc_sale"),
      seller.toBuffer(),
      baseMint.toBuffer(),
      quoteMint.toBuffer(),
      nonce.toArrayLike(Buffer, "le", 8),
    ],
    programId,
  );
};

export const getAllocationAddr = ({
  programId = OTC_SALE_V0_1_PROGRAM_ID,
  otcSale,
  recipient,
}: {
  programId?: PublicKey;
  otcSale: PublicKey;
  recipient: PublicKey;
}) => {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("allocation"), otcSale.toBuffer(), recipient.toBuffer()],
    programId,
  );
};
