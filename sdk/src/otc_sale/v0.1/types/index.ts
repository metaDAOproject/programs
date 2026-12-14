import { IdlAccounts } from "@anchor-lang/core";

import type { OtcSale as OtcSaleProgram } from "./otc_sale.js";
import otcSaleIdl from "./otc_sale.json" with { type: "json" };
export type { OtcSaleProgram };
export const OtcSaleIDL = otcSaleIdl as OtcSaleProgram;

export type OtcSaleAccount = IdlAccounts<OtcSaleProgram>["otcSale"];
export type AllocationAccount = IdlAccounts<OtcSaleProgram>["allocation"];
