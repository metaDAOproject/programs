import type { OtcSale as OtcSaleProgram } from "./otc_sale.js";
import otcSaleIdl from "./otc_sale.json" with { type: "json" };
export type { OtcSaleProgram };
export const OtcSaleIDL = otcSaleIdl as OtcSaleProgram;
