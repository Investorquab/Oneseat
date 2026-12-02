import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";
import * as dotenv from "dotenv";

dotenv.config();

const PRIVATE_KEY = process.env.PRIVATE_KEY;
const accounts = PRIVATE_KEY ? [PRIVATE_KEY] : [];

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: { enabled: true, runs: 200 },
    },
  },
  networks: {
    // Celo mainnet (chainId 42220)
    celo: {
      url: process.env.CELO_RPC_URL || "https://forno.celo.org",
      accounts,
      chainId: 42220,
    },
    // Celo Sepolia testnet (chainId 11142220)
    celoSepolia: {
      url:
        process.env.CELO_SEPOLIA_RPC_URL ||
        "https://forno.celo-sepolia.celo-testnet.org",
      accounts,
      chainId: 11142220,
    },
  },
  etherscan: {
    // Celoscan verification (set CELOSCAN_API_KEY to verify on mainnet)
    apiKey: {
      celo: process.env.CELOSCAN_API_KEY || "",
    },
    customChains: [
      {
        network: "celo",
        chainId: 42220,
        urls: {
          apiURL: "https://api.celoscan.io/api",
          browserURL: "https://celoscan.io",
        },
      },
    ],
  },
};

export default config;
