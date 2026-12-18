import {
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  SystemProgram,
} from "@solana/web3.js";
import {
  MAINNET_USDC,
  OtcSaleAccount,
  PriceMath,
  getDaoAddr,
} from "@metadaoproject/programs";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import BN from "bn.js";
import { mintToOverride } from "../litesvm/index.js";

export const DAY_IN_SECONDS = 24 * 60 * 60;

const ONE_BUCK_PRICE = PriceMath.getAmmPrice(1, 6, 6);
const SPOT_LIQUIDITY = 100_000 * 10 ** 6;
// What the test wallet holds after a refill: 100,000,000 USDC.
const TEST_WALLET_USDC = 100_000_000n * 10n ** 6n;

// Counts up from above the range the shared DAO helpers draw their random nonces from, so no two DAOs of the test wallet share an address.
let nextDaoNonce = 1_000_000;

// The terms the tests start from: 400,000 to 1,000,000 tokens for at least 600,000 USDC, priced at least 10% above a TWAP taken over 3 to 7 days and never under 0.90, with 14 days to pay.
export const SALE_TERMS = {
  minBaseAmount: new BN(400_000 * 10 ** 6),
  maxBaseAmount: new BN(1_000_000 * 10 ** 6),
  minQuoteAmount: new BN(600_000 * 10 ** 6),
  minPremiumBps: 1_000,
  minPrice: PriceMath.getAmmPrice(0.9, 6, 6),
  minTwapWindowSeconds: 3 * DAY_IN_SECONDS,
  maxTwapWindowSeconds: 7 * DAY_IN_SECONDS,
  fundingWindowSeconds: 14 * DAY_IN_SECONDS,
  burnUnsold: false,
};

// The price the tests lock: 1.25 USDC per token, above both floors of the starting terms.
export const SALE_PRICE = PriceMath.getAmmPrice(1.25, 6, 6);

// A DAO for a new token. Its spot market holds 100,000 tokens and 100,000 of the quote token, so the token trades at 1.00.
export async function setupDao(
  ctx: Mocha.Context,
  { quoteMint = MAINNET_USDC }: { quoteMint?: PublicKey } = {},
): Promise<{ baseMint: PublicKey; quoteMint: PublicKey; dao: PublicKey }> {
  const baseMint = await ctx.createMint(ctx.payer.publicKey, 6);
  await ctx.mintTo(baseMint, ctx.payer.publicKey, ctx.payer, SPOT_LIQUIDITY);

  // The test wallet already holds USDC. Any other quote token is one it can mint.
  if (!quoteMint.equals(MAINNET_USDC)) {
    await ctx.mintTo(quoteMint, ctx.payer.publicKey, ctx.payer, SPOT_LIQUIDITY);
  }

  const nonce = new BN(nextDaoNonce++);

  await ctx.futarchy
    .initializeDaoIx({
      baseMint,
      quoteMint,
      params: {
        secondsPerProposal: 3 * DAY_IN_SECONDS,
        twapStartDelaySeconds: DAY_IN_SECONDS,
        twapInitialObservation: ONE_BUCK_PRICE,
        twapMaxObservationChangePerUpdate: ONE_BUCK_PRICE.divn(100),
        minQuoteFutarchicLiquidity: new BN(10_000),
        minBaseFutarchicLiquidity: new BN(10_000),
        passThresholdBps: 300,
        nonce,
        initialSpendingLimit: null,
        baseToStake: new BN(0),
        teamSponsoredPassThresholdBps: 300,
        teamAddress: ctx.payer.publicKey,
      },
    })
    .preInstructions([
      ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 }),
    ])
    .rpc();

  const [dao] = getDaoAddr({ nonce, daoCreator: ctx.payer.publicKey });

  await ctx.futarchy
    .provideLiquidityIx({
      dao,
      baseMint,
      quoteMint,
      maxBaseAmount: new BN(SPOT_LIQUIDITY),
      quoteAmount: new BN(SPOT_LIQUIDITY),
    })
    .rpc();

  return { baseMint, quoteMint, dao };
}

