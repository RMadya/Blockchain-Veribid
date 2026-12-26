/**
 * VeriBid — Analytics Demo Seeder (LOCAL DEVELOPMENT ONLY)
 *
 * Populates the local CointMU development node with tender lifecycles so the
 * Blockchain Analytics Dashboard can be verified against real on-chain state and logs:
 *
 *   Tender #1  Finalized           3 commitments, 2 reveals, 2 refunds, 1 slash
 *   Tender #2  Cancelled           1 commitment, 1 refund
 *   Tender #3  AwaitingFinalization 3 commitments, 2 reveals (1 unresolved defaulter)
 *   Tender #4  Commit (active)     2 commitments
 *   Tender #5  Reveal (active)     3 commitments, 1 reveal
 *   Tender #6  Commit (active)     no bids, available for metadata edits
 *
 * Usage:  npx hardhat run scripts/seed-analytics-demo.js --network cointmu
 * Never run this against a public network.
 */
const hre = require("hardhat");

const PROPOSAL_CID = "bafybeihkoviema7g3gxyt6la7vd5ho32ictqbilu3wnlo3rs7ewhnp7lly";
const RKS_CID = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";

async function advance(seconds) {
  await hre.network.provider.send("evm_increaseTime", [seconds]);
  await hre.network.provider.send("evm_mine");
}

