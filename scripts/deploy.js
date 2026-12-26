const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

/**
 * Script Deployment VeriBidProcurement untuk Jaringan CointMU Devnet (Chain ID: 1912)
 * - Menggunakan DEPLOYER_PRIVATE_KEY dari .env sebagai Admin & Buyer awal.
 * - KYB_REGISTRAR_ADDRESS bersifat opsional (jika kosong, otomatis memakai alamat deployer
 *   dan dapat dipindahkan ke wallet lain melalui panel Admin di UI).
 * - Menyimpan `address`, `chainId`, `deployBlock`, dan `abi` ke `frontend/abi/VeriBidProcurement.json`.
 */
async function main() {
  const { ethers, network, artifacts } = hre;

  if (network.name === "cointmu") {
    const rpcUrl = (process.env.COINTMU_RPC_URL || "").trim();
    const privKey = (process.env.DEPLOYER_PRIVATE_KEY || "").trim();

    if (!rpcUrl || !privKey) {
      throw new Error(
        "COINTMU_RPC_URL dan DEPLOYER_PRIVATE_KEY wajib diisi di file .env sebelum menjalankan deploy ke jaringan cointmu."
      );
    }
  }

  const signers = await ethers.getSigners();
  if (!signers || signers.length === 0) {
    throw new Error(
      "Tidak ada signer yang terdeteksi. Pastikan DEPLOYER_PRIVATE_KEY pada file .env sudah diisi dengan benar."
    );
  }

  const deployer = signers[0];
  const rawKybAddress = (process.env.KYB_REGISTRAR_ADDRESS || "").trim();

  let kybRegistrarAddress = deployer.address;
  let kybModeLabel = "Otomatis menggunakan alamat Deployer (dapat diubah lewat Panel Admin UI)";

  if (rawKybAddress) {
    if (!ethers.isAddress(rawKybAddress)) {
      throw new Error(
        `KYB_REGISTRAR_ADDRESS ("${rawKybAddress}") bukan alamat wallet EVM yang valid. Kosongkan atau isi alamat 0x... yang benar.`
      );
    }
    kybRegistrarAddress = ethers.getAddress(rawKybAddress);
    kybModeLabel = "Menggunakan KYB_REGISTRAR_ADDRESS dari .env";
  }

  const networkInfo = await ethers.provider.getNetwork();
  const chainId = Number(networkInfo.chainId);
  const rpcUrl = network.name === "cointmu" ? new URL((process.env.COINTMU_RPC_URL || "").trim()) : null;
  const isLocal = rpcUrl && ["127.0.0.1", "localhost", "[::1]"].includes(rpcUrl.hostname) &&
    !rpcUrl.username && !rpcUrl.password && !rpcUrl.search && !rpcUrl.hash;
  const balanceWei = await ethers.provider.getBalance(deployer.address);

  console.log("=================================================================");
  console.log("  VeriBid Procurement — Deployment CointMU Devnet");
  console.log("=================================================================");
  console.log(`Network          : ${network.name}`);
  console.log(`Chain ID         : ${chainId}`);
  console.log(`Deployer (Admin) : ${deployer.address}`);
  console.log(`KYB Registrar    : ${kybRegistrarAddress}`);
  console.log(`Mode KYB         : ${kybModeLabel}`);
  console.log(`Saldo Deployer   : ${ethers.formatEther(balanceWei)} CMU`);
  console.log("-----------------------------------------------------------------");

  if (balanceWei === 0n) {
    throw new Error(
      `Saldo Wallet Dev (${deployer.address}) adalah 0 CMU. Pastikan wallet memiliki saldo untuk biaya gas di CointMU Devnet.`
    );
  }

  console.log("[1/2] Men-deploy smart contract VeriBidProcurement...");
  const VeriBidFactory = await ethers.getContractFactory("VeriBidProcurement", deployer);
  const veriBid = await VeriBidFactory.deploy(kybRegistrarAddress);
  await veriBid.waitForDeployment();

  const contractAddress = await veriBid.getAddress();
  const deployTx = veriBid.deploymentTransaction();
  const receipt = deployTx ? await deployTx.wait() : null;
  const deployBlock = receipt ? Number(receipt.blockNumber) : 0;

  console.log(`Alamat Kontrak   : ${contractAddress}`);
  console.log(`Tx Hash Deploy   : ${deployTx ? deployTx.hash : "-"}`);
  console.log(`Block Deploy     : #${deployBlock}`);

  console.log("[2/2] Mengekspor ABI & metadata deployment ke frontend...");
  const contractArtifact = await artifacts.readArtifact("VeriBidProcurement");

  const payload = {
    contractName: "VeriBidProcurement",
    address: contractAddress,
    chainId,
    networkName: network.name,
    deployer: deployer.address,
    kybRegistrar: kybRegistrarAddress,
    deploymentTxHash: deployTx ? deployTx.hash : null,
    deployBlock,
    deployedAt: new Date().toISOString(),
    ...(isLocal ? { rpcUrl: rpcUrl.href } : {}),
    abi: contractArtifact.abi,
  };

  const frontendAbiDir = path.join(__dirname, "..", "frontend", "abi");
  fs.mkdirSync(frontendAbiDir, { recursive: true });
  const frontendAbiPath = path.join(frontendAbiDir, isLocal ? "VeriBidProcurement.local.json" : "VeriBidProcurement.json");
  fs.writeFileSync(frontendAbiPath, JSON.stringify(payload, null, 2), "utf8");

  const deploymentsDir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(deploymentsDir, { recursive: true });
  const deploymentLogPath = path.join(deploymentsDir, `${network.name}.json`);
  fs.writeFileSync(deploymentLogPath, JSON.stringify(payload, null, 2), "utf8");

  console.log(`  Frontend ABI   : ${frontendAbiPath}`);
  console.log(`  Deployment Log : ${deploymentLogPath}`);
  console.log("=================================================================");
  console.log("  Deployment Berhasil! Jalankan frontend untuk mulai menggunakan DApp.");
  console.log("=================================================================");
}

main().catch((error) => {
  console.error("\n[DEPLOYMENT GAGAL]", error.message || error);
  process.exitCode = 1;
});
