/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/coordinator.json`.
 */
export type Coordinator = {
  "address": "CZP1U8GuiYYW8P3FRTb23nkFBKiKHcwX64oxxMp9QYtP",
  "metadata": {
    "name": "coordinator",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Switchboard Coordinator Program",
    "repository": "https://github.com/cryptuon/switchboard"
  },
  "instructions": [
    {
      "name": "coordinateUnlimitedChains",
      "docs": [
        "Stream-optimized coordination for unlimited chains"
      ],
      "discriminator": [
        119,
        187,
        254,
        184,
        69,
        10,
        107,
        218
      ],
      "accounts": [
        {
          "name": "coordinationAccount",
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
          "name": "chains",
          "type": {
            "vec": {
              "defined": {
                "name": "chainSyncInfo"
              }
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
      "name": "registerChain",
      "docs": [
        "Register a new chain for coordination"
      ],
      "discriminator": [
        230,
        181,
        152,
        173,
        20,
        163,
        157,
        243
      ],
      "accounts": [
        {
          "name": "registryAccount",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  104,
                  97,
                  105,
                  110
                ]
              },
              {
                "kind": "arg",
                "path": "chain_config.chain_id"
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
          "name": "chainConfig",
          "type": {
            "defined": {
              "name": "chainConfig"
            }
          }
        }
      ]
    },
    {
      "name": "syncState",
      "discriminator": [
        68,
        154,
        232,
        91,
        65,
        145,
        54,
        221
      ],
      "accounts": [
        {
          "name": "syncAccount",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  121,
                  110,
                  99
                ]
              },
              {
                "kind": "arg",
                "path": "sync_data.sync_id"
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
          "name": "syncData",
          "type": {
            "defined": {
              "name": "stateSyncData"
            }
          }
        }
      ]
    },
    {
      "name": "syncStateWithFee",
      "discriminator": [
        76,
        190,
        130,
        110,
        185,
        143,
        203,
        173
      ],
      "accounts": [
        {
          "name": "user",
          "docs": [
            "USER ACCOUNTS"
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "treasury",
          "docs": [
            "TREASURY ACCOUNT"
          ],
          "writable": true
        },
        {
          "name": "systemProgram",
          "docs": [
            "SYSTEM PROGRAM"
          ],
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "chainRegistry",
      "discriminator": [
        119,
        7,
        172,
        219,
        63,
        243,
        194,
        231
      ]
    },
    {
      "name": "syncStatus",
      "discriminator": [
        107,
        91,
        89,
        71,
        196,
        62,
        183,
        87
      ]
    },
    {
      "name": "unlimitedCoordinationState",
      "discriminator": [
        142,
        148,
        126,
        194,
        75,
        69,
        62,
        178
      ]
    }
  ],
  "events": [
    {
      "name": "chainCoordinated",
      "discriminator": [
        208,
        237,
        191,
        70,
        215,
        138,
        241,
        209
      ]
    },
    {
      "name": "chainRegistered",
      "discriminator": [
        249,
        198,
        244,
        115,
        251,
        62,
        51,
        97
      ]
    },
    {
      "name": "coordinationBatch",
      "discriminator": [
        240,
        173,
        131,
        15,
        125,
        18,
        89,
        163
      ]
    },
    {
      "name": "stateSynchronized",
      "discriminator": [
        162,
        244,
        75,
        1,
        37,
        206,
        88,
        89
      ]
    },
    {
      "name": "unlimitedCoordination",
      "discriminator": [
        164,
        176,
        185,
        253,
        63,
        173,
        62,
        217
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "noChainStates",
      "msg": "No chain states provided"
    },
    {
      "code": 6001,
      "name": "tooManyChains",
      "msg": "Too many chains for single batch"
    },
    {
      "code": 6002,
      "name": "invalidChainId",
      "msg": "Invalid chain ID"
    },
    {
      "code": 6003,
      "name": "invalidBlockNumber",
      "msg": "Invalid block number"
    },
    {
      "code": 6004,
      "name": "batchTooLarge",
      "msg": "Batch size exceeds limit"
    },
    {
      "code": 6005,
      "name": "chainNotRegistered",
      "msg": "Chain not registered"
    },
    {
      "code": 6006,
      "name": "coordinationTimeout",
      "msg": "Coordination timeout exceeded"
    },
    {
      "code": 6007,
      "name": "invalidChainConfig",
      "msg": "Invalid chain configuration"
    },
    {
      "code": 6008,
      "name": "duplicateChain",
      "msg": "Duplicate chain registration"
    }
  ],
  "types": [
    {
      "name": "chainConfig",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "chainId",
            "type": "u32"
          },
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "chainType",
            "type": {
              "defined": {
                "name": "chainType"
              }
            }
          },
          {
            "name": "coordinationPriority",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "chainCoordinated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "coordinationId",
            "type": "u64"
          },
          {
            "name": "chainId",
            "type": "u32"
          },
          {
            "name": "blockNumber",
            "type": "u64"
          },
          {
            "name": "stateHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "batchNumber",
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "chainRegistered",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "chainId",
            "type": "u32"
          },
          {
            "name": "chainName",
            "type": "string"
          },
          {
            "name": "chainType",
            "type": {
              "defined": {
                "name": "chainType"
              }
            }
          },
          {
            "name": "registrationTimestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "chainRegistry",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "chainId",
            "type": "u32"
          },
          {
            "name": "chainName",
            "type": "string"
          },
          {
            "name": "chainType",
            "type": {
              "defined": {
                "name": "chainType"
              }
            }
          },
          {
            "name": "isActive",
            "type": "bool"
          },
          {
            "name": "registrationTimestamp",
            "type": "i64"
          },
          {
            "name": "lastCoordination",
            "type": "i64"
          },
          {
            "name": "totalCoordinations",
            "type": "u64"
          },
          {
            "name": "averageCoordinationTimeMs",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "chainSyncEntry",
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
            "name": "stateHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "syncTimestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "chainSyncInfo",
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
            "name": "stateHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          }
        ]
      }
    },
    {
      "name": "chainType",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "ethereum"
          },
          {
            "name": "polygon"
          },
          {
            "name": "arbitrum"
          },
          {
            "name": "optimism"
          },
          {
            "name": "bsc"
          },
          {
            "name": "avalanche"
          },
          {
            "name": "solana"
          },
          {
            "name": "near"
          },
          {
            "name": "cosmos"
          },
          {
            "name": "other",
            "fields": [
              "string"
            ]
          }
        ]
      }
    },
    {
      "name": "coordinationBatch",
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
            "name": "batchProcessingTimeMs",
            "type": "u64"
          },
          {
            "name": "cumulativeChains",
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "stateSyncData",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "syncId",
            "type": "u64"
          },
          {
            "name": "chainStates",
            "type": {
              "vec": {
                "defined": {
                  "name": "chainSyncInfo"
                }
              }
            }
          }
        ]
      }
    },
    {
      "name": "stateSynchronized",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "syncId",
            "type": "u64"
          },
          {
            "name": "chainCount",
            "type": "u32"
          },
          {
            "name": "timestamp",
            "type": "i64"
          },
          {
            "name": "processingTimeMs",
            "type": "u64"
          },
          {
            "name": "batchHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "targetMet",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "syncStatus",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "syncId",
            "type": "u64"
          },
          {
            "name": "lastSyncTimestamp",
            "type": "i64"
          },
          {
            "name": "chainCount",
            "type": "u32"
          },
          {
            "name": "batchHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "processingTimeMs",
            "type": "u64"
          },
          {
            "name": "successfullySynced",
            "type": "u32"
          },
          {
            "name": "isStreaming",
            "type": "bool"
          },
          {
            "name": "recentChains",
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "chainSyncEntry"
                  }
                },
                50
              ]
            }
          }
        ]
      }
    },
    {
      "name": "unlimitedCoordination",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "coordinationId",
            "type": "u64"
          },
          {
            "name": "totalChains",
            "type": "u32"
          },
          {
            "name": "batchesProcessed",
            "type": "u32"
          },
          {
            "name": "totalProcessingTimeMs",
            "type": "u64"
          },
          {
            "name": "averageTimePerChainMs",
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
      "name": "unlimitedCoordinationState",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "coordinationId",
            "type": "u64"
          },
          {
            "name": "totalChains",
            "type": "u32"
          },
          {
            "name": "startTimestamp",
            "type": "i64"
          },
          {
            "name": "processingTimeMs",
            "type": "u64"
          },
          {
            "name": "batchesProcessed",
            "type": "u32"
          },
          {
            "name": "averageLatencyMs",
            "type": "u64"
          }
        ]
      }
    }
  ]
};