async function main() {
  const { ethers, network } = hre;
  const url = new URL(network.config.url || "http://invalid.invalid");
  if (network.name !== "cointmu" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
    throw new Error("Seeder hanya dapat dijalankan pada RPC CointMU loopback.");
  }
  const deployment = require("../frontend/abi/VeriBidProcurement.local.json");
  const rpc = new ethers.JsonRpcProvider(url.href);
  const chainId = (await rpc.getNetwork()).chainId;
  if (chainId !== BigInt(deployment.chainId) || await rpc.getCode(deployment.address) === "0x") {
    throw new Error("ABI atau alamat deployment lokal tidak sesuai dengan RPC.");
  }
  const [buyer] = await ethers.getSigners();
  const accounts = await rpc.listAccounts();
  const registrar = accounts.find((account) => account.address === deployment.kybRegistrar);
  const vendors = accounts.filter((account) => account.address !== buyer.address && account.address !== registrar?.address);
  if (!registrar || vendors.length < 6) throw new Error("Akun dev registrar dan vendor belum tersedia.");
  const [vendorA, vendorB, vendorC, vendorD, vendorE, vendorF] = vendors;
  const veriBid = await ethers.getContractAt("VeriBidProcurement", deployment.address);
  if (await veriBid.tenderCount() !== 0n) throw new Error("Seeder memerlukan deployment demo baru.");

  async function makeCommitment(tenderId, amount, salt, vendorAddress) {
    return veriBid.computeCommitmentHash(tenderId, vendorAddress, amount, salt);
  }

  console.log("== 1. Registering vendors (KYB registrar) ==");
  const vendorList = [
    [vendorA, "PT Sinar Teknologi Nusantara"],
    [vendorB, "CV Bintang Logistik Prima"],
    [vendorC, "PT Andalan Infrastruktur Digital"],
    [vendorD, "PT Mitra Karya Konstruksi"],
    [vendorE, "CV Sentra Solusi Terpadu"],
    [vendorF, "PT Nusantara Rekayasa Utama"],
  ];
  for (const [vendor, name] of vendorList) {
    await (await veriBid.connect(registrar).registerVendor(vendor.address, name)).wait();
  }
  console.log(`   ${vendorList.length} vendors registered`);

  console.log("== 2. Tender #1 — full lifecycle (finalized) ==");
  await (
    await veriBid
      .connect(buyer)
      .createTender(
        "Pengadaan 50 Unit Enterprise Rack Server & Redundant UPS",
        "Data transaksi untuk demonstrasi VeriBid.",
        ethers.parseEther("120"),
        ethers.parseEther("2"),
        1800,
        900,
        RKS_CID
      )
  ).wait();

  const t1Bond = ethers.parseEther("2");
  const t1Bids = [
    { signer: vendorA, amount: ethers.parseEther("84.5"), salt: ethers.id("salt-a-1") },
    { signer: vendorB, amount: ethers.parseEther("91"), salt: ethers.id("salt-b-1") },
    { signer: vendorC, amount: ethers.parseEther("75"), salt: ethers.id("salt-c-1") },
  ];
  for (const bid of t1Bids) {
    const hash = await makeCommitment(1n, bid.amount, bid.salt, bid.signer.address);
    await (
      await veriBid.connect(bid.signer).commitBid(1n, hash, PROPOSAL_CID, { value: t1Bond })
    ).wait();
  }
  await advance(1810);
  await (await veriBid.connect(vendorB).revealBid(1n, t1Bids[1].amount, t1Bids[1].salt)).wait();
  await (await veriBid.connect(vendorA).revealBid(1n, t1Bids[0].amount, t1Bids[0].salt)).wait();
  // vendorC intentionally fails to reveal (will be slashed)
  await advance(910);
  await (await veriBid.connect(buyer).finalizeTender(1n)).wait();
  await (await veriBid.connect(vendorA).withdrawRefund(1n)).wait();
  await (await veriBid.connect(vendorB).withdrawRefund(1n)).wait();
  await (await veriBid.connect(buyer).slashNonRevealer(1n, vendorC.address)).wait();
  console.log("   Tender #1 finalized: 2 reveals, 2 refunds, 1 slash");

  console.log("== 3. Tender #2 — cancelled during commit ==");
  await (
    await veriBid
      .connect(buyer)
      .createTender(
        "Pengadaan Lisensi Perangkat Lunak ERP (36 Bulan)",
        "Data transaksi untuk demonstrasi VeriBid.",
        ethers.parseEther("60"),
        ethers.parseEther("1.5"),
        1800,
        900,
        RKS_CID
      )
  ).wait();
  const t2Hash = await makeCommitment(2n, ethers.parseEther("55.25"), ethers.id("salt-a-2"), vendorA.address);
  await (await veriBid.connect(vendorA).commitBid(2n, t2Hash, PROPOSAL_CID, { value: ethers.parseEther("1.5") })).wait();
  await (await veriBid.connect(buyer).cancelTender(2n, "Revisi spesifikasi teknis oleh komite pengadaan")).wait();
  await (await veriBid.connect(vendorA).withdrawRefund(2n)).wait();
  console.log("   Tender #2 cancelled, bond refunded");

  console.log("== 4. Tender #3 — awaiting finalization (one defaulter) ==");
  await (
    await veriBid
      .connect(buyer)
      .createTender(
        "Modernisasi Jaringan Fiber Optik Gedung Operasi",
        "Data transaksi untuk demonstrasi VeriBid.",
        ethers.parseEther("80"),
        ethers.parseEther("2"),
        600,
        1200,
        RKS_CID
      )
  ).wait();
  const t3Bond = ethers.parseEther("2");
  const t3Bids = [
    { signer: vendorD, amount: ethers.parseEther("72.75"), salt: ethers.id("salt-d-3") },
    { signer: vendorE, amount: ethers.parseEther("69.4"), salt: ethers.id("salt-e-3") },
    { signer: vendorF, amount: ethers.parseEther("66.1"), salt: ethers.id("salt-f-3") },
  ];
  for (const bid of t3Bids) {
    const hash = await makeCommitment(3n, bid.amount, bid.salt, bid.signer.address);
    await (await veriBid.connect(bid.signer).commitBid(3n, hash, PROPOSAL_CID, { value: t3Bond })).wait();
  }
  await advance(610);
  await (await veriBid.connect(vendorD).revealBid(3n, t3Bids[0].amount, t3Bids[0].salt)).wait();
  await (await veriBid.connect(vendorE).revealBid(3n, t3Bids[1].amount, t3Bids[1].salt)).wait();
  // vendorF never reveals → unresolved defaulter, tender left unfinalized
  console.log("   Tender #3: 3 commitments, 2 reveals, awaiting finalization");

  console.log("== 5. Tender #4 — active commit phase ==");
  await (
    await veriBid
      .connect(buyer)
      .createTender(
        "Pembangunan Gudang Otomasi & Sistem WMS",
        "Data transaksi untuk demonstrasi VeriBid.",
        ethers.parseEther("250"),
        ethers.parseEther("3"),
        86400,
        43200,
        RKS_CID
      )
  ).wait();
  const t4Bond = ethers.parseEther("3");
  for (const [signer, amount, saltTag] of [
    [vendorA, ethers.parseEther("240.5"), "salt-a-4"],
    [vendorC, ethers.parseEther("236.9"), "salt-c-4"],
  ]) {
    const hash = await makeCommitment(4n, amount, ethers.id(saltTag), signer.address);
    await (await veriBid.connect(signer).commitBid(4n, hash, PROPOSAL_CID, { value: t4Bond })).wait();
  }
  console.log("   Tender #4: 2 sealed commitments in flight");

  console.log("== 6. Tender #5 — active reveal phase ==");
  await advance(610); // closes Tender #3 reveal window (1200s) → AwaitingFinalization
  await advance(600); // keep Tender #4 safely inside its 24h commit window
  await (
    await veriBid
      .connect(buyer)
      .createTender(
        "Pengadaan Armada Kendaraan Operasional Lapangan",
        "Data transaksi untuk demonstrasi VeriBid.",
        ethers.parseEther("150"),
        ethers.parseEther("1"),
        600,
        3600,
        RKS_CID
      )
  ).wait();
  const t5Bond = ethers.parseEther("1");
  const t5Bids = [
    { signer: vendorA, amount: ethers.parseEther("148.2"), salt: ethers.id("salt-a-5") },
    { signer: vendorB, amount: ethers.parseEther("142.6"), salt: ethers.id("salt-b-5") },
    { signer: vendorD, amount: ethers.parseEther("139.9"), salt: ethers.id("salt-d-5") },
  ];
  for (const bid of t5Bids) {
    const hash = await makeCommitment(5n, bid.amount, bid.salt, bid.signer.address);
    await (await veriBid.connect(bid.signer).commitBid(5n, hash, PROPOSAL_CID, { value: t5Bond })).wait();
  }
  await advance(610);
  await (await veriBid.connect(vendorD).revealBid(5n, t5Bids[2].amount, t5Bids[2].salt)).wait();
  console.log("   Tender #5: 3 commitments, 1 reveal (reveal window open)");

  console.log("== 7. Tender #6 — brand new tender, zero bids (empty-state coverage) ==");
  await (
    await veriBid
      .connect(buyer)
      .createTender(
        "Studi Kelayakan & Desain Sistem Monitoring Energi",
        "Data transaksi untuk demonstrasi VeriBid.",
        ethers.parseEther("35"),
        ethers.parseEther("0.5"),
        7200,
        3600,
        RKS_CID
      )
  ).wait();
  console.log("   Tender #6 created without any bids");

  const count = await veriBid.tenderCount();
  console.log(`\nSeed complete — tenderCount = ${count}`);

  // ---- Ground-truth summary used by ANALYTICS_TEST_REPORT.md ----
  const rows = [];
  for (let id = 1n; id <= count; id++) {
    const t = await veriBid.getTender(id);
    rows.push({
      id: Number(id),
      phase: Number(t.currentPhase),
      totalBids: Number(t.totalCommits),
      revealedCount: Number(t.revealedCount),
      escrowedWei: t.escrowedBonds.toString(),
      bidBondEth: ethers.formatEther(t.bidBond),
    });
  }
  console.log("Ground truth:", JSON.stringify(rows, null, 2));
}

main().catch((err) => {
  console.error(err.shortMessage || err.message);
  process.exitCode = 1;
});
