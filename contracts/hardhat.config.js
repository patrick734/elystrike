require("@nomicfoundation/hardhat-toolbox");
require("./solc-override");

const fs = require("fs");
const os = require("os");
const path = require("path");

const { ELYSIUM_RPC_URL, DEPLOYER_ACCOUNT, DEPLOYER_PASSWORD_FILE, FORK, FORK_BLOCK } = process.env;
const RPC = ELYSIUM_RPC_URL || "https://rpc.elysium.kinetiq.xyz";

// The deployer signs from an encrypted keystore (~/.foundry/keystores/<DEPLOYER_ACCOUNT>) unlocked with a
// password file. The key is decrypted in memory only, only for --network elysium, and never printed or written.
function deployerAccounts() {
  if (!process.argv.includes("elysium") && process.env.HARDHAT_NETWORK !== "elysium") return [];
  const ks = path.join(os.homedir(), ".foundry", "keystores", DEPLOYER_ACCOUNT || "elystrike-dev");
  if (!fs.existsSync(ks)) return [];
  const pw = DEPLOYER_PASSWORD_FILE || path.join(os.homedir(), ".foundry", "elystrike.pw");
  const { Wallet } = require("ethers");
  const wallet = Wallet.fromEncryptedJsonSync(fs.readFileSync(ks, "utf8"), fs.readFileSync(pw, "utf8").trim());
  return [wallet.privateKey];
}

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.26",
    settings: {
      evmVersion: "cancun",
      viaIR: true,
      optimizer: { enabled: true, runs: 200 },
    },
  },
  paths: {
    sources: "./src",
    tests: "./test/unit",
  },
  mocha: { timeout: 60_000 },
  networks: {
    hardhat: {
      chains: { 99901: { hardforkHistory: { cancun: 0 } } },
      // FORK=1: a local copy of Elysium, for the launch rehearsal.
      ...(FORK && {
        chainId: 99901,
        forking: { url: RPC, ...(FORK_BLOCK && { blockNumber: Number(FORK_BLOCK) }) },
      }),
    },
    // Local node on a separate port, used by the keeper's tests (keeper/README.md).
    keeper: { url: "http://127.0.0.1:8547" },
    elysium: {
      url: RPC,
      chainId: 99901,
      accounts: deployerAccounts(),
    },
    // Read-only connection for source verification (scripts/verify.js): no wallet is unlocked.
    explorer: { url: RPC, chainId: 99901 },
  },
  // Source verification on the Elysium explorer (Blockscout). Public and free: no API key.
  etherscan: { enabled: false },
  sourcify: { enabled: false },
  blockscout: {
    enabled: true,
    customChains: [
      {
        network: "elysium",
        chainId: 99901,
        urls: {
          apiURL: process.env.VERIFY_API_URL || "https://elysium.kinetiq.xyz/api",
          browserURL: process.env.VERIFY_BROWSER_URL || "https://elysium.kinetiq.xyz/explorer",
        },
      },
    ],
  },
};
