import { MAINNET_USDC, OtcSaleClient } from "@metadaoproject/programs";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { LiteSVMProvider, mintToOverride } from "../litesvm/index.js";
import initializeSale from "./unit/initializeSale.test.js";
import lockPrice from "./unit/lockPrice.test.js";
import expireSale from "./unit/expireSale.test.js";
import setAllocation from "./unit/setAllocation.test.js";
import fund from "./unit/fund.test.js";
import finalizeSale from "./unit/finalizeSale.test.js";
import claim from "./unit/claim.test.js";
import refund from "./unit/refund.test.js";
import settleSeller from "./unit/settleSeller.test.js";

// What the test wallet holds at the start of every test: 100,000,000 USDC.
const TEST_WALLET_USDC = 100_000_000n * 10n ** 6n;

export default function suite() {
  before(async function () {
    const provider = new LiteSVMProvider(this.context);
    this.otcSale = OtcSaleClient.createClient({
      provider: provider as any,
    });
  });

  // The USDC a test pays into a sale never comes back to the test wallet, so each test starts with the wallet full again.
  beforeEach(async function () {
    await mintToOverride(
      this.context,
      getAssociatedTokenAddressSync(MAINNET_USDC, this.payer.publicKey),
      TEST_WALLET_USDC,
    );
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