// A sale that is waiting for its price, with the starting terms unless overridden. It gets its own DAO, seller and authority.
export async function setupSale(
  ctx: Mocha.Context,
  terms: Partial<typeof SALE_TERMS> = {},
): Promise<{
  baseMint: PublicKey;
  quoteMint: PublicKey;
  dao: PublicKey;
  seller: Keypair;
  authority: Keypair;
  otcSale: PublicKey;
}> {
  const { baseMint, quoteMint, dao } = await setupDao(ctx);
  const saleTerms = { ...SALE_TERMS, ...terms };
  const nonce = new BN(0);

  const seller = Keypair.generate();
  const authority = Keypair.generate();
  await ctx.mintTo(
    baseMint,
    seller.publicKey,
    ctx.payer,
    saleTerms.maxBaseAmount.toNumber(),
  );

  await ctx.otcSale
    .initializeSaleIx({
      ...saleTerms,
      nonce,
      authority: authority.publicKey,
      seller: seller.publicKey,
      dao,
      baseMint,
      quoteMint,
    })
    .signers([seller])
    .rpc();

  const otcSale = ctx.otcSale.getOtcSaleAddress({
    seller: seller.publicKey,
    baseMint,
    quoteMint,
    nonce,
  });

  return { baseMint, quoteMint, dao, seller, authority, otcSale };
}

// A sale whose price was locked at the end of the shortest TWAP window, so its funding window has just opened. The price is 1.25 unless another is given.
export async function setupOpenSale(
  ctx: Mocha.Context,
  terms: Partial<typeof SALE_TERMS> = {},
  price: BN = SALE_PRICE,
) {
  const sale = await setupSale(ctx, terms);
  const saleTerms = { ...SALE_TERMS, ...terms };

  await ctx.advanceBySeconds(saleTerms.minTwapWindowSeconds);
  await ctx.otcSale
    .lockPriceIx({
      price,
      authority: sale.authority.publicKey,
      otcSale: sale.otcSale,
      dao: sale.dao,
    })
    .signers([sale.authority])
    .rpc();

  return sale;
}

// Overwrites the layout version of a stored sale or allocation. It is the two bytes after the 8-byte discriminator.
export async function setAccountVersion(
  ctx: Mocha.Context,
  address: PublicKey,
  version: number,
) {
  const account = await ctx.banksClient.getAccount(address);
  const data = Buffer.from(account.data);
  data.writeUInt16LE(version, 8);

  ctx.context.setAccount(address, { ...account, data });
}

// Overwrites the state of a stored sale, for a state that no instruction can bring it to.
export async function setSaleState(
  ctx: Mocha.Context,
  otcSale: PublicKey,
  state: OtcSaleAccount["state"],
) {
  const account = await ctx.banksClient.getAccount(otcSale);
  const sale = await ctx.otcSale.fetchOtcSale(otcSale);
  const data = await ctx.otcSale.otcSaleProgram.coder.accounts.encode(
    "otcSale",
    { ...sale, state },
  );

  ctx.context.setAccount(otcSale, { ...account, data });
}

// Fills the test wallet back up to 100,000,000 USDC. The USDC a test pays into a sale never comes back to the test wallet.
export async function refillTestWalletUsdc(ctx: Mocha.Context) {
  await mintToOverride(
    ctx.context,
    getAssociatedTokenAddressSync(MAINNET_USDC, ctx.payer.publicKey),
    TEST_WALLET_USDC,
  );
}

// Gives a wallet USDC out of the test wallet's balance, and creates the token account it arrives in.
export async function giveUsdc(
  ctx: Mocha.Context,
  owner: PublicKey,
  amount: number,
) {
  await ctx.createTokenAccount(MAINNET_USDC, owner);
  await ctx.transfer(MAINNET_USDC, ctx.payer, owner, amount);
}

// Gives a new wallet SOL to pay fees and rent with.
export function giveSol(
  ctx: Mocha.Context,
  owner: PublicKey,
  lamports: number,
) {
  ctx.context.setAccount(owner, {
    lamports,
    data: Buffer.alloc(0),
    owner: SystemProgram.programId,
    executable: false,
  });
}
