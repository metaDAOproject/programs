import { OtcSaleClient } from "@metadaoproject/programs";
import { LiteSVMProvider } from "../litesvm/index.js";
import { refillTestWalletUsdc } from "./utils.js";
import initializeSale from "./unit/initializeSale.test.js";
import lockPrice from "./unit/lockPrice.test.js";
import expireSale from "./unit/expireSale.test.js";
import setAllocation from "./unit/setAllocation.test.js";
import fund from "./unit/fund.test.js";
import finalizeSale from "./unit/finalizeSale.test.js";
import claim from "./unit/claim.test.js";
import refund from "./unit/refund.test.js";
import settleSeller from "./unit/settleSeller.test.js";

export default function suite() {
  before(async function () {
    const provider = new LiteSVMProvider(this.context);
    this.otcSale = OtcSaleClient.createClient({
      provider: provider as any,
    });
  });

  beforeEach(async function () {
    await refillTestWalletUsdc(this);
  });

  describe("#initialize_sale", initializeSale);
  describe("#lock_price", lockPrice);
  describe("#expire_sale", expireSale);
  describe("#set_allocation", setAllocation);
  describe("#fund", fund);
  describe("#finalize_sale", finalizeSale);
  describe("#claim", claim);
  describe("#refund", refund);
  describe("#settle_seller", settleSeller);
}
