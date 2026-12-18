module.exports = {
  preset: "ts-jest",
  // @solana/web3.js -> rpc-websockets requires uuid@14, which is ESM-only and
  // cannot be loaded by Jest's CommonJS runtime. Point Jest at the CommonJS
  // uuid@8 that is hoisted to the workspace root, as oracle-service does.
  moduleNameMapper: {
    "^uuid$": require.resolve("uuid")
  },
  "testEnvironment": "node",
  "roots": [
    "<rootDir>/src",
    "<rootDir>/tests"
  ],
  "testMatch": [
    "**/__tests__/**/*.{js,ts}",
    "**/?(*.)+(spec|test).{js,ts}"
  ],
  "transform": {
    "^.+\\.tsx?$": "ts-jest"
  },
  "moduleFileExtensions": [
    "ts",
    "tsx",
    "js",
    "jsx",
    "json",
    "node"
  ]
};