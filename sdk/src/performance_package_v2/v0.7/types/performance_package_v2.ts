/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/performance_package_v2.json`.
 */
export type PerformancePackageV2 = {
  address: "pPV2pfrxnmstSb9j7kEeCLny5BGj6SNwCWGd6xbGGzz";
  metadata: {
    name: "performancePackageV2";
    version: "0.7.1";
    spec: "0.1.0";
    description: "Created with Anchor";
  };
  instructions: [
    {
      name: "changeAuthority";
      discriminator: [50, 106, 66, 104, 99, 118, 145, 88];
      accounts: [
        {
          name: "performancePackage";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [
                  112,
                  101,
                  114,
                  102,
                  111,
                  114,
                  109,
                  97,
                  110,
                  99,
                  101,
                  95,
                  112,
                  97,
                  99,
                  107,
                  97,
                  103,
                  101,
                ];
              },
              {
                kind: "account";
                path: "performance_package.create_key";
                account: "performancePackage";
              },
            ];
          };
        },
        {
          name: "authority";
          docs: ["Must be the current authority of the performance package"];
          signer: true;
          relations: ["performancePackage"];
        },
        {
          name: "newAuthority";
          docs: ["The new authority address"];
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
      name: "closePerformancePackage";
      discriminator: [166, 35, 29, 1, 172, 39, 254, 135];
      accounts: [
        {
          name: "performancePackage";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [
                  112,
                  101,
                  114,
                  102,
                  111,
                  114,
                  109,
                  97,
                  110,
                  99,
                  101,
                  95,
                  112,
                  97,
                  99,
                  107,
                  97,
                  103,
                  101,
                ];
              },
              {
                kind: "account";
                path: "performance_package.create_key";
                account: "performancePackage";
              },
            ];
          };
        },
        {
          name: "admin";
          signer: true;
        },
        {
          name: "rentDestination";
          writable: true;
        },
        {
          name: "recipient";
          relations: ["performancePackage"];
        },
        {
          name: "recipientTokenAccount";
          docs: [
            "Any token account owned by the recipient; receives the withdrawable balance",
          ];
          writable: true;
        },
        {
          name: "mint";
          writable: true;
          relations: ["performancePackage"];
        },
        {
          name: "mintGovernor";
          writable: true;
          relations: ["performancePackage"];
        },
        {
          name: "mintAuthority";
          writable: true;
          relations: ["performancePackage"];
        },
        {
          name: "tokenProgram";
          address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
        },
        {
          name: "mintGovernorProgram";
          address: "gvnr27cVeyW3AVf3acL7VCJ5WjGAphytnsgcK1feHyH";
        },
        {
          name: "mintGovernorEventAuthority";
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
            program: {
              kind: "account";
              path: "mintGovernorProgram";
            };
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
      name: "completeUnlock";
      discriminator: [22, 203, 15, 189, 239, 125, 25, 132];
      accounts: [
        {
          name: "performancePackage";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [
                  112,
                  101,
                  114,
                  102,
                  111,
                  114,
                  109,
                  97,
                  110,
                  99,
                  101,
                  95,
                  112,
                  97,
                  99,
                  107,
                  97,
                  103,
                  101,
                ];
              },
              {
                kind: "account";
                path: "performance_package.create_key";
                account: "performancePackage";
              },
            ];
          };
        },
        {
          name: "signer";
          signer: true;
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
      name: "executeChange";
      discriminator: [104, 53, 136, 238, 82, 222, 200, 42];
      accounts: [
        {
          name: "performancePackage";
          writable: true;
          relations: ["changeRequest"];
        },
        {
          name: "changeRequest";
          writable: true;
        },
        {
          name: "executor";
          signer: true;
        },
        {
          name: "rentDestination";
          writable: true;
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
      name: "initializePerformancePackage";
      discriminator: [3, 171, 56, 55, 135, 100, 163, 186];
      accounts: [
        {
          name: "performancePackage";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [
                  112,
                  101,
                  114,
                  102,
                  111,
                  114,
                  109,
                  97,
                  110,
                  99,
                  101,
                  95,
                  112,
                  97,
                  99,
                  107,
                  97,
                  103,
                  101,
                ];
              },
              {
                kind: "account";
                path: "createKey";
              },
            ];
          };
        },
        {
          name: "mint";
          relations: ["mintGovernor"];
        },
        {
          name: "mintGovernor";
          relations: ["mintAuthority"];
        },
        {
          name: "mintAuthority";
        },
        {
          name: "createKey";
          signer: true;
        },
        {
          name: "authority";
        },
        {
          name: "recipient";
        },
        {
          name: "payer";
          writable: true;
          signer: true;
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
              name: "initializePerformancePackageArgs";
            };
          };
        },
      ];
    },
    {
      name: "proposeChange";
      discriminator: [167, 211, 18, 222, 93, 215, 74, 159];
      accounts: [
        {
          name: "performancePackage";
          writable: true;
        },
        {
          name: "changeRequest";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [
                  99,
                  104,
                  97,
                  110,
                  103,
                  101,
                  95,
                  114,
                  101,
                  113,
                  117,
                  101,
                  115,
                  116,
                ];
              },
              {
                kind: "account";
                path: "performancePackage";
              },
              {
                kind: "account";
                path: "proposer";
              },
              {
                kind: "arg";
                path: "args.pda_nonce";
              },
            ];
          };
        },
        {
          name: "proposer";
          signer: true;
        },
        {
          name: "payer";
          writable: true;
          signer: true;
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
              name: "proposeChangeArgs";
            };
          };
        },
      ];
    },
    {
      name: "resizeChangeRequest";
      discriminator: [28, 64, 138, 244, 103, 186, 133, 21];
      accounts: [
        {
          name: "changeRequest";
          writable: true;
        },
        {
          name: "payer";
          writable: true;
          signer: true;
        },
        {
          name: "systemProgram";
          address: "11111111111111111111111111111111";
        },
      ];
      args: [];
    },
    {
      name: "resizePerformancePackage";
      discriminator: [99, 88, 136, 7, 47, 157, 30, 167];
      accounts: [
        {
          name: "performancePackage";
          writable: true;
        },
        {
          name: "payer";
          writable: true;
          signer: true;
        },
        {
          name: "systemProgram";
          address: "11111111111111111111111111111111";
        },
      ];
      args: [];
    },
    {
      name: "startUnlock";
      discriminator: [53, 202, 212, 31, 76, 178, 31, 123];
      accounts: [
        {
          name: "performancePackage";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [
                  112,
                  101,
                  114,
                  102,
                  111,
                  114,
                  109,
                  97,
                  110,
                  99,
                  101,
                  95,
                  112,
                  97,
                  99,
                  107,
                  97,
                  103,
                  101,
                ];
              },
              {
                kind: "account";
                path: "performance_package.create_key";
                account: "performancePackage";
              },
            ];
          };
        },
        {
          name: "signer";
          signer: true;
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
      name: "withdrawTokens";
      discriminator: [2, 4, 225, 61, 19, 182, 106, 170];
      accounts: [
        {
          name: "performancePackage";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [
                  112,
                  101,
                  114,
                  102,
                  111,
                  114,
                  109,
                  97,
                  110,
                  99,
                  101,
                  95,
                  112,
                  97,
                  99,
                  107,
                  97,
                  103,
                  101,
                ];
              },
              {
                kind: "account";
                path: "performance_package.create_key";
                account: "performancePackage";
              },
            ];
          };
        },
        {
          name: "dao";
          optional: true;
        },
        {
          name: "mintGovernor";
          writable: true;
          relations: ["performancePackage"];
        },
        {
          name: "mintAuthority";
          writable: true;
          relations: ["performancePackage"];
        },
        {
          name: "mint";
          writable: true;
          relations: ["performancePackage"];
        },
        {
          name: "recipientTokenAccount";
          docs: [
            "The recipient's ATA the tokens are minted into - created if needed",
          ];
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
                path: "mint";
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
          name: "recipient";
          docs: ["Only the recipient can withdraw"];
          signer: true;
          relations: ["performancePackage"];
        },
        {
          name: "payer";
          docs: ["Payer for creating the ATA if needed"];
          writable: true;
          signer: true;
        },
        {
          name: "mintGovernorProgram";
          address: "gvnr27cVeyW3AVf3acL7VCJ5WjGAphytnsgcK1feHyH";
        },
        {
          name: "mintGovernorEventAuthority";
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
            program: {
              kind: "account";
              path: "mintGovernorProgram";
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
              name: "withdrawTokensArgs";
            };
          };
        },
      ];
    },
    {
      name: "withdrawViaSell";
      discriminator: [14, 241, 77, 159, 41, 120, 59, 96];
      accounts: [
        {
          name: "performancePackage";
          writable: true;
          pda: {
            seeds: [
              {
                kind: "const";
                value: [
                  112,
                  101,
                  114,
                  102,
                  111,
                  114,
                  109,
                  97,
                  110,
                  99,
                  101,
                  95,
                  112,
                  97,
                  99,
                  107,
                  97,
                  103,
                  101,
                ];
              },
              {
                kind: "account";
                path: "performance_package.create_key";
                account: "performancePackage";
              },
            ];
          };
        },
        {
          name: "dao";
          docs: [
            "The futarchy Dao named by the package's oracle reader; its spot pool buys the tokens",
          ];
          writable: true;
        },
        {
          name: "mintGovernor";
          writable: true;
          relations: ["performancePackage"];
        },
        {
          name: "mintAuthority";
          writable: true;
          relations: ["performancePackage"];
        },
        {
          name: "mint";
          writable: true;
          relations: ["performancePackage"];
        },
        {
          name: "quoteMint";
        },
        {
          name: "ammBaseVault";
          writable: true;
        },
        {
          name: "ammQuoteVault";
          writable: true;
        },
        {
          name: "recipientTokenAccount";
          docs: [
            "The recipient's ATA the tokens are minted into and sold from - created if needed",
          ];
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
                path: "mint";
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
          docs: [
            "The recipient's quote ATA the pool pays the proceeds into - created if needed",
          ];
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
          name: "recipient";
          docs: [
            "Only the recipient can withdraw; they are the trader in the sale",
          ];
          signer: true;
          relations: ["performancePackage"];
        },
        {
          name: "payer";
          docs: ["Payer for creating the ATAs if needed"];
          writable: true;
          signer: true;
        },
        {
          name: "mintGovernorProgram";
          address: "gvnr27cVeyW3AVf3acL7VCJ5WjGAphytnsgcK1feHyH";
        },
        {
          name: "mintGovernorEventAuthority";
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
            program: {
              kind: "account";
              path: "mintGovernorProgram";
            };
          };
        },
        {
          name: "futarchyProgram";
          address: "FUTARELBfJfQ8RDGhg1wdhddq1odMAJUePHFuBYfUxKq";
        },
        {
          name: "futarchyEventAuthority";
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
            program: {
              kind: "account";
              path: "futarchyProgram";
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
              name: "withdrawViaSellArgs";
            };
          };
        },
      ];
    },
  ];
  accounts: [
    {
      name: "changeRequest";
      discriminator: [75, 130, 166, 47, 15, 217, 131, 190];
    },
    {
      name: "dao";
      discriminator: [163, 9, 47, 31, 52, 85, 197, 49];
    },
    {
      name: "mintAuthority";
      discriminator: [148, 0, 219, 228, 254, 237, 76, 128];
    },
    {
      name: "mintGovernor";
      discriminator: [110, 173, 19, 114, 217, 193, 37, 71];
    },
    {
      name: "performancePackage";
      discriminator: [228, 146, 174, 131, 121, 249, 99, 132];
    },
  ];
  events: [
    {
      name: "authorityChangedEvent";
      discriminator: [85, 105, 159, 188, 6, 44, 52, 28];
    },
    {
      name: "changeExecutedEvent";
      discriminator: [210, 68, 107, 108, 205, 125, 171, 37];
    },
    {
      name: "changeProposedEvent";
      discriminator: [235, 3, 116, 187, 11, 199, 254, 249];
    },
    {
      name: "performancePackageClosedEvent";
      discriminator: [6, 236, 112, 207, 221, 238, 59, 75];
    },
    {
      name: "performancePackageCreatedEvent";
      discriminator: [201, 17, 26, 145, 170, 42, 219, 154];
    },
    {
      name: "tokensSoldEvent";
      discriminator: [144, 235, 164, 219, 83, 22, 255, 179];
    },
    {
      name: "tokensWithdrawnEvent";
      discriminator: [226, 188, 19, 166, 84, 192, 103, 214];
    },
    {
      name: "unlockCompletedEvent";
      discriminator: [218, 116, 8, 71, 184, 86, 230, 9];
    },
    {
      name: "unlockStartedEvent";
      discriminator: [143, 238, 115, 206, 153, 246, 44, 253];
    },
  ];
  errors: [
    {
      code: 6000;
      name: "unauthorized";
      msg: "Signer is neither authority nor recipient";
    },
    {
      code: 6001;
      name: "invalidExecutor";
      msg: "Executor is not the opposite party from proposer";
    },
    {
      code: 6002;
      name: "invalidAuthority";
      msg: "Signer is not the current authority";
    },
    {
      code: 6003;
      name: "invalidAdmin";
      msg: "Signer is not the admin";
    },
    {
      code: 6004;
      name: "invalidMintGovernor";
      msg: "Mint governor does not match the provided mint";
    },
    {
      code: 6005;
      name: "invalidMintAuthority";
      msg: "Mint authority does not match expected configuration";
    },
    {
      code: 6006;
      name: "notLocked";
      msg: "Expected Locked status";
    },
    {
      code: 6007;
      name: "notUnlocking";
      msg: "Expected Unlocking status";
    },
    {
      code: 6008;
      name: "oracleMissingAccount";
      msg: "Expected remaining_accounts not provided";
    },
    {
      code: 6009;
      name: "oracleInvalidAccount";
      msg: "Account pubkey doesn't match expected";
    },
    {
      code: 6010;
      name: "oracleParseError";
      msg: "Failed to parse account data";
    },
    {
      code: 6011;
      name: "oracleInvalidState";
      msg: "Oracle state invalid";
    },
    {
      code: 6012;
      name: "oracleMinDurationNotReached";
      msg: "Minimum duration hasn't passed yet";
    },
    {
      code: 6013;
      name: "unlockTimestampNotReached";
      msg: "Minimum unlock timestamp not yet reached";
    },
    {
      code: 6014;
      name: "rewardCalculationOverflow";
      msg: "Math overflow in reward function";
    },
    {
      code: 6015;
      name: "invalidTranches";
      msg: "Tranches should be sorted and non-empty";
    },
    {
      code: 6016;
      name: "invalidVestingSchedule";
      msg: "Invalid vesting schedule configuration";
    },
    {
      code: 6017;
      name: "changeRequestNotFound";
      msg: "Missing proposal for execute";
    },
    {
      code: 6018;
      name: "noChangesProposed";
      msg: "All optional change fields are None";
    },
    {
      code: 6019;
      name: "minDurationTooLarge";
      msg: "min_duration exceeds maximum allowed (365 days)";
    },
    {
      code: 6020;
      name: "staleChangeRequest";
      msg: "Change request is stale: PP was recreated or the proposing party has changed";
    },
    {
      code: 6021;
      name: "accountNotMigrated";
      msg: "Account has not been resized to the current layout";
    },
    {
      code: 6022;
      name: "invariantViolated";
      msg: "An invariant was violated.";
    },
    {
      code: 6023;
      name: "invalidWithdrawalLimits";
      msg: "Withdrawal limits must have non-zero caps, a future end, and a window of at least one second";
    },
    {
      code: 6024;
      name: "insufficientWithdrawableBalance";
      msg: "Amount exceeds the withdrawable balance";
    },
    {
      code: 6025;
      name: "tokenWindowLimitExceeded";
      msg: "Token cap for the current window exceeded";
    },
    {
      code: 6026;
      name: "quoteWindowLimitExceeded";
      msg: "Quote cap for the current window exceeded";
    },
    {
      code: 6027;
      name: "invalidPriceObservation";
      msg: "Oracle price observation is missing or zero";
    },
    {
      code: 6028;
      name: "withdrawTokensDisabled";
      msg: "Token withdrawals are disabled by the withdrawal mode";
    },
    {
      code: 6029;
      name: "withdrawViaSellDisabled";
      msg: "Sell withdrawals are disabled by the withdrawal mode";
    },
    {
      code: 6030;
      name: "oracleMintMismatch";
      msg: "Oracle Dao's base mint must be the package's mint";
    },
    {
      code: 6031;
      name: "maxQuoteValueExceeded";
      msg: "Withdrawal is valued above the recipient's maximum quote value";
    },
    {
      code: 6032;
      name: "limitsRequireFutarchyOracle";
      msg: "Withdrawal limits require a FutarchyTwap oracle reader";
    },
  ];
  types: [
    {
      name: "authorityChangedEvent";
      docs: ["Emitted by: `change_authority`"];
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
            name: "performancePackage";
            type: "pubkey";
          },
          {
            name: "oldAuthority";
            type: "pubkey";
          },
          {
            name: "newAuthority";
            type: "pubkey";
          },
          {
            name: "ppCreatedAtTimestamp";
            type: "i64";
          },
        ];
      };
    },
    {
      name: "cappedWithdrawal";
      docs: ["Present on a withdrawal that ran under active limits"];
      type: {
        kind: "struct";
        fields: [
          {
            name: "price";
            docs: [
              "The price the withdrawal was valued at: the higher of the spot pool's observation and its reserve price",
            ];
            type: "u128";
          },
          {
            name: "quoteValue";
            docs: ["`amount` valued at that price, in quote atoms"];
            type: "u64";
          },
          {
            name: "usage";
            docs: ["Window usage after this withdrawal"];
            type: {
              defined: {
                name: "windowUsage";
              };
            };
          },
        ];
      };
    },
    {
      name: "changeExecutedEvent";
      docs: ["Emitted by: `execute_change`"];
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
            name: "performancePackage";
            type: "pubkey";
          },
          {
            name: "executedBy";
            type: "pubkey";
          },
          {
            name: "newRecipient";
            type: {
              option: "pubkey";
            };
          },
          {
            name: "newOracleReader";
            type: {
              option: {
                defined: {
                  name: "oracleReader";
                };
              };
            };
          },
          {
            name: "newRewardFunction";
            type: {
              option: {
                defined: {
                  name: "rewardFunction";
                };
              };
            };
          },
          {
            name: "changeRequest";
            docs: [
              "The ChangeRequest PDA that was executed (and closed) by this instruction",
            ];
            type: "pubkey";
          },
          {
            name: "ppCreatedAtTimestamp";
            type: "i64";
          },
          {
            name: "newUnlockTerms";
            docs: [
              "The cliff and withdrawal limits that were applied; `None` when the request left them alone",
            ];
            type: {
              option: {
                defined: {
                  name: "unlockTerms";
                };
              };
            };
          },
        ];
      };
    },
    {
      name: "changeProposedEvent";
      docs: ["Emitted by: `propose_change`"];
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
            name: "performancePackage";
            type: "pubkey";
          },
          {
            name: "changeRequest";
            type: "pubkey";
          },
          {
            name: "proposer";
            type: "pubkey";
          },
          {
            name: "pdaNonce";
            type: "u32";
          },
          {
            name: "newRecipient";
            type: {
              option: "pubkey";
            };
          },
          {
            name: "newOracleReader";
            type: {
              option: {
                defined: {
                  name: "oracleReader";
                };
              };
            };
          },
          {
            name: "newRewardFunction";
            type: {
              option: {
                defined: {
                  name: "rewardFunction";
                };
              };
            };
          },
          {
            name: "ppCreatedAtTimestamp";
            docs: [
              "`PerformancePackage.created_at_timestamp` as stamped onto the ChangeRequest",
            ];
            type: "i64";
          },
          {
            name: "newUnlockTerms";
            docs: [
              "The proposed cliff and withdrawal limits; `None` when the request leaves them alone",
            ];
            type: {
              option: {
                defined: {
                  name: "unlockTerms";
                };
              };
            };
          },
        ];
      };
    },
    {
      name: "changeRequest";
      docs: [
        "Temporary account for two-party approval flow.",
        'Seeds: `["change_request", performance_package, proposer, pda_nonce.to_le_bytes()]`',
      ];
      type: {
        kind: "struct";
        fields: [
          {
            name: "performancePackage";
            docs: ["The performance package this change applies to"];
            type: "pubkey";
          },
          {
            name: "proposer";
            docs: ["The proposer's pubkey at proposal time"];
            type: "pubkey";
          },
          {
            name: "ppCreatedAtTimestamp";
            docs: [
              "PP's created_at_timestamp at proposal time; used to detect stale CRs after close/recreate",
            ];
            type: "i64";
          },
          {
            name: "proposedAt";
            docs: ["When the change was proposed"];
            type: "i64";
          },
          {
            name: "pdaNonce";
            docs: [
              "For unique PDA derivation (allows multiple concurrent proposals)",
            ];
            type: "u32";
          },
          {
            name: "bump";
            type: "u8";
          },
          {
            name: "newRecipient";
            docs: ["New recipient address (if changing)"];
            type: {
              option: "pubkey";
            };
          },
          {
            name: "newOracleReader";
            docs: ["New oracle configuration (if changing)"];
            type: {
              option: {
                defined: {
                  name: "oracleReader";
                };
              };
            };
          },
          {
            name: "newRewardFunction";
            docs: ["New reward function (if changing)"];
            type: {
              option: {
                defined: {
                  name: "rewardFunction";
                };
              };
            };
          },
          {
            name: "newUnlockTerms";
            docs: [
              "New cliff and withdrawal limits (if changing); `limits: None` leaves the package uncapped",
            ];
            type: {
              option: {
                defined: {
                  name: "unlockTerms";
                };
              };
            };
          },
        ];
      };
    },
    {
      name: "commonFields";
      docs: ["Common fields included in all events for consistent metadata."];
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
            name: "performancePackageSeqNum";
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
      name: "initializePerformancePackageArgs";
      type: {
        kind: "struct";
        fields: [
          {
            name: "oracleReader";
            type: {
              defined: {
                name: "oracleReader";
              };
            };
          },
          {
            name: "rewardFunction";
            type: {
              defined: {
                name: "rewardFunction";
              };
            };
          },
          {
            name: "minUnlockTimestamp";
            type: "i64";
          },
          {
            name: "withdrawalLimits";
            docs: ["`None` creates the package uncapped"];
            type: {
              option: {
                defined: {
                  name: "limitsParams";
                };
              };
            };
          },
        ];
      };
    },
    {
      name: "limitsParams";
      docs: [
        "What the two parties agree on; the program supplies `start_timestamp`",
      ];
      type: {
        kind: "struct";
        fields: [
          {
            name: "endTimestamp";
            type: "i64";
          },
          {
            name: "windowSeconds";
            type: "u32";
          },
          {
            name: "maxTokensPerWindow";
            type: "u64";
          },
          {
            name: "maxQuotePerWindow";
            type: "u64";
          },
          {
            name: "withdrawalMode";
            type: {
              defined: {
                name: "withdrawalMode";
              };
            };
          },
        ];
      };
    },
    {
      name: "mintAuthority";
      type: {
        kind: "struct";
        fields: [
          {
            name: "mintGovernor";
            type: "pubkey";
          },
          {
            name: "authorizedMinter";
            type: "pubkey";
          },
          {
            name: "maxTotal";
            type: {
              option: "u64";
            };
          },
          {
            name: "totalMinted";
            type: "u64";
          },
          {
            name: "bump";
            type: "u8";
          },
        ];
      };
    },
    {
      name: "mintGovernor";
      type: {
        kind: "struct";
        fields: [
          {
            name: "mint";
            type: "pubkey";
          },
          {
            name: "admin";
            type: "pubkey";
          },
          {
            name: "createKey";
            type: "pubkey";
          },
          {
            name: "seqNum";
            type: "u64";
          },
          {
            name: "bump";
            type: "u8";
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
      name: "oracleReader";
      docs: [
        "Oracle reader that knows how to read from an external oracle account.",
        "Extracts a `value: u128` for reward calculations.",
      ];
      type: {
        kind: "enum";
        variants: [
          {
            name: "time";
          },
          {
            name: "futarchyTwap";
            fields: [
              {
                name: "amm";
                docs: [
                  "The Futarchy DAO account to read (contains embedded AMM)",
                ];
                type: "pubkey";
              },
              {
                name: "minDuration";
                docs: ["Minimum seconds between start and end"];
                type: "u32";
              },
              {
                name: "startValue";
                docs: ["Start snapshot (recorded on start_unlock)"];
                type: "u128";
              },
              {
                name: "startTime";
                type: "i64";
              },
              {
                name: "endValue";
                docs: ["End snapshot (recorded on complete_unlock)"];
                type: "u128";
              },
              {
                name: "endTime";
                type: "i64";
              },
            ];
          },
        ];
      };
    },
    {
      name: "packageStatus";
      docs: ["Lifecycle state for the performance package."];
      type: {
        kind: "enum";
        variants: [
          {
            name: "locked";
          },
          {
            name: "unlocking";
          },
        ];
      };
    },
    {
      name: "performancePackage";
      docs: [
        "The main account representing a performance package.",
        "Acts as the `authorized_minter` in mint_governor.",
        'Seeds: `["performance_package", create_key]`',
      ];
      type: {
        kind: "struct";
        fields: [
          {
            name: "mint";
            docs: ["Token mint controlled by mint_governor"];
            type: "pubkey";
          },
          {
            name: "mintGovernor";
            docs: ["MintGovernor account"];
            type: "pubkey";
          },
          {
            name: "mintAuthority";
            docs: ["MintAuthority PDA for this PP"];
            type: "pubkey";
          },
          {
            name: "authority";
            docs: ["Usually the DAO multisig vault - can modify PP"];
            type: "pubkey";
          },
          {
            name: "recipient";
            docs: ["Usually the team multisig - receives minted tokens"];
            type: "pubkey";
          },
          {
            name: "oracleReader";
            docs: ["Stores start/end snapshots for oracle calculations"];
            type: {
              defined: {
                name: "oracleReader";
              };
            };
          },
          {
            name: "rewardFunction";
            docs: ["How to calculate rewards"];
            type: {
              defined: {
                name: "rewardFunction";
              };
            };
          },
          {
            name: "status";
            docs: ["Locked or Unlocking state"];
            type: {
              defined: {
                name: "packageStatus";
              };
            };
          },
          {
            name: "minUnlockTimestamp";
            docs: ["Can't start unlock before this time"];
            type: "i64";
          },
          {
            name: "createdAtTimestamp";
            docs: [
              "Timestamp when this PP was created; used to invalidate stale ChangeRequests",
            ];
            type: "i64";
          },
          {
            name: "totalRewardsPaidOut";
            docs: [
              "Cumulative tokens minted to the recipient by withdrawals and the close payout",
            ];
            type: "u64";
          },
          {
            name: "seqNum";
            docs: ["Event sequence number"];
            type: "u64";
          },
          {
            name: "createKey";
            docs: ["Used for PDA derivation"];
            type: "pubkey";
          },
          {
            name: "bump";
            docs: ["PDA bump"];
            type: "u8";
          },
          {
            name: "totalRewardsUnlocked";
            docs: [
              "Cumulative tokens unlocked by complete_unlock; withdrawals mint against it",
            ];
            type: "u64";
          },
          {
            name: "withdrawalPolicy";
            docs: ["`None` means uncapped, and so do expired limits"];
            type: {
              option: {
                defined: {
                  name: "withdrawalPolicy";
                };
              };
            };
          },
        ];
      };
    },
    {
      name: "performancePackageClosedEvent";
      docs: ["Emitted by: `close_performance_package`"];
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
            name: "performancePackage";
            type: "pubkey";
          },
          {
            name: "totalRewardsPaidOut";
            docs: ["Final cumulative amount paid, including `amount_minted`"];
            type: "u64";
          },
          {
            name: "ppCreatedAtTimestamp";
            type: "i64";
          },
          {
            name: "amountMinted";
            docs: [
              "Tokens the close minted to the recipient: everything unlocked that had not been withdrawn, or nothing when the mint has no authority",
            ];
            type: "u64";
          },
          {
            name: "amountUnpaid";
            docs: [
              "Unlocked tokens the close left unpaid because the mint has no authority and can never mint again",
            ];
            type: "u64";
          },
        ];
      };
    },
    {
      name: "performancePackageCreatedEvent";
      docs: ["Emitted by: `initialize_performance_package`"];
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
            name: "performancePackage";
            type: "pubkey";
          },
          {
            name: "mint";
            type: "pubkey";
          },
          {
            name: "mintGovernor";
            type: "pubkey";
          },
          {
            name: "authority";
            type: "pubkey";
          },
          {
            name: "recipient";
            type: "pubkey";
          },
          {
            name: "createKey";
            type: "pubkey";
          },
          {
            name: "pdaBump";
            type: "u8";
          },
          {
            name: "oracleReader";
            type: {
              defined: {
                name: "oracleReader";
              };
            };
          },
          {
            name: "rewardFunction";
            type: {
              defined: {
                name: "rewardFunction";
              };
            };
          },
          {
            name: "minUnlockTimestamp";
            type: "i64";
          },
          {
            name: "ppCreatedAtTimestamp";
            type: "i64";
          },
          {
            name: "withdrawalLimits";
            docs: [
              "The limits the package starts under; `None` when it is created uncapped",
            ];
            type: {
              option: {
                defined: {
                  name: "withdrawalLimits";
                };
              };
            };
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
      name: "proposeChangeArgs";
      type: {
        kind: "struct";
        fields: [
          {
            name: "pdaNonce";
            type: "u32";
          },
          {
            name: "newRecipient";
            type: {
              option: "pubkey";
            };
          },
          {
            name: "newOracleReader";
            type: {
              option: {
                defined: {
                  name: "oracleReader";
                };
              };
            };
          },
          {
            name: "newRewardFunction";
            type: {
              option: {
                defined: {
                  name: "rewardFunction";
                };
              };
            };
          },
          {
            name: "newUnlockTerms";
            type: {
              option: {
                defined: {
                  name: "unlockTerms";
                };
              };
            };
          },
        ];
      };
    },
    {
      name: "rewardFunction";
      docs: [
        "Reward function that calculates cumulative rewards from oracle values.",
        "Returns total tokens deserved so far (not incremental).",
      ];
      type: {
        kind: "enum";
        variants: [
          {
            name: "cliffLinear";
            fields: [
              {
                name: "cliffValue";
                type: "u128";
              },
              {
                name: "endValue";
                type: "u128";
              },
              {
                name: "cliffAmount";
                type: "u64";
              },
              {
                name: "totalAmount";
                docs: ["Total amount including cliff"];
                type: "u64";
              },
            ];
          },
          {
            name: "threshold";
            fields: [
              {
                name: "tranches";
                docs: ["Must be sorted by threshold ascending"];
                type: {
                  vec: {
                    defined: {
                      name: "thresholdTranche";
                    };
                  };
                };
              },
            ];
          },
        ];
      };
    },
    {
      name: "thresholdTranche";
      docs: ["A threshold tranche for step-based rewards."];
      type: {
        kind: "struct";
        fields: [
          {
            name: "threshold";
            docs: ["Oracle value threshold"];
            type: "u128";
          },
          {
            name: "cumulativeAmount";
            docs: [
              "Total tokens at this tranche (cumulative, not incremental)",
            ];
            type: "u64";
          },
        ];
      };
    },
    {
      name: "tokensSoldEvent";
      docs: ["Emitted by: `withdraw_via_sell`"];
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
            name: "performancePackage";
            type: "pubkey";
          },
          {
            name: "recipient";
            type: "pubkey";
          },
          {
            name: "amount";
            type: "u64";
          },
          {
            name: "quoteReceived";
            docs: [
              "Quote atoms the sale paid into the recipient's quote account",
            ];
            type: "u64";
          },
          {
            name: "minQuoteOut";
            type: "u64";
          },
          {
            name: "capped";
            docs: [
              "Window usage after this sale; `None` when no limits were active",
            ];
            type: {
              option: {
                defined: {
                  name: "windowUsage";
                };
              };
            };
          },
          {
            name: "ppCreatedAtTimestamp";
            type: "i64";
          },
        ];
      };
    },
    {
      name: "tokensWithdrawnEvent";
      docs: ["Emitted by: `withdraw_tokens`"];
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
            name: "performancePackage";
            type: "pubkey";
          },
          {
            name: "recipient";
            type: "pubkey";
          },
          {
            name: "amount";
            type: "u64";
          },
          {
            name: "capped";
            docs: ["`None` when no limits were active"];
            type: {
              option: {
                defined: {
                  name: "cappedWithdrawal";
                };
              };
            };
          },
          {
            name: "ppCreatedAtTimestamp";
            type: "i64";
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
    {
      name: "unlockCompletedEvent";
      docs: ["Emitted by: `complete_unlock`"];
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
            name: "performancePackage";
            type: "pubkey";
          },
          {
            name: "oracleValue";
            type: "u128";
          },
          {
            name: "recipient";
            type: "pubkey";
          },
          {
            name: "amountUnlocked";
            docs: [
              "Tokens this unlock added; they are minted when the recipient withdraws",
            ];
            type: "u64";
          },
          {
            name: "totalRewardsUnlocked";
            docs: ["Cumulative after this unlock"];
            type: "u64";
          },
          {
            name: "ppCreatedAtTimestamp";
            type: "i64";
          },
        ];
      };
    },
    {
      name: "unlockStartedEvent";
      docs: ["Emitted by: `start_unlock`"];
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
            name: "performancePackage";
            type: "pubkey";
          },
          {
            name: "startTime";
            type: "i64";
          },
          {
            name: "startOracleValue";
            type: "u128";
          },
          {
            name: "ppCreatedAtTimestamp";
            type: "i64";
          },
        ];
      };
    },
    {
      name: "unlockTerms";
      docs: [
        "The unlock cliff and the withdrawal limits, which change together",
      ];
      type: {
        kind: "struct";
        fields: [
          {
            name: "minUnlockTimestamp";
            docs: ["Can't start unlock before this time"];
            type: "i64";
          },
          {
            name: "limits";
            docs: ["`None` leaves the package uncapped"];
            type: {
              option: {
                defined: {
                  name: "limitsParams";
                };
              };
            };
          },
        ];
      };
    },
    {
      name: "windowUsage";
      docs: ["Usage in the window the last withdrawal fell in"];
      type: {
        kind: "struct";
        fields: [
          {
            name: "windowIndex";
            docs: [
              "`(now - limits.start_timestamp) / limits.window_seconds` at the last withdrawal",
            ];
            type: "i64";
          },
          {
            name: "tokensUsed";
            type: "u64";
          },
          {
            name: "quoteUsed";
            type: "u64";
          },
        ];
      };
    },
    {
      name: "withdrawTokensArgs";
      type: {
        kind: "struct";
        fields: [
          {
            name: "amount";
            type: "u64";
          },
          {
            name: "maxQuoteValue";
            docs: [
              "The most the withdrawal may be valued at, in quote atoms, while withdrawal limits are active",
            ];
            type: "u64";
          },
        ];
      };
    },
    {
      name: "withdrawViaSellArgs";
      type: {
        kind: "struct";
        fields: [
          {
            name: "amount";
            type: "u64";
          },
          {
            name: "minQuoteOut";
            docs: ["The fewest quote atoms the sale may pay the recipient"];
            type: "u64";
          },
        ];
      };
    },
    {
      name: "withdrawalLimits";
      type: {
        kind: "struct";
        fields: [
          {
            name: "startTimestamp";
            docs: [
              "Anchor for window boundaries; set by the program when limits take effect or `window_seconds` changes",
            ];
            type: "i64";
          },
          {
            name: "endTimestamp";
            docs: ["Caps apply while `now < end_timestamp`"];
            type: "i64";
          },
          {
            name: "windowSeconds";
            docs: ["Duration of the window in seconds"];
            type: "u32";
          },
          {
            name: "maxTokensPerWindow";
            docs: ["Max base tokens withdrawn per window"];
            type: "u64";
          },
          {
            name: "maxQuotePerWindow";
            docs: ["Max quote value withdrawn per window, in quote atoms"];
            type: "u64";
          },
          {
            name: "withdrawalMode";
            docs: [
              "Which withdrawal routes the recipient may use while the caps are active",
            ];
            type: {
              defined: {
                name: "withdrawalMode";
              };
            };
          },
        ];
      };
    },
    {
      name: "withdrawalMode";
      type: {
        kind: "enum";
        variants: [
          {
            name: "tokens";
          },
          {
            name: "sell";
          },
          {
            name: "both";
          },
        ];
      };
    },
    {
      name: "withdrawalPolicy";
      docs: [
        "The agreed limits together with the usage they are enforced against",
      ];
      type: {
        kind: "struct";
        fields: [
          {
            name: "limits";
            type: {
              defined: {
                name: "withdrawalLimits";
              };
            };
          },
          {
            name: "usage";
            type: {
              defined: {
                name: "windowUsage";
              };
            };
          },
        ];
      };
    },
  ];
  constants: [
    {
      name: "maxMinDuration";
      type: "u32";
      value: "31536000";
    },
    {
      name: "priceScale";
      docs: ["Scale of oracle prices: quote atoms per base atom, times 1e12"];
      type: "u128";
      value: "1000000000000";
    },
  ];
};
