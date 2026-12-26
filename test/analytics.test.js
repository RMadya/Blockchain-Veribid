const { expect } = require("chai");
const { ethers, artifacts } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

/**
 * The analytics dashboard is a browser module (single IIFE exposing
 * `window.VeriBidAnalytics`). To test it in Node we load the *real* file into a
 * fresh V8 context that has `ethers` but no `document`/`window`, so the module
 * takes its headless code path: RPC reads + aggregation work, DOM rendering is
 * skipped. Nothing is re-implemented here — the shipped file is what runs.
 */
function loadAnalyticsModule() {
  const source = fs.readFileSync(path.join(__dirname, "..", "frontend", "analytics.js"), "utf8");
  const sandbox = { ethers, console };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "frontend/analytics.js" });
  if (!sandbox.VeriBidAnalytics) throw new Error("analytics.js did not expose its API");
  return sandbox.VeriBidAnalytics;
}

const Analytics = loadAnalyticsModule();
const T = Analytics.__test;

const ZERO = "0x0000000000000000000000000000000000000000";
const ONE_ETH = ethers.parseEther("1");

/** Minimal TenderView-shaped fixture (mirrors `normalizeTender` output). */
function tenderFixture(overrides) {
  return Object.assign(
    {
      id: 1,
      buyer: ZERO,
      title: "Fixture tender",
      maxBudget: ethers.parseEther("100"),
      bidBond: ONE_ETH,
      createdAt: 1000,
      commitDeadline: 2000,
      revealDeadline: 3000,
      totalBids: 0,
      revealedCount: 0,
      totalBondEscrowed: 0n,
      winningVendor: ZERO,
      lowestValidBid: 0n,
      finalized: false,
      cancelled: false,
      phase: 0,
    },
    overrides
  );
}

function logFixture(name, args, blockNumber, index = 0, timestamp = null) {
  return {
    name,
    args,
    blockNumber,
    index,
    txHash: `0x${String(blockNumber).padStart(64, "0")}`,
    timestamp,
  };
}

/**
 * Canonical fixture used by the pure-aggregation tests.
 *
 *   Tender 1  Finalized        3 commits, 2 reveals, 2 refunds, 1 slash  (escrow 0)
 *   Tender 2  Commit (open)    2 commits, 0 reveals                      (escrow 6 ETH)
 *   Tender 3  Reveal (open)    3 commits, 1 reveal                       (escrow 3 ETH)
 *   chain "now" = 4000  →  only Tender 1 counts toward reveal compliance
 */
