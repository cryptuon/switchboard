/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/state_oracle.json`.
 */
export type StateOracle = {
  "address": "F9PpEEnEt7nnNzDom1wK2GtLk2A94ffvMuqbcxXkfwtn",
  "metadata": {
    "name": "stateOracle",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Switchboard State Oracle Program",
    "repository": "https://github.com/cryptuon/switchboard"
  },
  "instructions": [
    {
      "name": "collectFee",
      "discriminator": [
        60,
        173,
        247,
        103,
        4,
        93,
        130,
        48
      ],
      "accounts": [
        {
          "name": "treasury",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "coordinateBatchStates",
      "docs": [
        "Batch coordination for multiple chains (streaming optimization)"
      ],
      "discriminator": [
        123,
        104,
        168,
        237,
        154,
        156,
        62,
        61
      ],
      "accounts": [
        {
          "name": "batchAccount",
          "writable": true,
          "signer": true
        },
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "batchData",
          "type": {
            "vec": {
              "defined": {
                "name": "chainStateData"
              }
            }
          }
        }
      ]
    },
    {
      "name": "coordinateImmediateState",
      "docs": [
        "Immediate state coordination for streaming oracle (optimized for sub-400ms)"
      ],
      "discriminator": [
        134,
        31,
        226,
        107,
        57,
        183,
        191,
        198
      ],
      "accounts": [
        {
          "name": "stateAccount",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  116,
                  97,
                  116,
                  101
                ]
              },
              {
                "kind": "arg",
                "path": "chain_data.chain_id"
              }
            ]
          }
        },
        {
          "name": "authority",
          "writable": true,
          "signer": true
        }
      ],
      "args": [
        {
          "name": "chainData",
          "type": {
            "defined": {
              "name": "chainStateData"
            }
          }
        }
      ]
    },
    {
      "name": "initialize",
      "discriminator": [
        175,
        175,
        109,
        31,
        13,
        152,
        155,
        237
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true
        }
      ],
      "args": []
    },
    {
      "name": "initializeTreasury",
      "discriminator": [
        124,
        186,
        211,
        195,
        85,
        165,
        129,
        166
      ],
      "accounts": [
        {
          "name": "treasury",
          "writable": true,
          "signer": true
        },
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "verifyState",
      "discriminator": [
        176,
        212,
        160,
        44,
        101,
        59,
        214,
        140
      ],
      "accounts": [
        {
          "name": "stateAccount",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  116,
                  97,
                  116,
                  101
                ]
              },
              {
                "kind": "arg",
                "path": "chainId"
              }
            ]
          }
        },
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "chainData",
          "type": {
            "defined": {
              "name": "chainStateData"
            }
          }
        },
        {
          "name": "chainId",
          "type": "u32"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "batchCoordinationState",
      "discriminator": [
        65,
        165,
        112,
        105,
        122,
        173,
        209,
        211
      ]
    },
    {
      "name": "chainState",
      "discriminator": [
        130,
        46,
        94,
        156,
        79,
        53,
        170,
        50
      ]
    },
    {
      "name": "treasury",
      "discriminator": [
        238,
        239,
        123,
        238,
        89,
        1,
        168,
        253
      ]
    }
  ],
  "events": [
    {
      "name": "batchCoordination",
      "discriminator": [
        146,
        191,
        130,
        230,
        14,
        90,
        174,
        142
      ]
    },
    {
      "name": "immediateCoordination",
      "discriminator": [
        190,
        95,
        185,
        14,
        186,
        243,
        235,
        48
      ]
    },
    {
      "name": "performanceMetric",
      "discriminator": [
        45,
        239,
        140,
        203,
        169,
        129,
        64,
        87
      ]
    },
    {
      "name": "stateVerified",
      "discriminator": [
        15,
        55,
        0,
        17,
        115,
        93,
        87,
        19
      ]
    },
    {
      "name": "transactionProcessed",
      "discriminator": [
        85,
        248,
        228,
        154,
        17,
        245,
        73,
        124
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "invalidBlockNumber",
      "msg": "Invalid block number"
    },
    {
      "code": 6001,
      "name": "invalidBlockHash",
      "msg": "Invalid block hash"
    },
    {
      "code": 6002,
      "name": "invalidTimestamp",
      "msg": "Invalid timestamp"
    },
    {
      "code": 6003,
      "name": "verificationFailed",
      "msg": "Verification failed"
    },
    {
      "code": 6004,
      "name": "tooManyTransactions",
      "msg": "Too many transactions in batch"
    },
    {
      "code": 6005,
      "name": "staleBlockNumber",
      "msg": "Stale block number"
    },
    {
      "code": 6006,
      "name": "batchTooLarge",
      "msg": "Batch too large"
    },
    {
      "code": 6007,
      "name": "coordinationTimeout",
      "msg": "Coordination timeout"
    },
    {
      "code": 6008,
      "name": "invalidChainConfig",
      "msg": "Invalid chain configuration"
    }
  ],
  "types": [
    {
      "name": "batchCoordination",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "batchId",
            "type": "u64"
          },
          {
            "name": "chainCount",
            "type": "u32"
          },
          {
            "name": "processingTimeMs",
            "type": "u64"
          },
          {
            "name": "targetMet",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "batchCoordinationState",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "batchId",
            "type": "u64"
          },
          {
            "name": "chainCount",
            "type": "u32"
          },
          {
            "name": "startTime",
            "type": "i64"
          },
          {
            "name": "processingTimeMs",
            "type": "u64"
          },
          {
            "name": "chainIds",
            "type": {
              "array": [
                "u32",
                100
              ]
            }
          },
          {
            "name": "blockNumbers",
            "type": {
              "array": [
                "u64",
                100
              ]
            }
          }
        ]
      }
    },
    {
      "name": "chainState",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "chainId",
            "type": "u32"
          },
          {
            "name": "blockNumber",
            "type": "u64"
          },
          {
            "name": "blockHash",
            "type": "bytes"
          },
          {
            "name": "timestamp",
            "type": "i64"
          },
          {
            "name": "verificationHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "lastUpdated",
            "type": "i64"
          },
          {
            "name": "transactionCount",
            "type": "u32"
          },
          {
            "name": "isStreaming",
            "type": "bool"
          },
          {
            "name": "coordinationLatencyMs",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "chainStateData",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "chainId",
            "type": "u32"
          },
          {
            "name": "blockNumber",
            "type": "u64"
          },
          {
            "name": "blockHash",
            "type": "bytes"
          },
          {
            "name": "timestamp",
            "type": "i64"
          },
          {
            "name": "transactions",
            "type": {
              "vec": {
                "defined": {
                  "name": "transactionData"
                }
              }
            }
          }
        ]
      }
    },
    {
      "name": "immediateCoordination",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "chainId",
            "type": "u32"
          },
          {
            "name": "blockNumber",
            "type": "u64"
          },
          {
            "name": "processingTimeMs",
            "type": "u64"
          },
          {
            "name": "coordinationTimestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "performanceMetric",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "metricType",
            "type": "string"
          },
          {
            "name": "value",
            "type": "u64"
          },
          {
            "name": "timestamp",
            "type": "i64"
          },
          {
            "name": "chainId",
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "stateVerified",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "chainId",
            "type": "u32"
          },
          {
            "name": "blockNumber",
            "type": "u64"
          },
          {
            "name": "verificationHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "timestamp",
            "type": "i64"
          },
          {
            "name": "transactionCount",
            "type": "u32"
          },
          {
            "name": "processingTimeMs",
            "type": "u64"
          },
          {
            "name": "isRealtime",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "transactionData",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "txHash",
            "type": "bytes"
          },
          {
            "name": "fromAddress",
            "type": "bytes"
          },
          {
            "name": "toAddress",
            "type": "bytes"
          },
          {
            "name": "value",
            "type": "u64"
          },
          {
            "name": "gasUsed",
            "type": "u64"
          },
          {
            "name": "status",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "transactionProcessed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "chainId",
            "type": "u32"
          },
          {
            "name": "blockNumber",
            "type": "u64"
          },
          {
            "name": "txIndex",
            "type": "u32"
          },
          {
            "name": "txHash",
            "type": "bytes"
          },
          {
            "name": "status",
            "type": "u8"
          },
          {
            "name": "gasUsed",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "treasury",
      "docs": [
        "Treasury account to store collected fees"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "totalFees",
            "type": "u64"
          },
          {
            "name": "transactionCount",
            "type": "u64"
          },
          {
            "name": "owner",
            "type": "pubkey"
          }
        ]
      }
    }
  ]
};
