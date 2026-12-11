import { OtcSaleClient } from "@metadaoproject/programs";
import { LiteSVMProvider } from "../litesvm/index.js";

export default function suite() {
  before(async function () {
    const provider = new LiteSVMProvider(this.context);
    this.otcSale = OtcSaleClient.createClient({
      provider: provider as any,
    });
  });
}