function buildFixture() {
  const vendors = {
    A: "0x1111111111111111111111111111111111111111",
    B: "0x2222222222222222222222222222222222222222",
    C: "0x3333333333333333333333333333333333333333",
    D: "0x4444444444444444444444444444444444444444",
    E: "0x5555555555555555555555555555555555555555",
  };

  const tenders = [
    tenderFixture({ id: 1, phase: 3, finalized: true, totalBids: 3, revealedCount: 2, revealDeadline: 3000 }),
    tenderFixture({ id: 2, phase: 0, totalBids: 2, revealedCount: 0, revealDeadline: 9000, totalBondEscrowed: ethers.parseEther("6") }),
    tenderFixture({ id: 3, phase: 1, totalBids: 3, revealedCount: 1, revealDeadline: 5000, totalBondEscrowed: ethers.parseEther("3") }),
  ];

  const bond2 = ethers.parseEther("2");
  const bond3 = ethers.parseEther("3");
  const bond1 = ethers.parseEther("1");

  const logs = [
    logFixture("TenderCreated", { tenderId: 1n, buyer: ZERO, title: "T1", maxBudget: 1n, bidBond: bond2, commitDeadline: 2000n, revealDeadline: 3000n }, 10, 0, 900),
    logFixture("BidCommitted", { tenderId: 1n, vendor: vendors.A, commitmentHash: "0x", proposalIpfsCid: "", bondDeposited: bond2, bidOrder: 1n, timestamp: 1000n }, 11, 0, 1000),
    logFixture("BidCommitted", { tenderId: 1n, vendor: vendors.B, commitmentHash: "0x", proposalIpfsCid: "", bondDeposited: bond2, bidOrder: 2n, timestamp: 1001n }, 12, 0, 1001),
    logFixture("BidCommitted", { tenderId: 1n, vendor: vendors.C, commitmentHash: "0x", proposalIpfsCid: "", bondDeposited: bond2, bidOrder: 3n, timestamp: 1002n }, 13, 0, 1002),
    logFixture("BidCommitted", { tenderId: 2n, vendor: vendors.A, commitmentHash: "0x", proposalIpfsCid: "", bondDeposited: bond3, bidOrder: 1n, timestamp: 1100n }, 14, 0, 1100),
    logFixture("BidCommitted", { tenderId: 2n, vendor: vendors.D, commitmentHash: "0x", proposalIpfsCid: "", bondDeposited: bond3, bidOrder: 2n, timestamp: 1101n }, 15, 0, 1101),
    logFixture("BidCommitted", { tenderId: 3n, vendor: vendors.B, commitmentHash: "0x", proposalIpfsCid: "", bondDeposited: bond1, bidOrder: 1n, timestamp: 1200n }, 16, 0, 1200),
    logFixture("BidCommitted", { tenderId: 3n, vendor: vendors.C, commitmentHash: "0x", proposalIpfsCid: "", bondDeposited: bond1, bidOrder: 2n, timestamp: 1201n }, 17, 0, 1201),
    logFixture("BidCommitted", { tenderId: 3n, vendor: vendors.E, commitmentHash: "0x", proposalIpfsCid: "", bondDeposited: bond1, bidOrder: 3n, timestamp: 1202n }, 18, 0, 1202),
    logFixture("BidRevealed", { tenderId: 1n, vendor: vendors.A, bidAmount: 1n, isCurrentLowest: true, timestamp: 3100n }, 20, 0, 3100),
    logFixture("BidRevealed", { tenderId: 1n, vendor: vendors.B, bidAmount: 2n, isCurrentLowest: false, timestamp: 3101n }, 21, 0, 3101),
    logFixture("BidRevealed", { tenderId: 3n, vendor: vendors.B, bidAmount: 3n, isCurrentLowest: true, timestamp: 3400n }, 22, 0, 3400),
    logFixture("RefundWithdrawn", { tenderId: 1n, vendor: vendors.A, refundedAmount: bond2, timestamp: 3500n }, 23, 0, 3500),
    logFixture("RefundWithdrawn", { tenderId: 1n, vendor: vendors.B, refundedAmount: bond2, timestamp: 3501n }, 24, 0, 3501),
    logFixture("NonRevealerSlashed", { tenderId: 1n, vendor: vendors.C, recipient: ZERO, slashedAmount: bond2, timestamp: 3502n }, 25, 0, 3502),
    logFixture("TenderFinalized", { tenderId: 1n, winningVendor: vendors.A, winningBid: 1n, revealedCount: 2n, totalBids: 3n, timestamp: 3600n }, 26, 0, 3600),
  ];

  return { tenders, logs, vendors };
}

