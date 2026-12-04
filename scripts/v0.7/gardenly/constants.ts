import { PublicKey } from "@solana/web3.js";

// Token Details
export const TOKEN_SEED = "8b829weSk1WtwOJ8";

// Team Config Details
export const TEAM_ADDRESS = new PublicKey(
  "2MZ7LVb2UQMpQnuQkZKv544NsKuCy7KgecQEeCfmuDY6",
);

export const SPENDING_MEMBERS = [
  new PublicKey("2MZ7LVb2UQMpQnuQkZKv544NsKuCy7KgecQEeCfmuDY6"),
];
export const PERFORMANCE_PACKAGE_GRANTEE = new PublicKey(
  "2MZ7LVb2UQMpQnuQkZKv544NsKuCy7KgecQEeCfmuDY6",
);

// Amount Details
export const MIN_GOAL = 50_000; // 50K USDC
export const SPENDING_LIMIT = 7_500; // 7.5k USDC
export const PERFORMANCE_PACKAGE_TOKEN_AMOUNT = 10; // 10 atoms (0.00001 GARDEN), the program minimum
export const PERFORMANCE_PACKAGE_UNLOCK_MONTHS = 18; // 18 months
export const ADDITIONAL_CARVEOUT = 85_000_000; // 85M GARDEN
export const ADDITIONAL_CARVEOUT_RECIPIENT = new PublicKey(
  "Fm1smfXex9oPfdLkDGHv9yxPQpvrwLLtPNymf1WExHGh",
);
export const METEORA_LIQUIDITY_TOKEN_AMOUNT = 3_000_000; // 3M GARDEN

export const TOKEN_NAME = "Gardenly";
export const TOKEN_SYMBOL = "GARDEN";
export const TOKEN_URI =
  "https://raw.githubusercontent.com/metaDAOproject/programs/refs/heads/develop/scripts/assets/GARDEN/GARDEN.json";
