/**
 * VeriBid — Blockchain Analytics Dashboard
 * ==========================================================================
 * Read-only analytics layer for the VeriBid procurement contract.
 *
 * Design goals
 *  - No fabricated data: every number either comes from contract state
 *    (`tenderCount`, `getTenders`) or from real `eth_getLogs` output.
 *  - Strict separation: FETCHING (RPC) -> NORMALISING -> AGGREGATION (pure)
 *    -> RENDERING (DOM/SVG). The aggregation layer has no DOM or network
 *    dependency, which is what makes it unit-testable in Node.
 *  - Monetary values stay as `BigInt` (wei) until the very last formatting
 *    step, so no floating point drift.
 *  - Logs are deduplicated by `transactionHash:logIndex` and bounded into
 *    block ranges that respect RPC `eth_getLogs` limits.
 *
 * Public API (window.VeriBidAnalytics)
 *  configure(ctx)  -> update provider/network/contract context
 *  activate()      -> called when the Analytics tab becomes visible
 *  deactivate()    -> called when leaving the tab
 *  refresh()       -> force a fresh on-chain snapshot
 *  getSnapshot()   -> last snapshot (debugging / tests)
 */
(function () {
  "use strict";

  // =========================================================================
  // CONSTANTS
  // =========================================================================

  /** Contract events used by the dashboard, in lifecycle order. */
  const EVENT_DEFS = [
    { name: "TenderCreated", chip: "bg-indigo-100 text-indigo-800", hex: "#4f46e5" },
    { name: "BidCommitted", chip: "bg-blue-100 text-blue-800", hex: "#2563eb" },
    { name: "BidRevealed", chip: "bg-amber-100 text-amber-800", hex: "#d97706" },
    { name: "TenderFinalized", chip: "bg-emerald-100 text-emerald-800", hex: "#059669" },
    { name: "RefundWithdrawn", chip: "bg-teal-100 text-teal-800", hex: "#0d9488" },
    { name: "NonRevealerSlashed", chip: "bg-rose-100 text-rose-800", hex: "#e11d48" },
    { name: "TenderMetadataUpdated", chip: "bg-cyan-100 text-cyan-800", hex: "#0e7490" },
    { name: "TenderCancelled", chip: "bg-red-100 text-red-800", hex: "#dc2626" },
    { name: "VendorRegistered", chip: "bg-slate-200 text-slate-800", hex: "#64748b" },
  ];

  /** Mirrors the on-chain `TenderPhase` enum. */
  const PHASE_DEFS = [
    { index: 0, label: "Commit (Sealed)", short: "Commit", hex: "#4f46e5" },
    { index: 1, label: "Reveal", short: "Reveal", hex: "#f59e0b" },
    { index: 2, label: "Awaiting Finalization", short: "Awaiting", hex: "#7c3aed" },
    { index: 3, label: "Finalized", short: "Finalized", hex: "#059669" },
    { index: 4, label: "Cancelled", short: "Cancelled", hex: "#e11d48" },
  ];

  const LOG_CHUNK_SIZE = 2000; // blocks per eth_getLogs call
  const MAX_SCAN_BLOCKS = 60000; // hard ceiling so a public RPC is never hammered
  const TENDER_PAGE_SIZE = 25; // getTenders(offset, limit) page size
  const MAX_ACTIVITY_ROWS = 50;
  const MAX_TENDER_BARS = 8;
  const MAX_TIME_BUCKETS = 14;
  const STALE_AFTER_MS = 60000;

  // =========================================================================
  // ENVIRONMENT HELPERS
  // =========================================================================

  /** Resolve the ethers v6 namespace for both the browser and Node tests. */
  function E() {
    if (typeof window !== "undefined" && window.ethers) return window.ethers;
    if (typeof globalThis !== "undefined" && globalThis.ethers) return globalThis.ethers;
    return null;
  }

  function hasDom() {
    return typeof document !== "undefined" && !!document.getElementById;
  }

  // =========================================================================
  // STATE
  // =========================================================================

  const state = {
    ctx: null,
    ctxKey: "",
    loading: false,
    loadedAt: 0,
    requestSeq: 0,
    snapshot: null,
    metrics: null,
    error: null,
    historyCache: { deploymentBlock: undefined, blockTimestamps: new Map() },
    active: false,
    bound: false,
  };

  const el = {};
  const DOM_IDS = [
    "an-btn-refresh",
    "an-refresh-icon",
    "an-refresh-label",
    "an-last-updated",
    "an-status-dot",
    "an-status-label",
    "an-rpc-host",
    "an-chain-name",
    "an-chain-id",
    "an-block-height",
    "an-contract-address",
    "an-btn-copy-contract",
    "an-contract-source",
    "an-history-range",
    "an-event-count",
    "an-progress",
    "an-error-banner",
    "an-error-message",
    "an-btn-retry",
    "an-history-banner",
    "an-history-message",
    "an-symbol-badge",
    "an-kpi-grid",
    "an-kpi-notes",
    "an-donut",
    "an-activity-chart",
    "an-activity-legend",
    "an-activity-range",
    "an-commitreveal-chart",
    "an-commitreveal-legend",
    "an-bond-chart",
    "an-filter-event",
    "an-activity-count",
    "an-activity-body",
  ];

  function cacheDom() {
    if (!hasDom()) return;
    for (const id of DOM_IDS) el[id] = document.getElementById(id);
  }

  // =========================================================================
  // FORMATTING
  // =========================================================================

  function esc(value) {
    if (value === null || value === undefined) return "";
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function shortAddr(address) {
    if (!address || address === "0x0000000000000000000000000000000000000000") {
      return "0x0000…0000";
    }
    const str = String(address);
    if (str.length <= 14) return str;
    return `${str.slice(0, 6)}…${str.slice(-4)}`;
  }

  function formatInt(value) {
    const n = Number(value || 0);
    return n.toLocaleString("id-ID");
  }

  function trimDecimals(decStr, maxFrac) {
    const [intPart, fracRaw = ""] = decStr.split(".");
    let frac = fracRaw.slice(0, maxFrac).replace(/0+$/, "");
    const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return frac ? `${grouped},${frac}` : grouped;
  }

  /** Format a wei BigInt for display. Precision is preserved until this call. */
  function formatWei(wei, symbol, maxFrac = 2) {
    const ethers = E();
    if (wei === null || wei === undefined || !ethers) return "—";
    const raw = ethers.formatEther(wei);
    if (raw === "0" || raw === "0.0") return `0 ${symbol}`;
    const abs = Number(raw);
    if (abs > 0 && abs < 0.0001) return `< 0.0001 ${symbol}`;
    return `${trimDecimals(raw, maxFrac)} ${symbol}`;
  }

  function formatPct(value, digits = 1) {
    if (value === null || value === undefined || !Number.isFinite(value)) return "N/A";
    return `${value.toFixed(digits).replace(".", ",")}%`;
  }

  function formatDateTime(seconds) {
    if (!seconds) return "—";
    const d = new Date(Number(seconds) * 1000);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function formatDayLabel(seconds) {
    const d = new Date(Number(seconds) * 1000);
    return d.toLocaleDateString("id-ID", { day: "2-digit", month: "short" });
  }

  function formatClockTime(ms) {
    return new Date(ms).toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  }

  function niceCeil(value) {
    if (!Number.isFinite(value) || value <= 0) return 1;
    if (value <= 5) return Math.ceil(value);
    const pow = Math.pow(10, Math.floor(Math.log10(value)));
    const norm = value / pow;
    const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
    return step * pow;
  }

  // =========================================================================
  // DATA RETRIEVAL (read-only RPC)
  // =========================================================================

  function isReady() {
    const ctx = state.ctx;
    return Boolean(ctx && ctx.provider && E() && E().isAddress(ctx.contractAddress || "") && Array.isArray(ctx.abi));
  }

  async function readTenders(contract, count, blockTag) {
    const out = [];
    for (let offset = 0; offset < count; offset += TENDER_PAGE_SIZE) {
      const limit = Math.min(TENDER_PAGE_SIZE, count - offset);
      const page = await contract.getTenders(offset, limit, { blockTag });
      for (const tender of page) out.push(tender);
      if (!page || page.length === 0) break; // defensive: never loop forever
    }
    return out;
  }

  function normalizeTender(t) {
    return {
      id: Number(t.id),
      buyer: t.buyer,
      title: String(t.title || ""),
      maxBudget: BigInt(t.hps),
      bidBond: BigInt(t.bidBond),
      createdAt: Number(t.createdAt),
      commitDeadline: Number(t.commitDeadline),
      revealDeadline: Number(t.revealDeadline),
      totalBids: Number(t.totalCommits),
      revealedCount: Number(t.revealedCount),
      totalBondEscrowed: BigInt(t.escrowedBonds),
      winningVendor: t.winningVendor,
      lowestValidBid: BigInt(t.winningBid),
      finalized: Boolean(t.finalized),
      cancelled: Boolean(t.cancelled),
      phase: Number(t.currentPhase),
    };
  }

  /**
   * Find the block in which the contract code first appeared.
   * `eth_getLogs` from genesis is wasteful (and often rejected by public RPCs),
   * so we binary-search the deployment block once per contract/network.
   */
  async function findDeploymentBlock(provider, address, latestBlock, cache) {
    if (cache.deploymentBlock !== undefined) return cache.deploymentBlock;

    const latestCode = await provider.getCode(address, latestBlock);
    if (!latestCode || latestCode === "0x") {
      return null;
    }

    const genesisCode = await provider.getCode(address, 0);
    if (genesisCode && genesisCode !== "0x") {
      cache.deploymentBlock = 0;
      return 0;
    }

    let low = 0;
    let high = latestBlock;
    let first = latestBlock;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      const code = await provider.getCode(address, mid);
      if (code && code !== "0x") {
        first = mid;
        high = mid;
      } else {
        low = mid + 1;
      }
    }
    cache.deploymentBlock = first;
    return first;
  }

  /** Recursively halve a block range when the RPC rejects it (range/rate limits). */
  async function queryRange(ctx, topics, fromBlock, toBlock, collected, failedRanges) {
    try {
      const logs = await ctx.provider.getLogs({
        address: ctx.contractAddress,
        topics,
        fromBlock,
        toBlock,
      });
      collected.push(...logs);
    } catch (err) {
      if (toBlock - fromBlock > 50) {
        const mid = Math.floor((fromBlock + toBlock) / 2);
        await queryRange(ctx, topics, fromBlock, mid, collected, failedRanges);
        await queryRange(ctx, topics, mid + 1, toBlock, collected, failedRanges);
      } else {
        failedRanges.push([fromBlock, toBlock]);
      }
    }
  }

  async function collectLogs(ctx, contract, fromBlock, toBlock) {
    const topics = [EVENT_DEFS.flatMap(({ name }) => {
      const event = contract.interface.getEvent(name);
      return event ? [event.topicHash] : [];
    })];
    const collected = [];
    const failedRanges = [];

    let start = fromBlock;
    let truncated = false;
    if (toBlock - start + 1 > MAX_SCAN_BLOCKS) {
      start = toBlock - MAX_SCAN_BLOCKS + 1;
      truncated = true;
    }

    for (let cursor = start; cursor <= toBlock; cursor += LOG_CHUNK_SIZE) {
      const end = Math.min(cursor + LOG_CHUNK_SIZE - 1, toBlock);
      await queryRange(ctx, topics, cursor, end, collected, failedRanges);
    }

    return { raw: collected, failedRanges, truncated, fromBlock: start };
  }

  /** Parse + deduplicate raw logs. Duplicate deliveries are keyed by txHash:logIndex. */
  function parseLogs(contract, rawLogs) {
    const known = new Set(EVENT_DEFS.map((d) => d.name));
    const seen = new Set();
    const out = [];

    for (const log of rawLogs) {
      const key = `${log.transactionHash}:${log.index}`;
      if (seen.has(key)) continue;
      seen.add(key);

      let parsed = null;
      try {
        parsed = contract.interface.parseLog({ topics: log.topics, data: log.data });
      } catch {
        continue; // not a VeriBid event we can decode
      }
      if (!parsed || !known.has(parsed.name)) continue;

      out.push({
        name: parsed.name,
        args: parsed.args,
        blockNumber: Number(log.blockNumber),
        index: Number(log.index),
        txHash: log.transactionHash,
        timestamp: parsed.args && parsed.args.timestamp !== undefined ? Number(parsed.args.timestamp) : null,
      });
    }

    out.sort((a, b) => (a.blockNumber - b.blockNumber) || (a.index - b.index));
    return out;
  }

  async function blockTimestamp(provider, blockNumber, cache) {
    if (cache.has(blockNumber)) return cache.get(blockNumber);
    let ts = null;
    try {
      const block = await provider.getBlock(blockNumber);
      ts = block ? Number(block.timestamp) : null;
    } catch {
      ts = null;
    }
    if (ts !== null) cache.set(blockNumber, ts);
    return ts;
  }

  /** Fill in timestamps for events that do not carry one in their payload (TenderCreated). */
  async function attachTimestamps(provider, logs, cache) {
    const missing = new Map();
    for (const log of logs) {
      if (log.timestamp !== null && log.timestamp !== undefined) continue;
      if (!missing.has(log.blockNumber)) missing.set(log.blockNumber, []);
      missing.get(log.blockNumber).push(log);
    }
    for (const [blockNumber, group] of missing) {
      const ts = await blockTimestamp(provider, blockNumber, cache);
      for (const log of group) log.timestamp = ts;
    }
    return logs;
  }

  async function fetchSnapshot() {
    const ctx = state.ctx;
    const cache = state.historyCache;
    const ethers = E();
    if (!ctx || !ctx.provider) throw new Error("Provider RPC belum dikonfigurasi.");
    if (!ethers) throw new Error("Library ethers.js tidak termuat.");

    const contract = new ethers.Contract(ctx.contractAddress, ctx.abi, ctx.provider);

    const network = await ctx.provider.getNetwork();
    const chainId = Number(network.chainId);
    if (ctx.chainId != null && chainId !== ctx.chainId) {
      throw new Error(`RPC berada pada chain ${chainId}. Chain yang diharapkan: ${ctx.chainId}.`);
    }
    const latestBlock = await ctx.provider.getBlockNumber();
    const latestBlockData = await ctx.provider.getBlock(latestBlock);
    const chainTimestamp = latestBlockData
      ? Number(latestBlockData.timestamp)
      : Math.floor(Date.now() / 1000);

    const tenderCount = Number(await contract.tenderCount({ blockTag: latestBlock }));
    const rawTenders = tenderCount > 0 ? await readTenders(contract, tenderCount, latestBlock) : [];
    const tenders = rawTenders.map(normalizeTender);

    const deploymentBlock = Number.isInteger(ctx.deployBlock) && ctx.deployBlock > 0 && ctx.deployBlock <= latestBlock
      ? ctx.deployBlock
      : await findDeploymentBlock(ctx.provider, ctx.contractAddress, latestBlock, cache);

    let logs = [];
    let failedRanges = [];
    let truncated = false;
    let scanFrom = null;

    if (deploymentBlock !== null) {
      const collected = await collectLogs(ctx, contract, deploymentBlock, latestBlock);
      logs = await attachTimestamps(ctx.provider, parseLogs(contract, collected.raw), cache.blockTimestamps);
      failedRanges = collected.failedRanges;
      truncated = collected.truncated;
      scanFrom = collected.fromBlock;
    }

    return {
      chainId,
      chainName: ctx.chainName || `Chain ${chainId}`,
      latestBlock,
      chainTimestamp,
      blockTimestamp: chainTimestamp,
      deploymentBlock,
      scanFrom,
      tenderCount,
      tenders,
      logs,
      failedRanges,
      partialHistory: deploymentBlock === null || failedRanges.length > 0 || truncated,
      fetchedAt: Date.now(),
      symbol: ctx.symbol || "ETH",
      contractAddress: ctx.contractAddress,
      rpcUrl: ctx.rpcUrl || "",
      explorerUrl: ctx.explorerUrl || "",
    };
  }

  // =========================================================================
  // AGGREGATION (pure — no DOM, no network, unit-tested in test/analytics.test.js)
  // =========================================================================

  /**
   * @param {object} input
   * @param {Array} input.tenders normalised tenders
   * @param {Array} input.logs parsed logs (deduplicated, timestamped)
   * @param {number} input.chainTimestamp latest block timestamp (authoritative "now")
   * @param {boolean} input.partialHistory true when some block ranges could not be read
   */
  function aggregate(input) {
    const tenders = input.tenders || [];
    const logs = input.logs || [];
    const now = Number(input.chainTimestamp || 0);
    const partialHistory = Boolean(input.partialHistory);

    // ---- tender state -----------------------------------------------------
    const phaseCounts = PHASE_DEFS.map((def) => ({ ...def, count: 0 }));
    let totalCommitments = 0;
    let totalReveals = 0;
    let lockedBond = 0n;
    let eligibleCommitments = 0;
    let eligibleReveals = 0;

    for (const tender of tenders) {
      const phase = Math.max(0, Math.min(phaseCounts.length - 1, Number(tender.phase)));
      phaseCounts[phase].count += 1;

      totalCommitments += tender.totalBids;
      totalReveals += tender.revealedCount;
      lockedBond += BigInt(tender.totalBondEscrowed);

      // Reveal compliance denominator: only commitments whose reveal window has CLOSED
      // and whose tender was not cancelled. Open reveal windows are never counted as failures.
      const revealClosed = now > tender.revealDeadline;
      if (revealClosed && phase !== 4) {
        eligibleCommitments += tender.totalBids;
        eligibleReveals += tender.revealedCount;
      }
    }

    // ---- event-derived ----------------------------------------------------
    const eventCounts = {};
    for (const def of EVENT_DEFS) eventCounts[def.name] = 0;

    const bidders = new Set();
    let depositedBond = 0n;
    let refundedBond = 0n;
    let slashedBond = 0n;
    const refundsByTender = new Map();
    const slashesByTender = new Map();

    for (const log of logs) {
      if (eventCounts[log.name] !== undefined) eventCounts[log.name] += 1;

      switch (log.name) {
        case "BidCommitted":
          bidders.add(String(log.args.vendor).toLowerCase());
          depositedBond += BigInt(log.args.bondDeposited);
          break;
        case "RefundWithdrawn": {
          const amount = BigInt(log.args.refundedAmount);
          const id = Number(log.args.tenderId);
          refundsByTender.set(id, (refundsByTender.get(id) || 0n) + amount);
          refundedBond += amount;
          break;
        }
        case "NonRevealerSlashed": {
          const amount = BigInt(log.args.slashedAmount);
          const id = Number(log.args.tenderId);
          slashesByTender.set(id, (slashesByTender.get(id) || 0n) + amount);
          slashedBond += amount;
          break;
        }
        default:
          break;
      }
    }

    const complianceRate =
      eligibleCommitments > 0 ? (eligibleReveals / eligibleCommitments) * 100 : null;

    const bondTotalResolved = refundedBond + slashedBond;
    const bondReconciles = !partialHistory && depositedBond - bondTotalResolved === lockedBond;
    let refundEligible = 0n;
    let slashingEligible = 0n;
    let eligibilityKnown = !partialHistory;
    for (const tender of tenders) {
      if (tender.cancelled) {
        refundEligible += tender.totalBondEscrowed;
      } else if (now > tender.revealDeadline && tender.totalBondEscrowed > 0n) {
        // Each commitment deposits the tender's fixed bond. Deduct executed payouts.
        const refund = BigInt(tender.revealedCount) * tender.bidBond - (refundsByTender.get(tender.id) || 0n);
        const slash = BigInt(tender.totalBids - tender.revealedCount) * tender.bidBond - (slashesByTender.get(tender.id) || 0n);
        if (refund < 0n || slash < 0n || refund + slash !== tender.totalBondEscrowed) {
          eligibilityKnown = false;
        }
        refundEligible += refund;
        slashingEligible += slash;
      }
    }

    // ---- integrity cross-checks between state and logs --------------------
    const commitEventsMatch = partialHistory ? null : eventCounts.BidCommitted === totalCommitments;
    const revealEventsMatch = partialHistory ? null : eventCounts.BidRevealed === totalReveals;

    // ---- time series ------------------------------------------------------
    const timeSeries = buildTimeSeries(input.chainTimestamp, logs);

    // ---- per-tender chart rows -------------------------------------------
    const tenderRows = tenders
      .filter((t) => t.totalBids > 0)
      .sort((a, b) => b.totalBids - a.totalBids || a.id - b.id)
      .slice(0, MAX_TENDER_BARS)
      .sort((a, b) => a.id - b.id)
      .map((t) => ({
        id: t.id,
        title: t.title,
        totalBids: t.totalBids,
        revealedCount: t.revealedCount,
        phase: t.phase,
        revealClosed: now > t.revealDeadline,
      }));

    // ---- recent activity (newest first) ----------------------------------
    const activity = logs
      .slice()
      .sort((a, b) => (b.blockNumber - a.blockNumber) || (b.index - a.index))
      .slice(0, MAX_ACTIVITY_ROWS);

    return {
      totalTenders: tenders.length,
      activeTenders: phaseCounts[0].count + phaseCounts[1].count,
      completedTenders: phaseCounts[3].count,
      awaitingTenders: phaseCounts[2].count,
      cancelledTenders: phaseCounts[4].count,
      uniqueBidders: bidders.size,
      totalCommitments,
      totalReveals,
      eligibleCommitments,
      eligibleReveals,
      complianceRate,
      bond: {
        deposited: depositedBond,
        locked: lockedBond,
        refundEligible: eligibilityKnown ? refundEligible : null,
        slashingEligible: eligibilityKnown ? slashingEligible : null,
        refunded: refundedBond,
        slashed: slashedBond,
      },
      bondReconciles,
      phaseCounts,
      eventCounts,
      eventTotal: logs.length,
      commitEventsMatch,
      revealEventsMatch,
      timeSeries,
      tenderRows,
      activity,
      partialHistory,
    };
  }

  /**
   * Bucket on-chain activity into at most MAX_TIME_BUCKETS periods (by day).
   * Buckets are derived from real event timestamps only.
   */
  function buildTimeSeries(chainTimestamp, logs) {
    const rows = [];
    for (const log of logs) {
      if (log.name === "TenderCreated") rows.push({ ts: log.timestamp, series: "created" });
      else if (log.name === "BidCommitted") rows.push({ ts: log.timestamp, series: "committed" });
      else if (log.name === "BidRevealed") rows.push({ ts: log.timestamp, series: "revealed" });
    }
    const usable = rows.filter((r) => Number.isFinite(r.ts) && r.ts > 0);
    if (usable.length === 0) return { buckets: [], bucketDays: 1, rangeLabel: "" };

    const minTs = Math.min(...usable.map((r) => r.ts));
    const maxTs = Math.max(...usable.map((r) => r.ts));
    const dayMs = 86400;
    const startDay = Math.floor(minTs / dayMs) * dayMs;
    const endDay = Math.floor(maxTs / dayMs) * dayMs;
    const daySpan = Math.max(1, Math.round((endDay - startDay) / dayMs) + 1);
    const bucketDays = Math.max(1, Math.ceil(daySpan / MAX_TIME_BUCKETS));
    const bucketCount = Math.max(1, Math.ceil(daySpan / bucketDays));
    const bucketMs = bucketDays * dayMs;

    const buckets = [];
    for (let i = 0; i < bucketCount; i += 1) {
      const start = startDay + i * bucketMs;
      buckets.push({
        start,
        end: start + bucketMs - 1,
        label: formatDayLabel(start),
        created: 0,
        committed: 0,
        revealed: 0,
      });
    }

    for (const row of usable) {
      const idx = Math.min(bucketCount - 1, Math.floor((row.ts - startDay) / bucketMs));
      if (idx < 0) continue;
      buckets[idx][row.series] += 1;
    }

    const rangeLabel =
      bucketDays === 1
        ? `${formatDayLabel(startDay)} – ${formatDayLabel(endDay)}`
        : `${formatDayLabel(startDay)} – ${formatDayLabel(endDay)} (bucket ${bucketDays} hari)`;

    return { buckets, bucketDays, rangeLabel };
  }

  /**
   * Build the KPI view-model. Returns `null` values (rendered as N/A with a reason)
   * whenever a metric cannot be computed honestly from the available data.
   */
  function buildMetrics(snapshot) {
    const agg = aggregate(snapshot);
    const symbol = snapshot.symbol || "ETH";
    const metrics = [];
    const notes = [];

    const historyNote =
      "Riwayat event tidak lengkap (sebagian rentang blok gagal dibaca dari RPC), sehingga angka historis tidak dapat dipertanggungjawabkan.";

    function push(metric) {
      if (metric.value === null && metric.note) notes.push({ label: metric.label, reason: metric.note });
      metrics.push(metric);
    }

    push({
      key: "totalTenders",
      label: "Total Tenders",
      value: agg.totalTenders,
      display: formatInt(agg.totalTenders),
      sub: `${formatInt(agg.cancelledTenders)} dibatalkan · ${formatInt(agg.awaitingTenders)} menunggu finalisasi`,
      status: "ok",
    });

    push({
      key: "activeTenders",
      label: "Active Tenders",
      value: agg.activeTenders,
      display: formatInt(agg.activeTenders),
      sub: "Fase Commit atau Reveal yang masih berjalan",
      status: "ok",
    });

    push({
      key: "completedTenders",
      label: "Completed Tenders",
      value: agg.completedTenders,
      display: formatInt(agg.completedTenders),
      sub: "Sudah difinalisasi on-chain (TenderFinalized)",
      status: "ok",
    });

    push({
      key: "uniqueBidders",
      label: "Unique Bidder Wallets",
      value: agg.partialHistory ? null : agg.uniqueBidders,
      display: agg.partialHistory ? "N/A" : formatInt(agg.uniqueBidders),
      sub: "Wallet unik dari event BidCommitted",
      status: agg.partialHistory ? "na" : "ok",
      note: agg.partialHistory ? historyNote : null,
    });

    push({
      key: "totalCommitments",
      label: "Total Bid Commitments",
      value: agg.totalCommitments,
      display: formatInt(agg.totalCommitments),
      sub: `Σ totalCommits seluruh tender · ${formatInt(agg.eventCounts.BidCommitted)} event tercatat`,
      status: "ok",
    });

    push({
      key: "totalReveals",
      label: "Total Valid Reveals",
      value: agg.totalReveals,
      display: formatInt(agg.totalReveals),
      sub: `Σ revealedCount · ${formatInt(agg.eventCounts.BidRevealed)} event BidRevealed`,
      status: "ok",
    });

    push({
      key: "revealCompliance",
      label: "Reveal Compliance Rate",
      value: agg.complianceRate,
      display: agg.complianceRate === null ? "N/A" : formatPct(agg.complianceRate),
      sub:
        agg.eligibleCommitments > 0
          ? `${formatInt(agg.eligibleReveals)} reveal dari ${formatInt(agg.eligibleCommitments)} commitment yang deadline-nya sudah lewat`
          : "Belum ada commitment yang melewati reveal deadline",
      status:
        agg.complianceRate === null ? "na" : agg.complianceRate >= 80 ? "ok" : "warn",
      note:
        agg.complianceRate === null
          ? "Belum ada tender yang melewati reveal deadline, sehingga belum ada commitment yang eligible untuk dihitung. Periode reveal yang masih berjalan tidak dihitung sebagai kegagalan."
          : null,
    });

    push({
      key: "depositedBond",
      label: "Total Deposited Bid Bonds",
      value: agg.partialHistory ? null : agg.bond.deposited,
      display: agg.partialHistory ? "N/A" : formatWei(agg.bond.deposited, symbol, 2),
      sub: `Σ bondDeposited dari ${formatInt(agg.eventCounts.BidCommitted)} event BidCommitted`,
      status: agg.partialHistory ? "na" : "ok",
      note: agg.partialHistory ? historyNote : null,
    });

    push({
      key: "lockedBond",
      label: "Outstanding Locked Bid Bonds",
      value: agg.bond.locked,
      display: formatWei(agg.bond.locked, symbol, 2),
      sub: "Σ escrowedBonds (state kontrak saat ini)",
      status: "ok",
    });

    push({
      key: "refundedBond",
      label: "Refunded Bid Bonds",
      value: agg.partialHistory ? null : agg.bond.refunded,
      display: agg.partialHistory ? "N/A" : formatWei(agg.bond.refunded, symbol, 2),
      sub: `${formatInt(agg.eventCounts.RefundWithdrawn)} event RefundWithdrawn (pull-over-push)`,
      status: agg.partialHistory ? "na" : "ok",
      note: agg.partialHistory ? historyNote : null,
    });

    push({
      key: "slashedBond",
      label: "Slashed Bid Bonds",
      value: agg.partialHistory ? null : agg.bond.slashed,
      display: agg.partialHistory ? "N/A" : formatWei(agg.bond.slashed, symbol, 2),
      sub: `${formatInt(agg.eventCounts.NonRevealerSlashed)} event NonRevealerSlashed (vendor tidak reveal)`,
      status: agg.partialHistory ? "na" : "ok",
      note: agg.partialHistory ? historyNote : null,
    });

    return { agg, metrics, notes };
  }

  // =========================================================================
  // RENDERING
  // =========================================================================

  function ensureDom() {
    if (!state.bound) {
      cacheDom();
      bindDom();
      state.bound = true;
    }
  }

  function bindDom() {
    if (!hasDom()) return;
    if (el["an-btn-refresh"]) el["an-btn-refresh"].addEventListener("click", () => refresh());
    if (el["an-btn-retry"]) el["an-btn-retry"].addEventListener("click", () => refresh());
    if (el["an-btn-copy-contract"]) {
      el["an-btn-copy-contract"].addEventListener("click", async () => {
        const address = state.ctx ? state.ctx.contractAddress : "";
        if (!address || !navigator.clipboard) return;
        try {
          await navigator.clipboard.writeText(address);
          if (window.VeriBidToast) window.VeriBidToast("Alamat Kontrak Disalin", address, "info");
        } catch {
          /* clipboard permission denied — silent */
        }
      });
    }
    if (el["an-filter-event"]) {
      el["an-filter-event"].addEventListener("change", () => renderActivityTable());
    }
  }

  function setLoadingUI(isLoading) {
    if (!hasDom()) return;
    if (el["an-progress"]) el["an-progress"].classList.toggle("hidden", !isLoading);
    if (el["an-btn-refresh"]) el["an-btn-refresh"].disabled = isLoading;
    if (el["an-refresh-icon"]) el["an-refresh-icon"].classList.toggle("an-spinning", isLoading);
    if (el["an-refresh-label"]) el["an-refresh-label"].textContent = isLoading ? "Memuat…" : "Refresh";
  }

  function showError(message) {
    if (!hasDom()) return;
    if (el["an-error-banner"]) el["an-error-banner"].classList.remove("hidden");
    if (el["an-error-message"]) el["an-error-message"].textContent = message || "Kesalahan RPC tidak diketahui.";
  }

  function hideError() {
    if (!hasDom()) return;
    if (el["an-error-banner"]) el["an-error-banner"].classList.add("hidden");
  }

  function describeError(err) {
    if (!err) return "Kesalahan tidak diketahui.";
    const code = err.code ? `[${err.code}] ` : "";
    const msg = err.shortMessage || err.message || String(err);
    return `${code}${msg}`.slice(0, 300);
  }

  function renderStatusBar(snapshot) {
    if (!hasDom()) return;
    const online = Boolean(snapshot);
    const ctx = state.ctx || {};

    if (el["an-status-dot"]) {
      el["an-status-dot"].className = `w-2 h-2 rounded-full ${
        online ? "bg-emerald-500" : "bg-rose-500"
      }`;
    }
    if (el["an-status-label"]) {
      el["an-status-label"].textContent = online ? "Connected (read-only)" : "RPC tidak merespons";
      el["an-status-label"].className = `text-xs font-semibold ${
        online ? "text-slate-800" : "text-rose-700"
      }`;
    }
    if (el["an-rpc-host"]) {
      el["an-rpc-host"].textContent = URL.canParse(ctx.rpcUrl) ? new URL(ctx.rpcUrl).host : "MetaMask RPC";
    }
    if (el["an-chain-name"]) {
      el["an-chain-name"].textContent = snapshot ? snapshot.chainName : ctx.chainName || "—";
    }
    if (el["an-chain-id"]) el["an-chain-id"].textContent = snapshot ? String(snapshot.chainId) : "—";
    if (el["an-block-height"]) {
      el["an-block-height"].textContent = snapshot ? `#${formatInt(snapshot.latestBlock)}` : "—";
    }
    if (el["an-contract-address"]) {
      el["an-contract-address"].textContent = ctx.contractAddress || "—";
      el["an-contract-address"].title = ctx.contractAddress || "";
    }
    if (el["an-contract-source"]) {
      el["an-contract-source"].textContent = snapshot?.deploymentBlock != null
        ? `Deployment block #${formatInt(snapshot.deploymentBlock)}`
        : ctx.addressSource || "—";
    }
    if (el["an-history-range"]) {
      el["an-history-range"].textContent = snapshot
        ? `#${formatInt(snapshot.scanFrom || 0)} → #${formatInt(snapshot.latestBlock)}`
        : "—";
    }
    if (el["an-event-count"]) {
      el["an-event-count"].textContent = snapshot
        ? `${formatInt(snapshot.logs.length)} event ter-index dari ${EVENT_DEFS.length} tipe`
        : "—";
    }
    if (el["an-symbol-badge"]) {
      el["an-symbol-badge"].textContent = `Unit: ${ctx.symbol || "ETH"}`;
    }
  }

  function renderKpis(metrics) {
    if (!hasDom() || !el["an-kpi-grid"]) return;

    const accent = {
      ok: "border-l-indigo-500",
      warn: "border-l-amber-500",
      na: "border-l-slate-300",
    };

    el["an-kpi-grid"].innerHTML = metrics
      .map((m) => {
        const valueClass =
          m.status === "na"
            ? "text-slate-500"
            : m.status === "warn"
            ? "text-amber-600"
            : "text-slate-900";
        return `
        <div class="an-kpi-card bg-white rounded-xl border border-slate-200 border-l-4 ${
          accent[m.status] || accent.ok
        } p-4 shadow-sm">
          <p class="text-[10px] font-bold uppercase tracking-wider text-slate-500">${esc(m.label)}</p>
          <p class="mt-1.5 text-2xl font-extrabold ${valueClass} tabular-nums">${esc(m.display)}</p>
          <p class="text-[11px] text-slate-500 mt-1 leading-snug">${esc(m.sub || "")}</p>
        </div>`;
      })
      .join("");

    el["an-kpi-notes"].innerHTML = metrics
      .filter((m) => m.status === "na")
      .map(
        (m) => `
        <div class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 leading-relaxed">
          <strong>N/A &mdash; ${esc(m.label)}:</strong> ${esc(m.note || "Metrik tidak didukung oleh kontrak.")}
        </div>`
      )
      .join("");
  }

  function emptyBlock(title, hint) {
    return `
      <div class="flex flex-col items-center justify-center gap-1 py-10 text-center">
        <svg class="w-8 h-8 text-slate-300" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" d="M3 13.5h4l2.5 5 4-11 2.5 6h5" />
        </svg>
        <p class="text-xs font-semibold text-slate-500">${esc(title)}</p>
        <p class="text-[11px] text-slate-500 max-w-xs">${esc(hint)}</p>
      </div>`;
  }

  function loadingBlock() {
    return `
      <div class="w-full space-y-3 py-6" aria-busy="true">
        <div class="an-skeleton h-4 w-1/3"></div>
        <div class="an-skeleton h-28 w-full"></div>
        <div class="an-skeleton h-3 w-2/3"></div>
      </div>`;
  }

  // ---- chart: tender status distribution (donut) ---------------------------
  function renderDonut(agg) {
    if (!hasDom() || !el["an-donut"]) return;
    const total = agg.totalTenders;

    if (total === 0) {
      el["an-donut"].innerHTML = emptyBlock(
        "Belum ada tender on-chain",
        "Buat tender pertama dari Procurement Workspace untuk melihat distribusi status."
      );
      return;
    }

    const size = 208;
    const stroke = 28;
    const radius = (size - stroke) / 2;
    const cx = size / 2;
    const cy = size / 2;
    const circumference = 2 * Math.PI * radius;

    let offset = 0;
    const segments = [];
    for (const phase of agg.phaseCounts) {
      if (phase.count === 0) continue;
      const rawLen = (phase.count / total) * circumference;
      const gap = rawLen > 6 ? 2 : 0;
      const len = Math.max(rawLen - gap, 0.5);
      segments.push(
        `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="${phase.hex}" stroke-width="${stroke}"
          stroke-dasharray="${len.toFixed(2)} ${(circumference - len).toFixed(2)}"
          stroke-dashoffset="${(-offset).toFixed(2)}"
          transform="rotate(-90 ${cx} ${cy})">
          <title>${esc(phase.label)}: ${phase.count} tender</title>
        </circle>`
      );
      offset += rawLen;
    }

    const legend = agg.phaseCounts
      .map((phase) => {
        const pct = total > 0 ? (phase.count / total) * 100 : 0;
        return `
        <li class="flex items-center gap-2 ${phase.count === 0 ? "opacity-45" : ""}">
          <span class="w-2.5 h-2.5 rounded-sm shrink-0" style="background:${phase.hex}"></span>
          <span class="text-[11px] text-slate-600 flex-1 leading-tight">${esc(phase.label)}</span>
          <span class="text-[11px] font-bold text-slate-800 tabular-nums">${formatInt(phase.count)}</span>
          <span class="text-[10px] text-slate-500 tabular-nums w-10 text-right">${formatPct(pct, 0)}</span>
        </li>`;
      })
      .join("");

    el["an-donut"].innerHTML = `
      <div class="flex flex-col sm:flex-row items-center gap-5 w-full">
        <div class="relative shrink-0">
          <svg class="an-chart" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img"
               aria-label="Distribusi status ${total} tender">
            <circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="#f1f5f9" stroke-width="${stroke}"></circle>
            ${segments.join("")}
          </svg>
          <div class="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <span class="text-3xl font-extrabold text-slate-900 tabular-nums">${formatInt(total)}</span>
            <span class="text-[10px] uppercase tracking-wider font-semibold text-slate-500">Total Tender</span>
          </div>
        </div>
        <ul class="flex-1 w-full space-y-1.5">${legend}</ul>
      </div>`;
  }

  // ---- chart: activity over time (grouped bars) ---------------------------
  function renderActivityChart(agg) {
    if (!hasDom() || !el["an-activity-chart"]) return;
    const { buckets, rangeLabel } = agg.timeSeries;

    if (el["an-activity-range"]) {
      el["an-activity-range"].textContent = rangeLabel || "—";
    }

    if (!buckets.length) {
      el["an-activity-chart"].innerHTML = emptyBlock(
        "Belum ada aktivitas on-chain",
        "Event TenderCreated, BidCommitted, dan BidRevealed akan muncul di sini."
      );
      if (el["an-activity-legend"]) el["an-activity-legend"].innerHTML = "";
      return;
    }

    const width = 720;
    const height = 250;
    const pad = { top: 14, right: 10, bottom: 38, left: 34 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const maxValue = Math.max(
      1,
      ...buckets.map((b) => Math.max(b.created, b.committed, b.revealed))
    );
    const yMax = niceCeil(maxValue);

    const groupW = plotW / buckets.length;
    const seriesDefs = [
      { key: "created", hex: "#4f46e5", label: "TenderCreated" },
      { key: "committed", hex: "#2563eb", label: "BidCommitted" },
      { key: "revealed", hex: "#d97706", label: "BidRevealed" },
    ];
    const barW = Math.max(3, Math.min(13, (groupW - 7) / 3));
    const bars = [];

    buckets.forEach((bucket, i) => {
      const groupCenter = pad.left + groupW * i + groupW / 2;
      const startX = groupCenter - (barW * 3 + 4) / 2;
      seriesDefs.forEach((def, s) => {
        const value = bucket[def.key];
        const barH = yMax === 0 ? 0 : (value / yMax) * plotH;
        const x = startX + s * (barW + 2);
        const y = pad.top + plotH - barH;
        if (value > 0) {
          bars.push(
            `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(
              barH,
              1.5
            ).toFixed(1)}" fill="${def.hex}" rx="1.5">
              <title>${esc(bucket.label)} · ${def.label}: ${value}</title>
            </rect>`
          );
        }
      });
      if (buckets.length <= 16) {
        bars.push(
          `<text x="${groupCenter.toFixed(1)}" y="${height - 20}" text-anchor="middle" font-size="9" fill="#64748b">${esc(
            bucket.label
          )}</text>`
        );
      }
    });

    const gridLines = [];
    const ticks = 4;
    for (let t = 0; t <= ticks; t += 1) {
      const value = (yMax / ticks) * t;
      const y = pad.top + plotH - (value / yMax) * plotH;
      gridLines.push(
        `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(1)}"
          stroke="#e2e8f0" stroke-width="1" ${t === 0 ? "" : 'stroke-dasharray="3 3"'}></line>
        <text x="${pad.left - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="9" fill="#64748b">${Math.round(
          value
        )}</text>`
      );
    }

    el["an-activity-chart"].innerHTML = `
      <svg class="an-chart w-full h-auto min-w-[600px]" viewBox="0 0 ${width} ${height}" role="img"
           aria-label="Aktivitas tender per periode">
        ${gridLines.join("")}
        ${bars.join("")}
        <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${width - pad.right}" y2="${
      pad.top + plotH
    }" stroke="#cbd5e1" stroke-width="1"></line>
      </svg>`;

    if (el["an-activity-legend"]) {
      el["an-activity-legend"].innerHTML = seriesDefs
        .map(
          (def) => `<span class="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
            <span class="w-2.5 h-2.5 rounded-sm" style="background:${def.hex}"></span>${esc(def.label)}
          </span>`
        )
        .join("");
    }
  }

  // ---- chart: commitment vs reveal per tender (horizontal bars) ----------
  function renderCommitRevealChart(agg) {
    if (!hasDom() || !el["an-commitreveal-chart"]) return;
    const rows = agg.tenderRows;

    if (!rows.length) {
      el["an-commitreveal-chart"].innerHTML = emptyBlock(
        "Belum ada commitment",
        "Setelah vendor mengirim sealed bid, perbandingan commitment dan reveal akan muncul di sini."
      );
      if (el["an-commitreveal-legend"]) el["an-commitreveal-legend"].innerHTML = "";
      return;
    }

    const width = 700;
    const labelW = 52;
    const valueW = 58;
    const plotW = width - labelW - valueW;
    const rowH = 42;
    const barH = 12;
    const height = rows.length * rowH + 24;
    const maxValue = Math.max(1, ...rows.map((r) => r.totalBids));

    const content = [];
    rows.forEach((row, i) => {
      const y = 8 + i * rowH;
      const commitW = (row.totalBids / maxValue) * plotW;
      const revealW = (row.revealedCount / maxValue) * plotW;
      content.push(
        `<text x="${labelW - 8}" y="${y + barH + 3}" text-anchor="end" font-size="10" fill="#475569" font-weight="600">#${row.id}</text>`,
        `<rect x="${labelW}" y="${y}" width="${Math.max(commitW, 1).toFixed(1)}" height="${barH}" rx="2" fill="#c7d2fe">
          <title>Tender #${row.id} · committed: ${row.totalBids}</title>
        </rect>`,
        `<text x="${labelW + commitW + 6}" y="${y + barH - 2}" font-size="9" fill="#6366f1" font-weight="700">${row.totalBids}</text>`,
        `<rect x="${labelW}" y="${y + barH + 4}" width="${Math.max(revealW, 1).toFixed(1)}" height="${barH - 3}" rx="2" fill="#059669">
          <title>Tender #${row.id} · revealed: ${row.revealedCount}</title>
        </rect>`,
        `<text x="${labelW + revealW + 6}" y="${y + barH + barH + 1}" font-size="9" fill="#047857" font-weight="700">${row.revealedCount}</text>`
      );
    });

    el["an-commitreveal-chart"].innerHTML = `
      <svg class="an-chart w-full h-auto min-w-[600px]" viewBox="0 0 ${width} ${height}" role="img"
           aria-label="Commitment versus reveal per tender">
        ${content.join("")}
      </svg>`;

    if (el["an-commitreveal-legend"]) {
      el["an-commitreveal-legend"].innerHTML = `
        <span class="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
          <span class="w-2.5 h-2.5 rounded-sm" style="background:#c7d2fe"></span>BidCommitted
        </span>
        <span class="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
          <span class="w-2.5 h-2.5 rounded-sm" style="background:#059669"></span>BidRevealed
        </span>
        <span class="text-[10px] text-slate-500">maks. ${rows.length} tender dengan bid terbanyak</span>`;
    }
  }

  // ---- chart: bid bond statistics ---------------------------------------
  function renderBondChart(agg, symbol) {
    if (!hasDom() || !el["an-bond-chart"]) return;

    const { locked, refundEligible, slashingEligible, refunded, slashed } = agg.bond;
    const total = locked + refunded + slashed;

    const pct = (value) => total === 0n ? 0 : Number((value * 10000n) / total) / 100;
    const eligibilityKnown = refundEligible !== null && slashingEligible !== null;
    const escrow = { label: "Escrow total", value: locked, hex: "#f59e0b" };
    const segments = [
      { label: "Refund-eligible (escrow)", value: refundEligible, hex: "#0d9488" },
      { label: "Slashing-eligible (escrow)", value: slashingEligible, hex: "#c2410c" },
      { label: "Other escrow", value: eligibilityKnown ? locked - refundEligible - slashingEligible : null, hex: escrow.hex },
      { label: "Refunded", value: agg.partialHistory ? null : refunded, hex: "#059669" },
      { label: "Slashed", value: agg.partialHistory ? null : slashed, hex: "#e11d48" },
    ];
    const chartSegments = eligibilityKnown ? segments : [escrow, ...segments.slice(3)];

    const width = 560;
    const barH = 22;
    const bars = [];
    let x = 0;
    for (const seg of chartSegments) {
      if (agg.partialHistory || seg.value === 0n) continue;
      const w = pct(seg.value);
      const pixelW = (w / 100) * width;
      bars.push(
        `<rect x="${x.toFixed(2)}" y="0" width="${Math.max(pixelW - 1.5, 1).toFixed(2)}" height="${barH}" rx="3" fill="${
          seg.hex
        }"><title>${esc(seg.label)}: ${esc(formatWei(seg.value, symbol, 2))}</title></rect>`
      );
      x += pixelW;
    }

    const rows = [escrow, ...segments]
      .map(
        (seg) => `
        <div class="flex items-center gap-2 py-1.5 border-b border-slate-100 last:border-0">
          <span class="w-2.5 h-2.5 rounded-sm shrink-0" style="background:${seg.hex}"></span>
          <span class="text-[11px] text-slate-600 flex-1">${esc(seg.label)}</span>
          <span class="text-[11px] font-bold text-slate-800 font-mono tabular-nums">${esc(
            seg.value === null ? "N/A" : formatWei(seg.value, symbol, 2)
          )}</span>
          <span class="text-[10px] text-slate-500 tabular-nums w-12 text-right">${agg.partialHistory || seg.value === null ? "—" : formatPct(pct(seg.value), 1)}</span>
        </div>`
      )
      .join("");

    const reconcileBadge = agg.partialHistory
      ? `<p class="mt-3 text-[10px] text-amber-700">Riwayat event tidak lengkap. Total escrow berasal dari state kontrak.</p>`
      : agg.bondReconciles
      ? `<p class="mt-3 text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-2.5 py-1.5">
           ✓ Terrékonsiliasi: deposito &minus; refund &minus; slash = escrow kontrak
         </p>`
      : `<p class="mt-3 text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
           ⚠ Deposito historis, refund, dan escrow tidak seimbang — periksa rentang blok yang gagal dibaca.
         </p>`;

    el["an-bond-chart"].innerHTML = `
      <div class="w-full">
        <div class="flex items-baseline justify-between mb-1.5">
          <span class="text-[10px] uppercase tracking-wider font-semibold text-slate-500">Total dana jaminan terlibat</span>
          <span class="text-base font-extrabold text-slate-900 font-mono tabular-nums">${esc(
            agg.partialHistory ? "N/A" : formatWei(total, symbol, 2)
          )}</span>
        </div>
        <svg class="an-chart w-full h-auto" viewBox="0 0 ${width} ${barH}" role="img"
             aria-label="Komposisi Bid Bond">
          <rect x="0" y="0" width="${width}" height="${barH}" rx="3" fill="#f1f5f9"></rect>
          ${bars.join("")}
        </svg>
        <div class="mt-4">${rows}</div>
        ${reconcileBadge}
      </div>`;
  }

  // ---- recent activity table --------------------------------------------
  function logTenderId(log) {
    const args = log.args || {};
    if (args.tenderId === undefined || args.tenderId === null) return null;
    const n = Number(args.tenderId);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  function logActor(log) {
    const args = log.args || {};
    switch (log.name) {
      case "TenderCreated":
      case "TenderMetadataUpdated":
      case "TenderCancelled":
        return args.buyer;
      case "TenderFinalized":
        return args.winningVendor;
      case "VendorRegistered":
      case "BidCommitted":
      case "BidRevealed":
      case "RefundWithdrawn":
      case "NonRevealerSlashed":
        return args.vendor;
      default:
        return null;
    }
  }

  function renderActivityTable() {
    if (!hasDom() || !el["an-activity-body"]) return;
    const agg = state.metrics && state.metrics.agg;
    if (!agg) return;

    const filter = el["an-filter-event"] ? el["an-filter-event"].value : "ALL";
    const rows = (agg.activity || []).filter((log) => filter === "ALL" || log.name === filter);

    if (el["an-activity-count"]) el["an-activity-count"].textContent = formatInt(rows.length);

    if (!rows.length) {
      const noEventsAtAll = (agg.activity || []).length === 0;
      el["an-activity-body"].innerHTML = `
        <tr>
          <td colspan="7" class="px-4 py-10 text-center">
            <p class="text-xs font-semibold text-slate-500">${
              noEventsAtAll ? "Belum ada event on-chain" : "Tidak ada event untuk filter ini"
            }</p>
            <p class="text-[11px] text-slate-500 mt-0.5">${
              noEventsAtAll
                ? "Event akan muncul setelah ada aktivitas tender pada kontrak ini."
                : "Ubah filter event atau lakukan aktivitas tender baru."
            }</p>
          </td>
        </tr>`;
      return;
    }

    const explorerBase = (state.ctx && state.ctx.explorerUrl) || "";

    el["an-activity-body"].innerHTML = rows
      .map((log) => {
        const def = EVENT_DEFS.find((d) => d.name === log.name) || {
          chip: "bg-slate-100 text-slate-700",
        };
        const tenderId = logTenderId(log);
        const actor = logActor(log);
        const actorIsZero = !actor || /^0x0+$/.test(String(actor));
        const txUrl = explorerBase ? `${explorerBase.replace(/\/$/, "")}/tx/${log.txHash}` : "";

        return `
        <tr class="hover:bg-slate-50">
          <td class="px-4 py-2.5">
            <span class="px-2 py-0.5 rounded font-bold text-[10px] whitespace-nowrap ${def.chip}">${esc(log.name)}</span>
          </td>
          <td class="px-4 py-2.5 font-mono font-bold text-slate-800">${
            tenderId ? `#${tenderId}` : '<span class="text-slate-300">—</span>'
          }</td>
          <td class="px-4 py-2.5 font-mono text-slate-600" title="${esc(actor || "")}">${
          actorIsZero ? '<span class="text-slate-300">—</span>' : esc(shortAddr(actor))
        }</td>
          <td class="px-4 py-2.5">
            <button type="button" data-copy-tx="${esc(log.txHash)}" title="${esc(log.txHash)}"
              class="font-mono text-indigo-600 hover:underline">${esc(shortAddr(log.txHash))} &#128203;</button>
          </td>
          <td class="px-4 py-2.5 text-right font-mono text-slate-600 tabular-nums">#${formatInt(log.blockNumber)}</td>
          <td class="px-4 py-2.5 text-slate-600 whitespace-nowrap">${esc(formatDateTime(log.timestamp))}</td>
          <td class="px-4 py-2.5 text-center">${
          txUrl
            ? `<a href="${esc(txUrl)}" target="_blank" rel="noopener noreferrer" class="text-indigo-600 hover:underline text-[11px] font-semibold">Lihat ↗</a>`
            : '<span class="text-slate-300 text-[11px]">—</span>'
        }</td>
        </tr>`;
      })
      .join("");

    el["an-activity-body"].querySelectorAll("[data-copy-tx]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const hash = btn.getAttribute("data-copy-tx");
        if (!navigator.clipboard) return;
        try {
          await navigator.clipboard.writeText(hash);
          if (window.VeriBidToast) window.VeriBidToast("Tx Hash Disalin", hash, "info");
        } catch {
          /* ignore clipboard errors */
        }
      });
    });
  }

  function renderHistoryBanner(snapshot) {
    if (!hasDom() || !el["an-history-banner"]) return;
    if (!snapshot || !snapshot.partialHistory) {
      el["an-history-banner"].classList.add("hidden");
      return;
    }
    const ranges = (snapshot.failedRanges || [])
      .slice(0, 3)
      .map(([from, to]) => `#${from}–#${to}`)
      .join(", ");
    const message = ranges
      ? `Rentang blok yang gagal dibaca: ${ranges}${(snapshot.failedRanges || []).length > 3 ? ", …" : ""}. Metrik historis (deposito, refund, slash) ditampilkan N/A.`
      : "Rentang blok dipotong karena batas maksimum pemindaian; angka historis mungkin tidak lengkap.";
    if (el["an-history-message"]) el["an-history-message"].textContent = ` ${message}`;
    el["an-history-banner"].classList.remove("hidden");
  }

  function renderAll() {
    ensureDom();
    if (!hasDom()) return;

    if (el["an-last-updated"]) {
      el["an-last-updated"].textContent = state.error
        ? "Gagal memuat"
        : state.loadedAt
        ? `${formatClockTime(state.loadedAt)}`
        : "Belum pernah";
    }

    if (state.error) {
      renderStatusBar(null);
      showError(describeError(state.error));
    } else {
      hideError();
    }

    if (!state.snapshot) {
      const message = state.error
        ? "Data tidak dapat dimuat. Perbaiki koneksi RPC lalu klik Coba Lagi."
        : "Menghubungkan ke jaringan…";
      if (!state.loading) {
        // Clear every panel so nothing from a previous snapshot survives a failed refresh.
        if (el["an-kpi-grid"]) el["an-kpi-grid"].innerHTML = emptyBlock("Belum ada data on-chain", message);
        for (const key of ["an-donut", "an-activity-chart", "an-commitreveal-chart", "an-bond-chart"]) {
          if (el[key]) el[key].innerHTML = emptyBlock("Belum ada data", message);
        }
        for (const key of ["an-activity-legend", "an-commitreveal-legend"]) {
          if (el[key]) el[key].innerHTML = "";
        }
        if (el["an-activity-range"]) el["an-activity-range"].textContent = "—";
        if (el["an-activity-count"]) el["an-activity-count"].textContent = "0";
        if (el["an-activity-body"]) {
          el["an-activity-body"].innerHTML = `
            <tr>
              <td colspan="7" class="px-4 py-10 text-center text-xs text-slate-500">${esc(message)}</td>
            </tr>`;
        }
        if (el["an-history-banner"]) el["an-history-banner"].classList.add("hidden");
      }
      return;
    }

    renderStatusBar(state.snapshot);
    const { agg, metrics } = buildMetrics(state.snapshot);
    state.metrics = { agg, metrics };

    renderKpis(metrics);
    renderDonut(agg);
    renderActivityChart(agg);
    renderCommitRevealChart(agg);
    renderBondChart(agg, state.snapshot.symbol);
    renderActivityTable();
    renderHistoryBanner(state.snapshot);
  }

  function renderSkeletons() {
    ensureDom();
    if (!hasDom()) return;
    const skeleton = `
      <div class="w-full space-y-2">
        <div class="an-skeleton h-3 w-1/2"></div>
        <div class="an-skeleton h-3 w-2/3"></div>
      </div>`;
    if (el["an-kpi-grid"] && !state.snapshot) {
      el["an-kpi-grid"].innerHTML = Array.from({ length: 8 })
        .map(
          () => `
        <div class="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div class="an-skeleton h-2.5 w-2/3 mb-3"></div>
          <div class="an-skeleton h-6 w-1/2 mb-2"></div>
          <div class="an-skeleton h-2 w-3/4"></div>
        </div>`
        )
        .join("");
    }
    for (const key of ["an-donut", "an-activity-chart", "an-commitreveal-chart", "an-bond-chart"]) {
      if (el[key] && !state.snapshot) el[key].innerHTML = loadingBlock();
    }
    if (el["an-activity-body"] && !state.snapshot) {
      el["an-activity-body"].innerHTML = `<tr><td colspan="7" class="px-4 py-6">${skeleton}</td></tr>`;
    }
  }

  // =========================================================================
  // PUBLIC API
  // =========================================================================

  function ctxKeyOf(ctx) {
    if (!ctx) return "";
    return [
      ctx.contractAddress ? String(ctx.contractAddress).toLowerCase() : "-",
      ctx.chainId === undefined || ctx.chainId === null ? "-" : ctx.chainId,
      ctx.rpcUrl || "-",
      ctx.deployBlock ?? "-",
    ].join("|");
  }

  function configure(next) {
    const merged = Object.assign({}, state.ctx || {}, next || {});
    const key = ctxKeyOf(merged);
    if (key !== state.ctxKey) {
      // Contract/network changed: drop everything so stale data can never leak across networks.
      state.ctxKey = key;
      state.requestSeq += 1;
      state.loading = false;
      setLoadingUI(false);
      state.snapshot = null;
      state.metrics = null;
      state.loadedAt = 0;
      state.error = null;
      state.historyCache = { deploymentBlock: undefined, blockTimestamps: new Map() };
      state.ctx = merged;
    } else {
      state.ctx = merged;
    }
  }

  async function refresh() {
    ensureDom();
    if (!isReady()) {
      state.snapshot = null;
      state.error = new Error(
        "Kontrak belum terhubung. Pastikan alamat kontrak & ABI tersedia (jalankan scripts/deploy.js)."
      );
      renderAll();
      return null;
    }
    if (state.loading) return null;

    const seq = ++state.requestSeq;
    const key = state.ctxKey;
    state.loading = true;
    setLoadingUI(true);
    renderSkeletons();

    try {
      const snapshot = await fetchSnapshot();
      if (seq !== state.requestSeq || key !== state.ctxKey) return null; // superseded
      state.snapshot = snapshot;
      state.error = null;
      state.loadedAt = snapshot.fetchedAt;
    } catch (err) {
      if (seq !== state.requestSeq) return null;
      state.error = err;
      // Drop the previous snapshot: a failed refresh must never leave stale numbers on screen.
      state.snapshot = null;
      state.metrics = null;
    } finally {
      if (seq === state.requestSeq) {
        state.loading = false;
        setLoadingUI(false);
        // Render after the loading flag is cleared so the error state can replace skeletons.
        renderAll();
      }
    }
    return state.error ? null : state.snapshot;
  }

  function activate() {
    state.active = true;
    ensureDom();
    const stale = !state.snapshot || Date.now() - state.loadedAt > STALE_AFTER_MS;
    if (stale && isReady()) return refresh();
    renderAll();
    return null;
  }

  function deactivate() {
    state.active = false;
  }

  function getSnapshot() {
    return state.snapshot;
  }

  const api = {
    configure,
    refresh,
    activate,
    deactivate,
    getSnapshot,
    // Exposed for automated tests only — not used by the UI.
    __test: {
      aggregate,
      buildMetrics,
      buildTimeSeries,
      parseLogs,
      formatWei,
      formatPct,
      niceCeil,
      EVENT_DEFS,
      PHASE_DEFS,
    },
  };

  if (typeof window !== "undefined") window.VeriBidAnalytics = api;
  else if (typeof globalThis !== "undefined") globalThis.VeriBidAnalytics = api;

  if (hasDom()) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => {
        ensureDom();
      });
    } else {
      ensureDom();
    }
  }
})();
