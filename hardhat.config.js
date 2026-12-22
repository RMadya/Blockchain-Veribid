require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config();

const COINTMU_RPC_URL = (process.env.COINTMU_RPC_URL || "").trim();
const COINTMU_CHAIN_ID = Number((process.env.COINTMU_CHAIN_ID || "1912").trim());
const DEPLOYER_PRIVATE_KEY = (process.env.DEPLOYER_PRIVATE_KEY || "").trim();

/**
 * Mendeteksi apakah perintah CLI Hardhat sedang menargetkan jaringan `cointmu`.
 */
function getRequestedNetwork() {
  if (process.env.HARDHAT_NETWORK) {
    return process.env.HARDHAT_NETWORK.trim();
  }
  const args = process.argv;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--network" && args[i + 1]) {
      return args[i + 1].trim();
    }
    if (args[i].startsWith("--network=")) {
      return args[i].slice("--network=".length).trim();
    }
  }
  return "";
}

/**
 * Normalisasi format private key (mendukung dengan atau tanpa prefix `0x`).
 */
function resolveDeployerAccounts(rawKey) {
  if (!rawKey) return [];
  const normalized = rawKey.startsWith("0x") ? rawKey : `0x${rawKey}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(normalized)) {
    throw new Error(
      "[KONFIGURASI .env TIDAK VALID] DEPLOYER_PRIVATE_KEY harus berupa 64 karakter heksadesimal (dengan atau tanpa awalan 0x)."
    );
  }
  return [normalized];
}

// Validasi ramah & eksplisit saat user menjalankan perintah ke jaringan `cointmu`
if (getRequestedNetwork() === "cointmu") {
  const missing = [];
  if (!COINTMU_RPC_URL) {
    missing.push(
      "  - COINTMU_RPC_URL masih kosong. Isi dengan URL RPC CointMU Devnet Anda di file .env."
    );
  } else if (!/^https?:\/\/.+/i.test(COINTMU_RPC_URL)) {
    throw new Error(
      `[KONFIGURASI .env TIDAK VALID] COINTMU_RPC_URL ("${COINTMU_RPC_URL}") harus diawali http:// atau https://.`
    );
  }

  if (!DEPLOYER_PRIVATE_KEY) {
    missing.push(
      "  - DEPLOYER_PRIVATE_KEY masih kosong. Isi dengan Private Key Wallet Dev Anda di file .env."
    );
  }

  if (missing.length > 0) {
    console.error("\n===================================================================");
    console.error("  [KONFIGURASI .env BELUM LENGKAP UNTUK DEPLOY COINTMU DEVNET]");
    console.error("===================================================================");
    console.error("Pastikan Anda sudah menyalin `.env.example` menjadi `.env` dan mengisi:");
    for (const msg of missing) {
      console.error(msg);
    }
    console.error("===================================================================\n");
    process.exit(1);
  }
}

const networks = {
  hardhat: {
    chainId: Number.isInteger(COINTMU_CHAIN_ID) && COINTMU_CHAIN_ID > 0 ? COINTMU_CHAIN_ID : 1912,
  },
};

if (COINTMU_RPC_URL) {
  networks.cointmu = {
    url: COINTMU_RPC_URL,
    chainId: Number.isInteger(COINTMU_CHAIN_ID) && COINTMU_CHAIN_ID > 0 ? COINTMU_CHAIN_ID : 1912,
    accounts: resolveDeployerAccounts(DEPLOYER_PRIVATE_KEY),
    timeout: 60000,
  };
}

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.20",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
      // Target EVM Paris menjamin kompatibilitas penuh pada node CointMU Devnet (tanpa opcode PUSH0 Shanghai)
      evmVersion: "paris",
    },
  },
  networks,
  gasReporter: {
    enabled: process.env.REPORT_GAS === "true",
    currency: "USD",
  },
  paths: {
    sources: "./contracts",
    tests: "./test",
    cache: "./cache",
    artifacts: "./artifacts",
  },
};
