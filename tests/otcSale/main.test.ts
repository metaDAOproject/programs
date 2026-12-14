import { OtcSaleClient } from "@metadaoproject/programs";
import { LiteSVMProvider } from "../litesvm/index.js";
import initializeSale from "./unit/initializeSale.test.js";
import lockPrice from "./unit/lockPrice.test.js";

export default function suite() {
  before(async function () {
    const provider = new LiteSVMProvider(this.context);
    this.otcSale = OtcSaleClient.createClient({
      provider: provider as any,
    });
  });

  describe("#initialize_sale", initializeSale);
  describe("#lock_price", lockPrice);
}
