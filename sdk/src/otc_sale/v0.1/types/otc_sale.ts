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
  instructions: [
    {
      name: "claim";
      discriminator: [62, 198, 214, 193, 213, 159, 108, 210];
      accounts: [
        {
          name: "payer";
          writable: true;
          signer: true;
        },
        {
          name: "otcSale";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [111, 116, 99, 95, 115, 97, 108, 101];
              },
              {
                kind: "account";
                path: "otc_sale.seller";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.base_mint";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.quote_mint";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.nonce";
                account: "otcSale";
              },
            ];
          };
        },
        {
          name: "allocation";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [97, 108, 108, 111, 99, 97, 116, 105, 111, 110];
              },
              {
                kind: "account";
                path: "otcSale";
              },
              {
                kind: "account";
                path: "allocation.recipient";
                account: "allocation";
              },
            ];
          };
        },
        {
          name: "recipient";
          relations: ["allocation"];
        },
        {
          name: "baseMint";
          relations: ["otcSale"];
        },
        {
          name: "baseVault";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "account";
                path: "otcSale";
              },
              {
                kind: "const";
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: "account";
                path: "baseMint";
              },
            ];
            program: {
              kind: "const";
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: "recipientBaseAccount";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "account";
                path: "recipient";
              },
              {
                kind: "const";
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: "account";
                path: "baseMint";
              },
            ];
            program: {
              kind: "const";
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: "systemProgram";
          address: "11111111111111111111111111111111";
        },
        {
          name: "tokenProgram";
          address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
        },
        {
          name: "associatedTokenProgram";
          address: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
        },
        {
          name: "eventAuthority";
          pda: {
            seeds: [
              {
                kind: "const";
                value: [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121,
                ];
              },
            ];
          };
        },
        {
          name: "program";
        },
      ];
      args: [];
    },
    {
      name: "expireSale";
      discriminator: [155, 119, 216, 21, 137, 68, 67, 234];
      accounts: [
        {
          name: "otcSale";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [111, 116, 99, 95, 115, 97, 108, 101];
              },
              {
                kind: "account";
                path: "otc_sale.seller";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.base_mint";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.quote_mint";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.nonce";
                account: "otcSale";
              },
            ];
          };
        },
        {
          name: "eventAuthority";
          pda: {
            seeds: [
              {
                kind: "const";
                value: [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121,
                ];
              },
            ];
          };
        },
        {
          name: "program";
        },
      ];
      args: [];
    },
    {
      name: "finalizeSale";
      discriminator: [62, 138, 254, 160, 192, 113, 177, 58];
      accounts: [
        {
          name: "otcSale";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [111, 116, 99, 95, 115, 97, 108, 101];
              },
              {
                kind: "account";
                path: "otc_sale.seller";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.base_mint";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.quote_mint";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.nonce";
                account: "otcSale";
              },
            ];
          };
        },
        {
          name: "eventAuthority";
          pda: {
            seeds: [
              {
                kind: "const";
                value: [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121,
                ];
              },
            ];
          };
        },
        {
          name: "program";
        },
      ];
      args: [];
    },
    {
      name: "fund";
      discriminator: [218, 188, 111, 221, 152, 113, 174, 7];
      accounts: [
        {
          name: "funder";
          signer: true;
        },
        {
          name: "otcSale";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [111, 116, 99, 95, 115, 97, 108, 101];
              },
              {
                kind: "account";
                path: "otc_sale.seller";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.base_mint";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.quote_mint";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.nonce";
                account: "otcSale";
              },
            ];
          };
        },
        {
          name: "allocation";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [97, 108, 108, 111, 99, 97, 116, 105, 111, 110];
              },
              {
                kind: "account";
                path: "otcSale";
              },
              {
                kind: "account";
                path: "allocation.recipient";
                account: "allocation";
              },
            ];
          };
        },
        {
          name: "quoteVault";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "account";
                path: "otcSale";
              },
              {
                kind: "const";
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: "account";
                path: "otc_sale.quote_mint";
                account: "otcSale";
              },
            ];
            program: {
              kind: "const";
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: "funderQuoteAccount";
          writable: true;
        },
        {
          name: "tokenProgram";
          address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
        },
        {
          name: "eventAuthority";
          pda: {
            seeds: [
              {
                kind: "const";
                value: [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121,
                ];
              },
            ];
          };
        },
        {
          name: "program";
        },
      ];
      args: [
        {
          name: "args";
          type: {
            defined: {
              name: "fundArgs";
            };
          };
        },
      ];
    },
    {
      name: "initializeSale";
      discriminator: [208, 103, 34, 154, 179, 6, 125, 208];
      accounts: [
        {
          name: "payer";
          writable: true;
          signer: true;
        },
        {
          name: "seller";
          signer: true;
        },
        {
          name: "baseMint";
          relations: ["dao"];
        },
        {
          name: "quoteMint";
          address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
          relations: ["dao"];
        },
        {
          name: "dao";
          docs: ["The futarchy DAO whose spot market prices the token."];
        },
        {
          name: "sellerBaseAccount";
          writable: true;
        },
        {
          name: "otcSale";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [111, 116, 99, 95, 115, 97, 108, 101];
              },
              {
                kind: "account";
                path: "seller";
              },
              {
                kind: "account";
                path: "baseMint";
              },
              {
                kind: "account";
                path: "quoteMint";
              },
              {
                kind: "arg";
                path: "args.nonce";
              },
            ];
          };
        },
        {
          name: "baseVault";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "account";
                path: "otcSale";
              },
              {
                kind: "const";
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: "account";
                path: "baseMint";
              },
            ];
            program: {
              kind: "const";
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: "quoteVault";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "account";
                path: "otcSale";
              },
              {
                kind: "const";
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: "account";
                path: "quoteMint";
              },
            ];
            program: {
              kind: "const";
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: "systemProgram";
          address: "11111111111111111111111111111111";
        },
        {
          name: "tokenProgram";
          address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
        },
        {
          name: "associatedTokenProgram";
          address: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
        },
        {
          name: "eventAuthority";
          pda: {
            seeds: [
              {
                kind: "const";
                value: [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121,
                ];
              },
            ];
          };
        },
        {
          name: "program";
        },
      ];
      args: [
        {
          name: "args";
          type: {
            defined: {
              name: "initializeSaleArgs";
            };
          };
        },
      ];
    },
    {
      name: "lockPrice";
      discriminator: [244, 111, 220, 141, 59, 51, 182, 226];
      accounts: [
        {
          name: "authority";
          signer: true;
          relations: ["otcSale"];
        },
        {
          name: "otcSale";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [111, 116, 99, 95, 115, 97, 108, 101];
              },
              {
                kind: "account";
                path: "otc_sale.seller";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.base_mint";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.quote_mint";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.nonce";
                account: "otcSale";
              },
            ];
          };
        },
        {
          name: "dao";
          docs: ["The futarchy DAO whose spot market prices the token."];
          relations: ["otcSale"];
        },
        {
          name: "eventAuthority";
          pda: {
            seeds: [
              {
                kind: "const";
                value: [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121,
                ];
              },
            ];
          };
        },
        {
          name: "program";
        },
      ];
      args: [
        {
          name: "args";
          type: {
            defined: {
              name: "lockPriceArgs";
            };
          };
        },
      ];
    },
    {
      name: "refund";
      discriminator: [2, 96, 183, 251, 63, 208, 46, 46];
      accounts: [
        {
          name: "payer";
          writable: true;
          signer: true;
        },
        {
          name: "otcSale";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [111, 116, 99, 95, 115, 97, 108, 101];
              },
              {
                kind: "account";
                path: "otc_sale.seller";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.base_mint";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.quote_mint";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.nonce";
                account: "otcSale";
              },
            ];
          };
        },
        {
          name: "allocation";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [97, 108, 108, 111, 99, 97, 116, 105, 111, 110];
              },
              {
                kind: "account";
                path: "otcSale";
              },
              {
                kind: "account";
                path: "allocation.recipient";
                account: "allocation";
              },
            ];
          };
        },
        {
          name: "recipient";
          relations: ["allocation"];
        },
        {
          name: "quoteMint";
          relations: ["otcSale"];
        },
        {
          name: "quoteVault";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "account";
                path: "otcSale";
              },
              {
                kind: "const";
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: "account";
                path: "quoteMint";
              },
            ];
            program: {
              kind: "const";
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: "recipientQuoteAccount";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "account";
                path: "recipient";
              },
              {
                kind: "const";
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: "account";
                path: "quoteMint";
              },
            ];
            program: {
              kind: "const";
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: "systemProgram";
          address: "11111111111111111111111111111111";
        },
        {
          name: "tokenProgram";
          address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
        },
        {
          name: "associatedTokenProgram";
          address: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
        },
        {
          name: "eventAuthority";
          pda: {
            seeds: [
              {
                kind: "const";
                value: [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121,
                ];
              },
            ];
          };
        },
        {
          name: "program";
        },
      ];
      args: [];
    },
    {
      name: "setAllocation";
      discriminator: [119, 81, 22, 4, 114, 187, 23, 145];
      accounts: [
        {
          name: "payer";
          writable: true;
          signer: true;
        },
        {
          name: "authority";
          signer: true;
          relations: ["otcSale"];
        },
        {
          name: "otcSale";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [111, 116, 99, 95, 115, 97, 108, 101];
              },
              {
                kind: "account";
                path: "otc_sale.seller";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.base_mint";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.quote_mint";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.nonce";
                account: "otcSale";
              },
            ];
          };
        },
        {
          name: "recipient";
        },
        {
          name: "allocation";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [97, 108, 108, 111, 99, 97, 116, 105, 111, 110];
              },
              {
                kind: "account";
                path: "otcSale";
              },
              {
                kind: "account";
                path: "recipient";
              },
            ];
          };
        },
        {
          name: "systemProgram";
          address: "11111111111111111111111111111111";
        },
        {
          name: "eventAuthority";
          pda: {
            seeds: [
              {
                kind: "const";
                value: [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121,
                ];
              },
            ];
          };
        },
        {
          name: "program";
        },
      ];
      args: [
        {
          name: "args";
          type: {
            defined: {
              name: "setAllocationArgs";
            };
          };
        },
      ];
    },
    {
      name: "settleSeller";
      discriminator: [66, 139, 161, 78, 224, 114, 2, 163];
      accounts: [
        {
          name: "payer";
          writable: true;
          signer: true;
        },
        {
          name: "otcSale";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [111, 116, 99, 95, 115, 97, 108, 101];
              },
              {
                kind: "account";
                path: "otc_sale.seller";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.base_mint";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.quote_mint";
                account: "otcSale";
              },
              {
                kind: "account";
                path: "otc_sale.nonce";
                account: "otcSale";
              },
            ];
          };
        },
        {
          name: "seller";
          relations: ["otcSale"];
        },
        {
          name: "baseMint";
          docs: ["Writable because burning unsold tokens lowers its supply."];
          writable: true;
          relations: ["otcSale"];
        },
        {
          name: "quoteMint";
          relations: ["otcSale"];
        },
        {
          name: "baseVault";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "account";
                path: "otcSale";
              },
              {
                kind: "const";
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: "account";
                path: "baseMint";
              },
            ];
            program: {
              kind: "const";
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: "quoteVault";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "account";
                path: "otcSale";
              },
              {
                kind: "const";
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: "account";
                path: "quoteMint";
              },
            ];
            program: {
              kind: "const";
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: "sellerBaseAccount";
          docs: [
            "Receives the unsold tokens. Left out when the sale burns them.",
          ];
          writable: true;
          optional: true;
          pda: {
            seeds: [
              {
                kind: "account";
                path: "seller";
              },
              {
                kind: "const";
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: "account";
                path: "baseMint";
              },
            ];
            program: {
              kind: "const";
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: "sellerQuoteAccount";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "account";
                path: "seller";
              },
              {
                kind: "const";
                value: [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169,
                ];
              },
              {
                kind: "account";
                path: "quoteMint";
              },
            ];
            program: {
              kind: "const";
              value: [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89,
              ];
            };
          };
        },
        {
          name: "systemProgram";
          address: "11111111111111111111111111111111";
        },
        {
          name: "tokenProgram";
          address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
        },
        {
          name: "associatedTokenProgram";
          address: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
        },
        {
          name: "eventAuthority";
          pda: {
            seeds: [
              {
                kind: "const";
                value: [
                  95,
                  95,
                  101,
                  118,
                  101,
                  110,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121,
                ];
              },
            ];
          };
        },
        {
          name: "program";
        },
      ];
      args: [];
    },
  ];
  accounts: [
    {
      name: "allocation";
      discriminator: [147, 154, 3, 177, 155, 25, 131, 176];
    },
    {
      name: "dao";
      discriminator: [163, 9, 47, 31, 52, 85, 197, 49];
    },
    {
      name: "otcSale";
      discriminator: [45, 228, 12, 153, 211, 225, 161, 160];
    },
  ];
  events: [
    {
      name: "allocationClaimedEvent";
      discriminator: [219, 229, 198, 223, 188, 116, 215, 10];
    },
    {
      name: "allocationFundedEvent";
      discriminator: [53, 175, 40, 140, 195, 61, 170, 54];
    },
    {
      name: "allocationRefundedEvent";
      discriminator: [27, 101, 178, 221, 104, 210, 138, 50];
    },
    {
      name: "allocationSetEvent";
      discriminator: [89, 107, 234, 165, 11, 243, 34, 142];
    },
    {
      name: "priceLockedEvent";
      discriminator: [8, 201, 109, 176, 111, 125, 186, 103];
    },
    {
      name: "saleExpiredEvent";
      discriminator: [119, 153, 195, 98, 46, 16, 52, 65];
    },
    {
      name: "saleFinalizedEvent";
      discriminator: [152, 155, 171, 15, 203, 17, 49, 203];
    },
    {
      name: "saleInitializedEvent";
      discriminator: [145, 29, 255, 73, 246, 216, 89, 179];
    },
    {
      name: "sellerSettledEvent";
      discriminator: [188, 111, 164, 50, 106, 191, 68, 143];
    },
  ];
  errors: [
    {
      code: 6000;
      name: "zeroMaxBaseAmount";
      msg: "Max base amount must be above zero";
    },
    {
      code: 6001;
      name: "minBaseAmountAboveMax";
      msg: "Min base amount cannot be above max base amount";
    },
    {
      code: 6002;
      name: "minPremiumTooLow";
      msg: "Min premium cannot be below -10,000 basis points";
    },
    {
      code: 6003;
      name: "minTwapWindowTooShort";
      msg: "Min TWAP window is shorter than the program allows";
    },
    {
      code: 6004;
      name: "maxTwapWindowNotAboveMin";
      msg: "Max TWAP window must be longer than the min TWAP window";
    },
    {
      code: 6005;
      name: "maxTwapWindowTooLong";
      msg: "Max TWAP window is longer than the program allows";
    },
    {
      code: 6006;
      name: "zeroFundingWindow";
      msg: "Funding window must be above zero";
    },
    {
      code: 6007;
      name: "fundingWindowTooLong";
      msg: "Funding window is longer than the program allows";
    },
    {
      code: 6008;
      name: "invalidQuoteMint";
      msg: "Quote mint must be USDC";
    },
    {
      code: 6009;
      name: "daoMintMismatch";
      msg: "The DAO's mints are not the sale's mints";
    },
    {
      code: 6010;
      name: "invalidSaleVersion";
      msg: "The sale account's version is not the one this program reads";
    },
    {
      code: 6011;
      name: "invalidAuthority";
      msg: "Signer is not the sale's authority";
    },
    {
      code: 6012;
      name: "invalidDao";
      msg: "The DAO is not the sale's DAO";
    },
    {
      code: 6013;
      name: "saleNotAwaitingPrice";
      msg: "The sale is not awaiting its price";
    },
    {
      code: 6014;
      name: "minTwapWindowNotPassed";
      msg: "The min TWAP window has not passed";
    },
    {
      code: 6015;
      name: "maxTwapWindowPassed";
      msg: "The max TWAP window has passed";
    },
    {
      code: 6016;
      name: "zeroPrice";
      msg: "Price must be above zero";
    },
    {
      code: 6017;
      name: "priceBelowTwapFloor";
      msg: "Price is below the TWAP floor";
    },
    {
      code: 6018;
      name: "priceBelowMinPrice";
      msg: "Price is below the min price";
    },
    {
      code: 6019;
      name: "priceTooHigh";
      msg: "The cost of the whole escrow at this price does not fit in a u64";
    },
    {
      code: 6020;
      name: "minQuoteAmountUnreachable";
      msg: "The whole escrow at this price raises less than the min quote amount";
    },
    {
      code: 6021;
      name: "maxTwapWindowNotPassed";
      msg: "The max TWAP window has not passed";
    },
    {
      code: 6022;
      name: "invalidAllocationVersion";
      msg: "The allocation account's version is not the one this program reads";
    },
    {
      code: 6023;
      name: "saleNotOpen";
      msg: "The sale is not open";
    },
    {
      code: 6024;
      name: "fundingDeadlineReached";
      msg: "The funding deadline has been reached";
    },
    {
      code: 6025;
      name: "allocationBelowFunded";
      msg: "An allocation cannot be sized below what has been paid into it";
    },
    {
      code: 6026;
      name: "totalBaseAllocatedAboveMax";
      msg: "Allocations cannot total more than the max base amount";
    },
    {
      code: 6027;
      name: "zeroQuoteAmount";
      msg: "Quote amount must be above zero";
    },
    {
      code: 6028;
      name: "quoteAmountAboveOwed";
      msg: "A payment cannot be more than the allocation still owes";
    },
    {
      code: 6029;
      name: "fundingDeadlineNotReached";
      msg: "The funding deadline has not been reached";
    },
    {
      code: 6030;
      name: "invalidBaseMint";
      msg: "The base mint is not the sale's base mint";
    },
    {
      code: 6031;
      name: "invalidRecipient";
      msg: "The recipient is not the allocation's recipient";
    },
    {
      code: 6032;
      name: "saleNotSucceeded";
      msg: "The sale has not succeeded";
    },
    {
      code: 6033;
      name: "allocationAlreadySettled";
      msg: "The allocation is already settled";
    },
    {
      code: 6034;
      name: "saleNotFailed";
      msg: "The sale has not failed";
    },
    {
      code: 6035;
      name: "invalidSeller";
      msg: "The seller is not the sale's seller";
    },
    {
      code: 6036;
      name: "saleNotFinal";
      msg: "The sale has not succeeded or failed";
    },
    {
      code: 6037;
      name: "sellerAlreadySettled";
      msg: "The seller is already settled";
    },
    {
      code: 6038;
      name: "missingSellerBaseAccount";
      msg: "Unsold tokens go back to the seller, so the seller's base token account is needed";
    },
    {
      code: 6039;
      name: "unexpectedSellerBaseAccount";
      msg: "Unsold tokens are burned, so the seller's base token account must be left out";
    },
  ];
  types: [
    {
      name: "allocation";
      type: {
        kind: "struct";
        fields: [
          {
            name: "version";
            docs: ["Layout version of this account. 0 for the layout below."];
            type: "u16";
          },
          {
            name: "otcSale";
            docs: ["The sale this allocation belongs to."];
            type: "pubkey";
          },
          {
            name: "recipient";
            docs: [
              "The wallet that receives the tokens after a success, or the USDC back after a failure.",
            ];
            type: "pubkey";
          },
          {
            name: "baseAmount";
            docs: ["Tokens the recipient may buy."];
            type: "u64";
          },
          {
            name: "quoteFunded";
            docs: ["USDC paid so far, by anyone."];
            type: "u64";
          },
          {
            name: "isSettled";
            docs: ["Whether the tokens were claimed or the USDC refunded."];
            type: "bool";
          },
          {
            name: "pdaBump";
            docs: ["PDA bump seed."];
            type: "u8";
          },
        ];
      };
    },
    {
      name: "allocationClaimedEvent";
      type: {
        kind: "struct";
        fields: [
          {
            name: "common";
            type: {
              defined: {
                name: "commonFields";
              };
            };
          },
          {
            name: "otcSale";
            type: "pubkey";
          },
          {
            name: "allocation";
            type: "pubkey";
          },
          {
            name: "recipient";
            type: "pubkey";
          },
          {
            name: "baseAmount";
            type: "u64";
          },
        ];
      };
    },
    {
      name: "allocationFundedEvent";
      type: {
        kind: "struct";
        fields: [
          {
            name: "common";
            type: {
              defined: {
                name: "commonFields";
              };
            };
          },
          {
            name: "otcSale";
            type: "pubkey";
          },
          {
            name: "allocation";
            type: "pubkey";
          },
          {
            name: "recipient";
            type: "pubkey";
          },
          {
            name: "funder";
            type: "pubkey";
          },
          {
            name: "quoteAmount";
            type: "u64";
          },
          {
            name: "quoteFunded";
            type: "u64";
          },
          {
            name: "totalQuoteFunded";
            type: "u64";
          },
          {
            name: "totalBaseSold";
            type: "u64";
          },
        ];
      };
    },
    {
      name: "allocationRefundedEvent";
      type: {
        kind: "struct";
        fields: [
          {
            name: "common";
            type: {
              defined: {
                name: "commonFields";
              };
            };
          },
          {
            name: "otcSale";
            type: "pubkey";
          },
          {
            name: "allocation";
            type: "pubkey";
          },
          {
            name: "recipient";
            type: "pubkey";
          },
          {
            name: "quoteAmount";
            type: "u64";
          },
        ];
      };
    },
    {
      name: "allocationSetEvent";
      type: {
        kind: "struct";
        fields: [
          {
            name: "common";
            type: {
              defined: {
                name: "commonFields";
              };
            };
          },
          {
            name: "otcSale";
            type: "pubkey";
          },
          {
            name: "allocation";
            type: "pubkey";
          },
          {
            name: "recipient";
            type: "pubkey";
          },
          {
            name: "baseAmount";
            type: "u64";
          },
          {
            name: "totalBaseAllocated";
            type: "u64";
          },
          {
            name: "totalBaseSold";
            type: "u64";
          },
          {
            name: "numAllocations";
            type: "u32";
          },
          {
            name: "pdaBump";
            type: "u8";
          },
        ];
      };
    },
    {
      name: "commonFields";
      type: {
        kind: "struct";
        fields: [
          {
            name: "slot";
            type: "u64";
          },
          {
            name: "unixTimestamp";
            type: "i64";
          },
          {
            name: "otcSaleSeqNum";
            type: "u64";
          },
        ];
      };
    },
    {
      name: "dao";
      type: {
        kind: "struct";
        fields: [
          {
            name: "amm";
            docs: ["Embedded FutarchyAmm - 1:1 relationship"];
            type: {
              defined: {
                name: "futarchyAmm";
              };
            };
          },
          {
            name: "nonce";
            docs: ["`nonce` + `dao_creator` are PDA seeds"];
            type: "u64";
          },
          {
            name: "daoCreator";
            type: "pubkey";
          },
          {
            name: "pdaBump";
            type: "u8";
          },
          {
            name: "squadsMultisig";
            type: "pubkey";
          },
          {
            name: "squadsMultisigVault";
            type: "pubkey";
          },
          {
            name: "baseMint";
            type: "pubkey";
          },
          {
            name: "quoteMint";
            type: "pubkey";
          },
          {
            name: "proposalCount";
            type: "u32";
          },
          {
            name: "passThresholdBps";
            type: "u16";
          },
          {
            name: "secondsPerProposal";
            type: "u32";
          },
          {
            name: "twapInitialObservation";
            docs: [
              "For manipulation-resistance the TWAP is a time-weighted average observation,",
              "where observation tries to approximate price but can only move by",
              "`twap_max_observation_change_per_update` per update. Because it can only move",
              "a little bit per update, you need to check that it has a good initial observation.",
              "Otherwise, an attacker could create a very high initial observation in the pass",
              "market and a very low one in the fail market to force the proposal to pass.",
              "",
              "We recommend setting an initial observation around the spot price of the token,",
              "and max observation change per update around 2% the spot price of the token.",
              "For example, if the spot price of META is $400, we'd recommend setting an initial",
              "observation of 400 (converted into the AMM prices) and a max observation change per",
              "update of 8 (also converted into the AMM prices). Observations can be updated once",
              "a minute, so 2% allows the proposal market to reach double the spot price or 0",
              "in 50 minutes.",
            ];
            type: "u128";
          },
          {
            name: "twapMaxObservationChangePerUpdate";
            type: "u128";
          },
          {
            name: "twapStartDelaySeconds";
            docs: [
              "Forces TWAP calculation to start after `twap_start_delay_seconds` seconds",
            ];
            type: "u32";
          },
          {
            name: "minQuoteFutarchicLiquidity";
            docs: [
              "As an anti-spam measure and to help liquidity, you need to lock up some liquidity",
              "in both futarchic markets in order to create a proposal.",
              "",
              "For example, for META, we can use a `min_quote_futarchic_liquidity` of",
              "5000 * 1_000_000 (5000 USDC) and a `min_base_futarchic_liquidity` of",
              "10 * 1_000_000_000 (10 META).",
            ];
            type: "u64";
          },
          {
            name: "minBaseFutarchicLiquidity";
            type: "u64";
          },
          {
            name: "baseToStake";
            docs: [
              "Minimum amount of base tokens that must be staked to launch a proposal",
            ];
            type: "u64";
          },
          {
            name: "seqNum";
            type: "u64";
          },
          {
            name: "initialSpendingLimit";
            docs: [
              "The authoritative record of what the Squads spending limit should be.",
              "`None` = no limit. Kept in sync with the Squads-side account by",
              "`sync_spending_limit`. (Named for its original init-only role)",
            ];
            type: {
              option: {
                defined: {
                  name: "initialSpendingLimit";
                };
              };
            };
          },
          {
            name: "teamSponsoredPassThresholdBps";
            docs: [
              "The percentage, in basis points, the pass price needs to be above the",
              "fail price in order for the proposal to pass for team-sponsored proposals.",
              "",
              "Can be negative to allow for team-sponsored proposals to pass by default.",
            ];
            type: "i16";
          },
          {
            name: "teamAddress";
            type: "pubkey";
          },
          {
            name: "optimisticProposal";
            docs: ["Deprecated in favor of typed proposals"];
            type: {
              option: {
                defined: {
                  name: "optimisticProposal";
                };
              };
            };
          },
          {
            name: "isOptimisticGovernanceEnabled";
            docs: ["Deprecated in favor of typed proposals"];
            type: "bool";
          },
          {
            name: "liquidator";
            docs: [
              "`Some` means the DAO has been liquidated, and holds who runs the estate.",
              "Set once by `finalize_proposal` the moment a hostile liquidation",
              "passes, never cleared.",
            ];
            type: {
              option: "pubkey";
            };
          },
          {
            name: "lastFailedTakeoverAt";
            docs: ["Unix time of the last failed hostile takeover. 0 = never."];
            type: "i64";
          },
          {
            name: "lastFailedLiquidationAt";
            docs: [
              "Unix time of the last failed hostile liquidation. 0 = never.",
            ];
            type: "i64";
          },
          {
            name: "spendingLimitDirty";
            docs: [
              "Set by every write to the spending-limit record (`initial_spending_limit`),",
              "consumed by `sync_spending_limit`.",
            ];
            type: "bool";
          },
          {
            name: "lastBuybackFinalizedAt";
            docs: ["Unix time of the last buyback finalization. 0 = never."];
            type: "i64";
          },
          {
            name: "typedProposalsEnabled";
            docs: [
              "Whether the DAO runs on the mini-instructions catalog. Never turns off.",
            ];
            type: "bool";
          },
        ];
      };
    },
    {
      name: "fundArgs";
      type: {
        kind: "struct";
        fields: [
          {
            name: "quoteAmount";
            type: "u64";
          },
        ];
      };
    },
    {
      name: "futarchyAmm";
      type: {
        kind: "struct";
        fields: [
          {
            name: "state";
            type: {
              defined: {
                name: "poolState";
              };
            };
          },
          {
            name: "totalLiquidity";
            type: "u128";
          },
          {
            name: "baseMint";
            type: "pubkey";
          },
          {
            name: "quoteMint";
            type: "pubkey";
          },
          {
            name: "ammBaseVault";
            type: "pubkey";
          },
          {
            name: "ammQuoteVault";
            type: "pubkey";
          },
        ];
      };
    },
    {
      name: "initialSpendingLimit";
      type: {
        kind: "struct";
        fields: [
          {
            name: "amountPerMonth";
            type: "u64";
          },
          {
            name: "members";
            type: {
              vec: "pubkey";
            };
          },
        ];
      };
    },
    {
      name: "initializeSaleArgs";
      type: {
        kind: "struct";
        fields: [
          {
            name: "nonce";
            type: "u64";
          },
          {
            name: "authority";
            type: "pubkey";
          },
          {
            name: "minBaseAmount";
            type: "u64";
          },
          {
            name: "maxBaseAmount";
            type: "u64";
          },
          {
            name: "minQuoteAmount";
            type: "u64";
          },
          {
            name: "minPremiumBps";
            type: "i16";
          },
          {
            name: "minPrice";
            type: "u128";
          },
          {
            name: "minTwapWindowSeconds";
            type: "u32";
          },
          {
            name: "maxTwapWindowSeconds";
            type: "u32";
          },
          {
            name: "fundingWindowSeconds";
            type: "u32";
          },
          {
            name: "burnUnsold";
            type: "bool";
          },
        ];
      };
    },
    {
      name: "lockPriceArgs";
      type: {
        kind: "struct";
        fields: [
          {
            name: "price";
            type: "u128";
          },
        ];
      };
    },
    {
      name: "optimisticProposal";
      type: {
        kind: "struct";
        fields: [
          {
            name: "squadsProposal";
            docs: [
              "The squads proposal currently enqueued for execution if not challenged by a new proposal.",
            ];
            type: "pubkey";
          },
          {
            name: "enqueuedTimestamp";
            docs: [
              "The timestamp when the active optimistic squads proposal was enqueued.",
            ];
            type: "i64";
          },
        ];
      };
    },
    {
      name: "otcSale";
      type: {
        kind: "struct";
        fields: [
          {
            name: "version";
            docs: ["Layout version of this account. 0 for the layout below."];
            type: "u16";
          },
          {
            name: "seller";
            docs: [
              "Escrowed the tokens. Raised USDC and returned tokens go to this address's token accounts.",
            ];
            type: "pubkey";
          },
          {
            name: "baseMint";
            docs: ["The token being sold."];
            type: "pubkey";
          },
          {
            name: "quoteMint";
            docs: ["USDC."];
            type: "pubkey";
          },
          {
            name: "dao";
            docs: ["The futarchy DAO whose spot market prices the token."];
            type: "pubkey";
          },
          {
            name: "authority";
            docs: ["May lock the price and set allocations."];
            type: "pubkey";
          },
          {
            name: "nonce";
            docs: [
              "Lets one seller run several sales of the same pair of mints.",
            ];
            type: "u64";
          },
          {
            name: "pdaBump";
            docs: ["PDA bump seed."];
            type: "u8";
          },
          {
            name: "minBaseAmount";
            docs: [
              "Fewest tokens sold that count as a success. Zero switches the limit off.",
            ];
            type: "u64";
          },
          {
            name: "maxBaseAmount";
            docs: ["Tokens in escrow, and the most that can be sold."];
            type: "u64";
          },
          {
            name: "minQuoteAmount";
            docs: [
              "Smallest raise that counts as a success. Zero switches the limit off.",
            ];
            type: "u64";
          },
          {
            name: "minPremiumBps";
            docs: [
              "How far above the TWAP the price must be. A negative value allows a price below the TWAP.",
            ];
            type: "i16";
          },
          {
            name: "minPrice";
            docs: [
              "The lowest price that can be locked, whatever the TWAP says. Zero switches it off.",
            ];
            type: "u128";
          },
          {
            name: "minTwapWindowSeconds";
            docs: [
              "Shortest the TWAP window may run before a price can be locked.",
            ];
            type: "u32";
          },
          {
            name: "maxTwapWindowSeconds";
            docs: [
              "Longest the TWAP window may run. Past it with no price, the sale can be expired.",
            ];
            type: "u32";
          },
          {
            name: "fundingWindowSeconds";
            docs: ["How long funding stays open after the price is locked."];
            type: "u32";
          },
          {
            name: "burnUnsold";
            docs: [
              "Whether unsold tokens are burned. When false they go back to the seller.",
            ];
            type: "bool";
          },
          {
            name: "createdAtTimestamp";
            docs: [
              "When the sale was initialized. The TWAP window opens here.",
            ];
            type: "i64";
          },
          {
            name: "twapStartAggregator";
            docs: ["The oracle reading taken at initialization."];
            type: "u128";
          },
          {
            name: "price";
            docs: ["The locked price. Zero until the price is locked."];
            type: "u128";
          },
          {
            name: "priceLockedAtTimestamp";
            docs: [
              "When the price was locked. Zero until then. The funding window opens here.",
            ];
            type: "i64";
          },
          {
            name: "twapEndAggregator";
            docs: [
              "The oracle reading taken at the price lock. Zero until then.",
            ];
            type: "u128";
          },
          {
            name: "totalBaseAllocated";
            docs: ["Sum of every allocation's `base_amount`."];
            type: "u64";
          },
          {
            name: "totalQuoteFunded";
            docs: ["Sum of every allocation's `quote_funded`."];
            type: "u64";
          },
          {
            name: "totalBaseSold";
            docs: ["Sum of the tokens every allocation has bought."];
            type: "u64";
          },
          {
            name: "numAllocations";
            docs: ["How many allocation accounts the sale has."];
            type: "u32";
          },
          {
            name: "state";
            docs: ["Where the sale is in its lifecycle."];
            type: {
              defined: {
                name: "saleState";
              };
            };
          },
          {
            name: "isSellerSettled";
            docs: ["Whether the seller has been paid out."];
            type: "bool";
          },
          {
            name: "seqNum";
            docs: ["Event sequence number, for indexers."];
            type: "u64";
          },
        ];
      };
    },
    {
      name: "pool";
      type: {
        kind: "struct";
        fields: [
          {
            name: "oracle";
            type: {
              defined: {
                name: "twapOracle";
              };
            };
          },
          {
            name: "quoteReserves";
            type: "u64";
          },
          {
            name: "baseReserves";
            type: "u64";
          },
          {
            name: "quoteProtocolFeeBalance";
            type: "u64";
          },
          {
            name: "baseProtocolFeeBalance";
            type: "u64";
          },
        ];
      };
    },
    {
      name: "poolState";
      type: {
        kind: "enum";
        variants: [
          {
            name: "spot";
            fields: [
              {
                name: "spot";
                type: {
                  defined: {
                    name: "pool";
                  };
                };
              },
            ];
          },
          {
            name: "futarchy";
            fields: [
              {
                name: "spot";
                type: {
                  defined: {
                    name: "pool";
                  };
                };
              },
              {
                name: "pass";
                type: {
                  defined: {
                    name: "pool";
                  };
                };
              },
              {
                name: "fail";
                type: {
                  defined: {
                    name: "pool";
                  };
                };
              },
            ];
          },
        ];
      };
    },
    {
      name: "priceLockedEvent";
      type: {
        kind: "struct";
        fields: [
          {
            name: "common";
            type: {
              defined: {
                name: "commonFields";
              };
            };
          },
          {
            name: "otcSale";
            type: "pubkey";
          },
          {
            name: "price";
            type: "u128";
          },
          {
            name: "twap";
            type: "u128";
          },
          {
            name: "twapEndAggregator";
            type: "u128";
          },
        ];
      };
    },
    {
      name: "saleExpiredEvent";
      type: {
        kind: "struct";
        fields: [
          {
            name: "common";
            type: {
              defined: {
                name: "commonFields";
              };
            };
          },
          {
            name: "otcSale";
            type: "pubkey";
          },
        ];
      };
    },
    {
      name: "saleFinalizedEvent";
      type: {
        kind: "struct";
        fields: [
          {
            name: "common";
            type: {
              defined: {
                name: "commonFields";
              };
            };
          },
          {
            name: "otcSale";
            type: "pubkey";
          },
          {
            name: "state";
            type: {
              defined: {
                name: "saleState";
              };
            };
          },
          {
            name: "totalBaseSold";
            type: "u64";
          },
          {
            name: "totalQuoteFunded";
            type: "u64";
          },
        ];
      };
    },
    {
      name: "saleInitializedEvent";
      type: {
        kind: "struct";
        fields: [
          {
            name: "common";
            type: {
              defined: {
                name: "commonFields";
              };
            };
          },
          {
            name: "otcSale";
            type: "pubkey";
          },
          {
            name: "seller";
            type: "pubkey";
          },
          {
            name: "authority";
            type: "pubkey";
          },
          {
            name: "dao";
            type: "pubkey";
          },
          {
            name: "baseMint";
            type: "pubkey";
          },
          {
            name: "quoteMint";
            type: "pubkey";
          },
          {
            name: "nonce";
            type: "u64";
          },
          {
            name: "minBaseAmount";
            type: "u64";
          },
          {
            name: "maxBaseAmount";
            type: "u64";
          },
          {
            name: "minQuoteAmount";
            type: "u64";
          },
          {
            name: "minPremiumBps";
            type: "i16";
          },
          {
            name: "minPrice";
            type: "u128";
          },
          {
            name: "minTwapWindowSeconds";
            type: "u32";
          },
          {
            name: "maxTwapWindowSeconds";
            type: "u32";
          },
          {
            name: "fundingWindowSeconds";
            type: "u32";
          },
          {
            name: "burnUnsold";
            type: "bool";
          },
          {
            name: "twapStartAggregator";
            type: "u128";
          },
          {
            name: "pdaBump";
            type: "u8";
          },
        ];
      };
    },
    {
      name: "saleState";
      type: {
        kind: "enum";
        variants: [
          {
            name: "awaitingPrice";
          },
          {
            name: "open";
          },
          {
            name: "succeeded";
          },
          {
            name: "failed";
          },
        ];
      };
    },
    {
      name: "sellerSettledEvent";
      type: {
        kind: "struct";
        fields: [
          {
            name: "common";
            type: {
              defined: {
                name: "commonFields";
              };
            };
          },
          {
            name: "otcSale";
            type: "pubkey";
          },
          {
            name: "seller";
            type: "pubkey";
          },
          {
            name: "baseReturned";
            type: "u64";
          },
          {
            name: "baseBurned";
            type: "u64";
          },
          {
            name: "quoteAmount";
            type: "u64";
          },
        ];
      };
    },
    {
      name: "setAllocationArgs";
      type: {
        kind: "struct";
        fields: [
          {
            name: "baseAmount";
            type: "u64";
          },
        ];
      };
    },
    {
      name: "twapOracle";
      type: {
        kind: "struct";
        fields: [
          {
            name: "aggregator";
            docs: [
              "Running sum of seconds_since_last_update * last_observation.",
              "",
              "Assuming latest observations are as big as possible (u64::MAX * 1e12),",
              "we can store 18 million seconds worth of observations, which turns out to",
              "be ~213 days.",
              "",
              "Assuming that latest observations are 100x smaller than they could theoretically",
              "be, we can store ~57 years worth of them. Even this is a very",
              "very conservative assumption - META/USDC prices should be between 1e9 and",
              "1e15, which would overflow after 1e15 years.",
              "",
              "So in the case of an overflow, the aggregator rolls back to 0. It's the",
              "client's responsibility to sanity check the assets or to handle an",
              "aggregator at T2 being smaller than an aggregator at T1.",
            ];
            type: "u128";
          },
          {
            name: "lastUpdatedTimestamp";
            type: "i64";
          },
          {
            name: "createdAtTimestamp";
            type: "i64";
          },
          {
            name: "lastPrice";
            docs: [
              "A price is the number of quote units per base unit multiplied by 1e12.",
              "You cannot simply divide by 1e12 to get a price you can display in the UI",
              "because the base and quote decimals may be different. Instead, do:",
              "ui_price = (price * (10**(base_decimals - quote_decimals))) / 1e12",
            ];
            type: "u128";
          },
          {
            name: "lastObservation";
            docs: [
              "If we did a raw TWAP over prices, someone could push the TWAP heavily with",
              "a few extremely large outliers. So we use observations, which can only move",
              "by `max_observation_change_per_update` per update.",
            ];
            type: "u128";
          },
          {
            name: "maxObservationChangePerUpdate";
            docs: ["The most that an observation can change per update."];
            type: "u128";
          },
          {
            name: "initialObservation";
            docs: ["What the initial `latest_observation` is set to."];
            type: "u128";
          },
          {
            name: "startDelaySeconds";
            docs: [
              "Number of seconds after amm.created_at_slot to start recording TWAP",
            ];
            type: "u32";
          },
        ];
      };
    },
  ];
};
