/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/otc_sale.json`.
 */
export type OtcSale = {
  address: "otcNuxN4CLCuv8pfudGC8F72cThgNXda4w3qJ4Gs7T4";
  metadata: {
    name: "otcSale";
    version: "0.1.0";
    spec: "0.1.0";
    description: "Sells a block of a project's tokens to named buyers for USDC, at one price checked against the market's average.";
  };
  instructions: [];
};
