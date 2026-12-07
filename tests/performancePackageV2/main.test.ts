import initializePerformancePackage from "./unit/initializePerformancePackage.test.js";
import startUnlock from "./unit/startUnlock.test.js";
import completeUnlock from "./unit/completeUnlock.test.js";
import withdrawTokens from "./unit/withdrawTokens.test.js";
import withdrawViaSell from "./unit/withdrawViaSell.test.js";
import changeAuthority from "./unit/changeAuthority.test.js";
import proposeChange from "./unit/proposeChange.test.js";
import executeChange from "./unit/executeChange.test.js";
import closePerformancePackage from "./unit/closePerformancePackage.test.js";
import resizePerformancePackage from "./unit/resizePerformancePackage.test.js";
import resizeChangeRequest from "./unit/resizeChangeRequest.test.js";
import {
  MintGovernorClient,
  PerformancePackageV2Client,
} from "@metadaoproject/programs";
import { LiteSVMProvider } from "../litesvm/index.js";

export default function suite() {
  before(async function () {
    const provider = new LiteSVMProvider(this.context);
    this.mintGovernor = MintGovernorClient.createClient({
      provider: provider as any,
    });
    this.performancePackageV2 = PerformancePackageV2Client.createClient({
      provider: provider as any,
    });
  });

  describe("#initialize_performance_package", initializePerformancePackage);
  describe("#start_unlock", startUnlock);
  describe("#complete_unlock", completeUnlock);
  describe("#withdraw_tokens", withdrawTokens);
  describe("#withdraw_via_sell", withdrawViaSell);
  describe("#change_authority", changeAuthority);
  describe("#propose_change", proposeChange);
  describe("#execute_change", executeChange);
  describe("#close_performance_package", closePerformancePackage);
  describe("#resize_performance_package", resizePerformancePackage);
  describe("#resize_change_request", resizeChangeRequest);
}