describe("Blockchain Analytics Dashboard — data layer", function () {
  // ======================================================================
  // 1. Pure aggregation
  // ======================================================================
  describe("1. Aggregation from contract state + event logs", function () {
    it("splits outstanding escrow by settlement eligibility without counting paid bonds twice", function () {
      const tenders = [
        tenderFixture({ totalBids: 4, revealedCount: 2, totalBondEscrowed: 2n * ONE_ETH }),
        tenderFixture({ id: 2, cancelled: true, phase: 4, totalBids: 1, totalBondEscrowed: ONE_ETH, revealDeadline: 4000 }),
        tenderFixture({ id: 3, totalBids: 1, revealedCount: 1, totalBondEscrowed: ONE_ETH, revealDeadline: 3001 }),
      ];
      const logs = [
        logFixture("RefundWithdrawn", { tenderId: 1n, refundedAmount: ONE_ETH }, 1),
        logFixture("NonRevealerSlashed", { tenderId: 1n, slashedAmount: ONE_ETH }, 2),
      ];
      const expired = T.aggregate({ tenders, logs, chainTimestamp: 3001 }).bond;
      expect(expired.locked).to.equal(4n * ONE_ETH);
      expect(expired.refundEligible).to.equal(2n * ONE_ETH);
      expect(expired.slashingEligible).to.equal(ONE_ETH);
      expect(expired.refunded).to.equal(ONE_ETH);
      expect(expired.slashed).to.equal(ONE_ETH);

      const boundary = T.aggregate({ tenders, logs: [], chainTimestamp: 3000 }).bond;
      expect(boundary.refundEligible).to.equal(ONE_ETH);
      expect(boundary.slashingEligible).to.equal(0n);

      const partial = T.aggregate({ tenders, logs, chainTimestamp: 3001, partialHistory: true }).bond;
      expect(partial.locked).to.equal(4n * ONE_ETH);
      expect(partial.refundEligible).to.equal(null);
      expect(partial.slashingEligible).to.equal(null);
    });
    it("computes lifecycle KPIs from tender state", function () {
      const { tenders, logs } = buildFixture();
      const agg = T.aggregate({ tenders, logs, chainTimestamp: 4000 });

      expect(agg.totalTenders).to.equal(3);
      expect(agg.activeTenders).to.equal(2); // Commit + Reveal
      expect(agg.completedTenders).to.equal(1); // Finalized
      expect(agg.cancelledTenders).to.equal(0);
      expect(agg.awaitingTenders).to.equal(0);

      expect(agg.totalCommitments).to.equal(8); // 3 + 2 + 3
      expect(agg.totalReveals).to.equal(3); // 2 + 0 + 1
      expect(agg.uniqueBidders).to.equal(5); // A,B,C,D,E
    });

    it("counts only commitments past their reveal deadline as eligible", function () {
      const { tenders, logs } = buildFixture();
      // chainTimestamp 4000: only tender #1 (revealDeadline 3000) has closed.
      const agg = T.aggregate({ tenders, logs, chainTimestamp: 4000 });

      expect(agg.eligibleCommitments).to.equal(3);
      expect(agg.eligibleReveals).to.equal(2);
      expect(agg.complianceRate).to.be.closeTo(66.67, 0.01);
    });

    it("never penalises an open reveal window (not a failed reveal)", function () {
      const { tenders, logs } = buildFixture();
      // Same data, but "now" is before every reveal deadline.
      const agg = T.aggregate({ tenders, logs, chainTimestamp: 2500 });

      expect(agg.eligibleCommitments).to.equal(0);
      expect(agg.complianceRate).to.equal(null);

      const { metrics } = T.buildMetrics({ tenders, logs, chainTimestamp: 2500, symbol: "ETH" });
      const compliance = metrics.find((m) => m.key === "revealCompliance");
      expect(compliance.display).to.equal("N/A");
      expect(compliance.status).to.equal("na");
      expect(compliance.note).to.match(/reveal deadline/i);
    });

    it("rebuilds bond totals from BidCommitted / Refunded / Slashed events", function () {
      const { tenders, logs } = buildFixture();
      const agg = T.aggregate({ tenders, logs, chainTimestamp: 4000 });

      expect(agg.bond.deposited).to.equal(ethers.parseEther("15")); // 6 + 6 + 3
      expect(agg.bond.refunded).to.equal(ethers.parseEther("4"));
      expect(agg.bond.slashed).to.equal(ethers.parseEther("2"));
      expect(agg.bond.locked).to.equal(ethers.parseEther("9"));
      expect(agg.bondReconciles).to.equal(true); // 15 - 4 - 2 === 9
    });

    it("cross-checks state counters against event counts", function () {
      const { tenders, logs } = buildFixture();
      const agg = T.aggregate({ tenders, logs, chainTimestamp: 4000 });
      expect(agg.commitEventsMatch).to.equal(true); // 8 events vs Σ totalBids 8
      expect(agg.revealEventsMatch).to.equal(true); // 3 events vs Σ revealedCount 3

      // Drop one BidRevealed log → the integrity check must fail, not silently pass.
      const missingReveal = logs.filter((l) => l.blockNumber !== 21);
      const broken = T.aggregate({ tenders, logs: missingReveal, chainTimestamp: 4000 });
      expect(broken.revealEventsMatch).to.equal(false);
    });

    it("reports N/A instead of zero when the event history is incomplete", function () {
      const { tenders, logs } = buildFixture();
      const snapshot = { tenders, logs, chainTimestamp: 4000, partialHistory: true, symbol: "ETH" };
      const { metrics } = T.buildMetrics(snapshot);

      const deposited = metrics.find((m) => m.key === "depositedBond");
      expect(deposited.value).to.equal(null);
      expect(deposited.display).to.equal("N/A");
      expect(deposited.status).to.equal("na");
      expect(deposited.note).to.match(/Riwayat event tidak lengkap/);
      expect(metrics.find((m) => m.key === "uniqueBidders")).to.include({
        value: null,
        display: "N/A",
        status: "na",
      });

      // Locked bonds come from live contract state, so they stay available.
      const locked = metrics.find((m) => m.key === "lockedBond");
      expect(locked.display).to.equal("9 ETH");
    });

    it("formats money with BigInt precision and a symbol", function () {
      expect(T.formatWei(ethers.parseEther("22.5"), "ETH", 2)).to.equal("22,5 ETH");
      expect(T.formatWei(0n, "CMU", 2)).to.equal("0 CMU");
      expect(T.formatWei(ethers.parseEther("1234.5678"), "ETH", 2)).to.equal("1.234,56 ETH");
      expect(T.formatWei(1n, "ETH", 2)).to.equal("< 0.0001 ETH");
      expect(T.formatPct(66.666, 1)).to.equal("66,7%");
      expect(T.formatPct(null, 1)).to.equal("N/A");
    });

    it("keeps every supported metric present and non-empty when data is complete", function () {
      const { tenders, logs } = buildFixture();
      const { metrics } = T.buildMetrics({ tenders, logs, chainTimestamp: 4000, symbol: "ETH" });
      expect(metrics).to.have.length(11);
      for (const metric of metrics) {
        expect(metric.display, `${metric.key} display`).to.be.a("string").and.not.equal("");
      }
      expect(metrics.map((m) => m.key)).to.deep.equal([
        "totalTenders",
        "activeTenders",
        "completedTenders",
        "uniqueBidders",
        "totalCommitments",
        "totalReveals",
        "revealCompliance",
        "depositedBond",
        "lockedBond",
        "refundedBond",
        "slashedBond",
      ]);
    });
  });

  // ======================================================================
  // 2. Time series
  // ======================================================================
  describe("2. Activity time series", function () {
    it("buckets real event timestamps into day buckets", function () {
      const day = 86400;
      const base = 1700000000;
      const logs = [
        logFixture("TenderCreated", { tenderId: 1n, timestamp: BigInt(base) }, 1, 0, base),
        logFixture("BidCommitted", { tenderId: 1n, vendor: ZERO, bondDeposited: 1n, timestamp: BigInt(base + 60) }, 2, 0, base + 60),
        logFixture("BidRevealed", { tenderId: 1n, vendor: ZERO, bidAmount: 1n, timestamp: BigInt(base + day) }, 3, 0, base + day),
      ];
      const series = T.buildTimeSeries(base + day, logs);

      expect(series.buckets.length).to.be.at.least(2);
      expect(series.buckets.reduce((s, b) => s + b.created, 0)).to.equal(1);
      expect(series.buckets.reduce((s, b) => s + b.committed, 0)).to.equal(1);
      expect(series.buckets.reduce((s, b) => s + b.revealed, 0)).to.equal(1);
    });

    it("returns an empty series when there are no events", function () {
      const series = T.buildTimeSeries(1000, []);
      expect(series.buckets).to.deep.equal([]);
      expect(series.rangeLabel).to.equal("");
    });

    it("caps the number of buckets for long histories without dropping events", function () {
      const day = 86400;
      const base = 1700000000;
      const logs = [];
      for (let i = 0; i < 200; i += 1) {
        logs.push(
          logFixture(
            "BidCommitted",
            { tenderId: 1n, vendor: ZERO, bondDeposited: 1n, timestamp: BigInt(base + i * day) },
            i + 1,
            0,
            base + i * day
          )
        );
      }
      const series = T.buildTimeSeries(base + 200 * day, logs);
      expect(series.buckets.length).to.be.at.most(14);
      expect(series.buckets.reduce((s, b) => s + b.committed, 0)).to.equal(200);
    });
  });

  // ======================================================================
  // 3. Real chain integration
  // ======================================================================
  describe("3. Live snapshot against a real Hardhat chain", function () {
    let analytics;
    let veriBid;
    let signers;
    let artifact;
    let contractAddress;
    let chainId;

    const COMMITMENT_TYPEHASH = ethers.id(
      "VeriBidCommitment(uint256 version,uint256 chainId,address contractAddress,uint256 tenderId,address vendor,uint256 amount,bytes32 salt)"
    );

    async function makeCommitment(tenderId, bidAmount, salt, vendorAddress) {
      const network = await ethers.provider.getNetwork();
      return ethers.keccak256(
        ethers.AbiCoder.defaultAbiCoder().encode(
          ["bytes32", "uint256", "uint256", "address", "uint256", "address", "uint256", "bytes32"],
          [COMMITMENT_TYPEHASH, 1n, network.chainId, contractAddress, tenderId, vendorAddress, bidAmount, salt]
        )
      );
    }

    function configureFor(address) {
      analytics.configure({
        provider: ethers.provider,
        rpcUrl: "http://127.0.0.1:8545",
        chainName: "Hardhat Localhost",
        chainId,
        symbol: "ETH",
        contractAddress: address,
        abi: artifact.abi,
      });
    }

    before(async function () {
      signers = await ethers.getSigners();
      chainId = Number((await ethers.provider.getNetwork()).chainId);
      const [buyer, vendorA, vendorB, vendorC, registrar] = signers;

      const Factory = await ethers.getContractFactory("VeriBidProcurement");
      veriBid = await Factory.deploy(registrar.address);
      await veriBid.waitForDeployment();
      contractAddress = await veriBid.getAddress();

      const names = ["PT Alpha", "PT Beta", "PT Gamma"];
      for (const [index, vendor] of [vendorA, vendorB, vendorC].entries()) {
        await (await veriBid.connect(registrar).registerVendor(vendor.address, names[index])).wait();
      }

      const bond = ethers.parseEther("2");

      // Tender #1 — full lifecycle, closed reveal window
      await (
        await veriBid
          .connect(buyer)
          .createTender("Tender Integrasi A", "", ethers.parseEther("100"), bond, 1800, 900, "bafy-test-cid")
      ).wait();

      const bids = [
        { signer: vendorA, amount: ethers.parseEther("84.5"), salt: ethers.id("salt-a") },
        { signer: vendorB, amount: ethers.parseEther("91"), salt: ethers.id("salt-b") },
        { signer: vendorC, amount: ethers.parseEther("75"), salt: ethers.id("salt-c") },
      ];
      for (const bid of bids) {
        const hash = await makeCommitment(1n, bid.amount, bid.salt, bid.signer.address);
        await (await veriBid.connect(bid.signer).commitBid(1n, hash, "bafy-proposal", { value: bond })).wait();
      }

      await time.increase(1810);
      await (await veriBid.connect(vendorA).revealBid(1n, bids[0].amount, bids[0].salt)).wait();
      await (await veriBid.connect(vendorB).revealBid(1n, bids[1].amount, bids[1].salt)).wait();
      await time.increase(910);
      await (await veriBid.connect(buyer).finalizeTender(1n)).wait();
      await (await veriBid.connect(vendorA).withdrawRefund(1n)).wait();
      await (await veriBid.connect(vendorB).withdrawRefund(1n)).wait();
      await (await veriBid.connect(buyer).slashNonRevealer(1n, vendorC.address)).wait();

      // Tender #2 — active commit phase (reveal window still open → never "eligible")
      await (
        await veriBid
          .connect(buyer)
          .createTender("Tender Integrasi B", "", ethers.parseEther("50"), ethers.parseEther("1"), 86400, 43200, "bafy-test-cid-2")
      ).wait();
      const hashB1 = await makeCommitment(2n, ethers.parseEther("48"), ethers.id("salt-d"), vendorA.address);
      await (await veriBid.connect(vendorA).commitBid(2n, hashB1, "bafy-proposal-b", { value: ethers.parseEther("1") })).wait();

      artifact = await artifacts.readArtifact("VeriBidProcurement");

      analytics = loadAnalyticsModule();
      configureFor(contractAddress);
    });

    it("reads the live snapshot through the shipped analytics module", async function () {
      const snapshot = await analytics.refresh();
      expect(snapshot, "refresh() must return a snapshot").to.not.equal(null);
      expect(snapshot.chainId).to.equal(chainId);
      expect(snapshot.tenderCount).to.equal(2);
      expect(snapshot.tenders).to.have.length(2);
      expect(snapshot.partialHistory).to.equal(false);
    });

    it("binary-searches the real contract deployment block", async function () {
      const snapshot = analytics.getSnapshot();
      expect(snapshot.deploymentBlock).to.be.a("number");
      expect(snapshot.deploymentBlock).to.be.at.most(snapshot.latestBlock);

      const codeAt = await ethers.provider.getCode(contractAddress, snapshot.deploymentBlock);
      expect(codeAt).to.not.equal("0x");
      if (snapshot.deploymentBlock > 0) {
        const codeBefore = await ethers.provider.getCode(contractAddress, snapshot.deploymentBlock - 1);
        expect(codeBefore).to.equal("0x");
      }
    });

    it("matches KPI values against real contract state", async function () {
      const snapshot = analytics.getSnapshot();
      const { agg } = T.buildMetrics(snapshot);

      const t1 = await veriBid.getTender(1n);
      const t2 = await veriBid.getTender(2n);

      expect(agg.totalTenders).to.equal(Number(await veriBid.tenderCount()));
      expect(agg.totalCommitments).to.equal(Number(t1.totalCommits + t2.totalCommits));
      expect(agg.totalReveals).to.equal(Number(t1.revealedCount + t2.revealedCount));
      expect(agg.bond.locked).to.equal(t1.escrowedBonds + t2.escrowedBonds);
      expect(agg.uniqueBidders).to.equal(3); // vendorA, vendorB, vendorC

      // Tender #1 (reveal closed): 3 commitments, 2 reveals → 66.7 %
      expect(agg.eligibleCommitments).to.equal(3);
      expect(agg.eligibleReveals).to.equal(2);
      expect(agg.complianceRate).to.be.closeTo(66.67, 0.01);

      // Deposits: T1 = 3 × 2 ETH, T2 = 1 × 1 ETH.
      expect(agg.bond.deposited).to.equal(ethers.parseEther("7"));
      expect(agg.bond.refunded).to.equal(ethers.parseEther("4"));
      expect(agg.bond.slashed).to.equal(ethers.parseEther("2"));
      expect(agg.bond.locked).to.equal(ethers.parseEther("1"));
      expect(agg.bondReconciles).to.equal(true);
    });

    it("never exposes the plaintext price of an unrevealed commitment", async function () {
      const snapshot = analytics.getSnapshot();
      const unrevealed = await veriBid.getBid(1n, signers[3].address); // vendorC
      expect(unrevealed.revealed).to.equal(false);
      expect(unrevealed.revealedAmount).to.equal(0n);

      // 75 ETH (vendorC's sealed bid) must not appear anywhere in the analytics payload.
      const amounts = snapshot.logs.map((l) =>
        String(l.args.bidAmount !== undefined ? l.args.bidAmount : l.args.bondDeposited || "")
      );
      expect(amounts).to.not.include(ethers.parseEther("75").toString());
      expect(amounts).to.include(ethers.parseEther("84.5").toString()); // revealed bid IS public
    });

    it("deduplicates logs by transactionHash + logIndex", async function () {
      const raw = await ethers.provider.getLogs({ address: contractAddress, fromBlock: 0, toBlock: "latest" });
      const doubled = raw.concat(raw); // simulate duplicate deliveries from an RPC

      const parsedOnce = T.parseLogs(veriBid, raw);
      const parsedTwice = T.parseLogs(veriBid, doubled);

      expect(parsedOnce.length).to.be.greaterThan(0);
      expect(parsedTwice.length).to.equal(parsedOnce.length);
      expect(parsedOnce.length).to.be.at.most(raw.length);
      const keys = new Set(parsedOnce.map((l) => `${l.txHash}:${l.index}`));
      expect(keys.size).to.equal(parsedOnce.length);
    });

    it("resolves timestamps for events that omit them (TenderCreated)", async function () {
      const snapshot = analytics.getSnapshot();
      const created = snapshot.logs.filter((l) => l.name === "TenderCreated");
      expect(created).to.have.length(2);
      for (const log of created) {
        expect(log.timestamp).to.be.a("number").and.greaterThan(0);
      }
    });

    it("orders recent activity newest-first", async function () {
      const snapshot = analytics.getSnapshot();
      const { agg } = T.buildMetrics(snapshot);
      const activity = agg.activity;
      expect(activity.length).to.be.greaterThan(0);
      for (let i = 1; i < activity.length; i += 1) {
        const prev = activity[i - 1];
        const curr = activity[i];
        expect(prev.blockNumber * 100000 + prev.index).to.be.at.least(
          curr.blockNumber * 100000 + curr.index
        );
      }
      expect(activity[0].txHash).to.match(/^0x[0-9a-f]{64}$/i);
      expect(activity[0].blockNumber).to.be.greaterThan(0);
    });

    it("reports the phase distribution for the fixture", async function () {
      const snapshot = analytics.getSnapshot();
      const { agg } = T.buildMetrics(snapshot);
      expect(Number((await veriBid.getTender(1n)).currentPhase)).to.equal(3); // Finalized
      expect(Number((await veriBid.getTender(2n)).currentPhase)).to.equal(0); // Commit
      expect(agg.completedTenders).to.equal(1);
      expect(agg.activeTenders).to.equal(1);
      expect(agg.cancelledTenders).to.equal(0);
      expect(agg.completedTenders + agg.activeTenders + agg.awaitingTenders).to.equal(agg.totalTenders);
    });

    it("surfaces an error state instead of fabricated data when the RPC is unreachable", async function () {
      const broken = loadAnalyticsModule();
      broken.configure({
        provider: new ethers.JsonRpcProvider("http://127.0.0.1:1", undefined, { staticNetwork: true }),
        rpcUrl: "http://127.0.0.1:1",
        chainName: "Unreachable",
        chainId: 31337,
        symbol: "ETH",
        contractAddress,
        abi: artifact.abi,
      });
      const snapshot = await broken.refresh();
      expect(snapshot).to.equal(null); // no data returned
      expect(broken.getSnapshot()).to.equal(null); // and nothing invented
    });

    it("drops the cached snapshot when the contract address changes", async function () {
      expect(analytics.getSnapshot()).to.not.equal(null);

      configureFor(signers[9].address); // different address, same chain/RPC
      expect(analytics.getSnapshot()).to.equal(null);

      configureFor(contractAddress); // restore for any later suite
      const restored = await analytics.refresh();
      expect(restored).to.not.equal(null);
    });
  });
});
