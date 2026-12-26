/**
 * VeriBid Procurement — Decentralized B2B Sealed-Bid Protocol Frontend
 * Target Network: CointMU Devnet (Chain ID: 1912)
 * Stack: Vanilla JS (ES6+) + Tailwind CSS + Ethers.js v6 + MetaMask + IPFS/SHA-256
 */

(function () {
  "use strict";

  // =========================================================================
  // CONSTANTS & CONFIGURATION KEYS
  // =========================================================================
  const DEFAULT_CHAIN_ID = 1912;
  const DEFAULT_NETWORK_NAME = "CointMU Devnet";
  const NATIVE_SYMBOL = "CMU";

  const PINATA_PIN_URL = "https://api.pinata.cloud/pinning/pinFileToIPFS";
  const IPFS_GATEWAY_BASE = "https://gateway.pinata.cloud/ipfs/";

  const PHASE_LABELS = [
    "Commit (Sealed)",
    "Reveal",
    "Siap Finalisasi",
    "Selesai",
    "Dibatalkan",
  ];

  const PHASE_CLASSES = [
    "phase-commit",
    "phase-reveal",
    "phase-awaiting",
    "phase-finalized",
    "phase-cancelled",
  ];

  const BOND_LABELS = ["Tidak Ada", "Escrowed", "Refunded", "Slashed"];

  const STORAGE_KEYS = {
    CONTRACT_ADDRESS: "veribid_v2_contract_address",
    ARTIFACT_TX_HASH: "veribid_v2_artifact_tx_hash",
    CUSTOM_RPC_URL: "veribid_v2_cointmu_rpc_url",
    PINATA_JWT: "veribid_v2_pinata_jwt",
    OFFLINE_CID: "veribid_v2_offline_cid",
    BID_SECRET_PREFIX: "veribid_v2_bid_secret",
  };

  const ROLE_HASHES = {
    DEFAULT_ADMIN_ROLE: ethers.ZeroHash,
    VENDOR_REGISTRAR_ROLE: ethers.id("VENDOR_REGISTRAR_ROLE"),
    BUYER_ROLE: ethers.id("BUYER_ROLE"),
    VENDOR_ROLE: ethers.id("VENDOR_ROLE"),
  };

  const COMMITMENT_TYPEHASH = ethers.id(
    "VeriBidCommitment(uint256 version,uint256 chainId,address contractAddress,uint256 tenderId,address vendor,uint256 amount,bytes32 salt)"
  );
  const COMMITMENT_VERSION = 1n;

  // =========================================================================
  // APPLICATION STATE
  // =========================================================================
  const state = {
    abi: null,
    targetChainId: DEFAULT_CHAIN_ID,
    targetNetworkName: DEFAULT_NETWORK_NAME,
    localDeployment: false,
    editTenderId: null,
    artifactAddress: "",
    artifactDeployBlock: 0,
    contractAddress: "",
    customRpcUrl: "",
    pinataJwt: "",
    offlineCidMode: true,

    browserProvider: null,
    readProvider: null,
    signer: null,
    account: null,
    chainId: null,
    contractVerified: false,
    contractStatusReason: "INIT",
    contractRead: null,
    contractWrite: null,

    roles: {
      isAdmin: false,
      isRegistrar: false,
      isBuyer: false,
      isVendor: false,
    },
    vendorProfile: null,

    activeTab: "public",
    phaseFilter: "ALL",
    searchQuery: "",

    tenders: [],
    selectedTenderId: null,
    vendors: [],
    myParticipations: [],
    auditLogs: [],
    auditCursor: null,
    auditRefresh: null,

    chainTimeOffset: 0,
    countdownIntervalId: null,
    syncGeneration: 0,
    activeDocCid: "",
  };

  const el = {};

  function cacheDom() {
    const ids = [
      "toast-container",
      "network-badge",
      "network-dot",
      "network-label",
      "btn-switch-network",
      "role-badge",
      "btn-open-settings",
      "btn-connect-wallet",
      "wallet-dot",
      "btn-connect-label",
      "kpi-wallet-address",
      "kpi-wallet-balance",
      "kpi-role-title",
      "kpi-role-subtitle",
      "kpi-total-tenders",
      "kpi-active-tenders",
      "kpi-escrow-balance",
      "kpi-contract-short",
      "contract-status-card",
      "contract-status-title",
      "contract-status-desc",
      "btn-status-settings",
      "btn-status-retry",
      "workspace-tabs",
      "tab-btn-buyer",
      "tab-btn-vendor",
      "tab-btn-kyb",
      "tab-btn-admin",
      "btn-refresh-all",
      "view-public",
      "view-buyer",
      "view-vendor",
      "view-kyb",
      "view-admin",
      "catalog-count-badge",
      "input-search-tender",
      "phase-filter-group",
      "tender-list-container",
      "audit-tender-id",
      "audit-bid-amount",
      "audit-vendor-address",
      "audit-secret-salt",
      "audit-computed-hash",
      "audit-onchain-hash",
      "audit-match-badge",
      "tender-empty-inspector",
      "tender-inspector",
      "insp-id",
      "insp-title",
      "insp-description",
      "insp-buyer",
      "insp-phase-badge",
      "insp-countdown",
      "insp-timeline",
      "insp-hps",
      "insp-bond",
      "insp-counts",
      "btn-open-rks",
      "insp-winner-box",
      "insp-actions-bar",
      "btn-insp-finalize",
      "btn-insp-slash-all",
      "btn-insp-cancel",
      "btn-insp-go-vendor",
      "insp-bidders-tbody",
      "filter-audit-event",
      "filter-audit-tender",
      "audit-trail-tbody",
      "form-create-tender",
      "buyer-tender-title",
      "buyer-tender-desc",
      "buyer-tender-hps",
      "buyer-tender-bond",
      "buyer-commit-dur",
      "buyer-reveal-dur",
      "ipfs-mode-indicator",
      "buyer-rks-file",
      "btn-upload-rks",
      "buyer-rks-cid",
      "buyer-tenders-list",
      "vendor-entity-label",
      "form-commit-bid",
      "commit-tender-select",
      "commit-bid-amount",
      "commit-required-bond",
      "btn-generate-salt",
      "commit-secret-salt",
      "vendor-proposal-file",
      "btn-upload-proposal",
      "commit-proposal-cid",
      "commit-hash-preview",
      "btn-download-draft-json",
      "input-import-json",
      "form-reveal-bid",
      "reveal-tender-id",
      "reveal-bid-amount",
      "btn-load-local-secret",
      "reveal-secret-salt",
      "reveal-precheck-box",
      "view-analytics",
      "brand-network",
      "switch-network-label",
      "footer-network",
      "btn-insp-edit",
      "form-tender-edit",
      "edit-tender-title",
      "edit-tender-description",
      "edit-tender-cid",
      "btn-save-tender-edit",
      "btn-cancel-tender-edit",
      "vendor-my-bids-list",
      "form-register-vendor",
      "kyb-vendor-address",
      "kyb-company-name",
      "kyb-vendor-count",
      "kyb-vendors-tbody",
      "form-admin-role",
      "admin-role-select",
      "admin-target-address",
      "btn-grant-role",
      "btn-revoke-role",
      "admin-inspect-address",
      "btn-inspect-role",
      "admin-inspect-result",
      "modal-settings",
      "btn-close-settings",
      "btn-sync-artifact-address",
      "cfg-contract-address",
      "cfg-rpc-url",
      "cfg-pinata-jwt",
      "cfg-offline-cid",
      "btn-cancel-settings",
      "btn-save-settings",
      "modal-cancel-tender",
      "btn-close-cancel-modal",
      "form-cancel-tender",
      "cancel-modal-tender-id",
      "cancel-modal-reason",
      "btn-abort-cancel-modal",
      "modal-document",
      "doc-modal-title",
      "btn-close-doc-modal",
      "doc-modal-cid",
      "doc-modal-gateway-box",
      "doc-modal-gateway-link",
      "doc-verify-file",
      "doc-verify-result",
    ];

    for (const id of ids) {
      el[id] = document.getElementById(id);
    }
  }

  // =========================================================================
  // FORMATTING, CRYPTOGRAPHY & SANITIZATION HELPERS
  // =========================================================================
  function escapeHtml(val) {
    if (val === null || val === undefined) return "";
    return String(val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function sanitizeCid(cid) {
    const trimmed = String(cid || "").trim();
    return /^[a-zA-Z0-9_-]+$/.test(trimmed) ? trimmed : "";
  }

  function shortAddr(addr) {
    if (!addr || addr === ethers.ZeroAddress) return "0x0000...0000";
    const s = String(addr);
    if (s.length < 12) return s;
    return `${s.slice(0, 6)}...${s.slice(-4)}`;
  }

  function formatCmu(weiVal) {
    try {
      const num = Number(ethers.formatEther(weiVal || 0n));
      const str = Number.isInteger(num)
        ? num.toString()
        : num.toFixed(4).replace(/\.?0+$/, "");
      return `${str} ${NATIVE_SYMBOL}`;
    } catch {
      return `0 ${NATIVE_SYMBOL}`;
    }
  }

  function normalizeSaltBytes32(rawSalt) {
    const trimmed = String(rawSalt || "").trim();
    if (!trimmed) return null;
    if (/^0x[0-9a-fA-F]{64}$/.test(trimmed)) {
      return trimmed.toLowerCase();
    }
    return ethers.id(trimmed);
  }

  /**
   * Mirrors `VeriBidProcurement.computeCommitmentHash(tenderId, vendor, bidAmount, secretSalt)`
   * Domain-separated: `keccak256(abi.encode(COMMITMENT_TYPEHASH, 1, chainId, contractAddress, tenderId, vendor, bidWei, saltBytes32))`
   */
  function computeBidHash(tenderId, vendorAddress, bidAmountEtherStr, rawSalt) {
    const tid = Number(tenderId);
    if (!Number.isInteger(tid) || tid <= 0) return null;
    if (!ethers.isAddress(vendorAddress)) return null;
    if (!state.contractAddress || !ethers.isAddress(state.contractAddress)) return null;
    if (bidAmountEtherStr === "" || bidAmountEtherStr === null || Number(bidAmountEtherStr) < 0) {
      return null;
    }
    const saltBytes32 = normalizeSaltBytes32(rawSalt);
    if (!saltBytes32) return null;

    try {
      const bidWei = ethers.parseEther(String(bidAmountEtherStr).trim());
      const checksumVendor = ethers.getAddress(vendorAddress);
      const checksumContract = ethers.getAddress(state.contractAddress);
      const activeChainId = BigInt(state.targetChainId);

      const hash = ethers.keccak256(
        ethers.AbiCoder.defaultAbiCoder().encode(
          [
            "bytes32",
            "uint256",
            "uint256",
            "address",
            "uint256",
            "address",
            "uint256",
            "bytes32",
          ],
          [
            COMMITMENT_TYPEHASH,
            COMMITMENT_VERSION,
            activeChainId,
            checksumContract,
            BigInt(tid),
            checksumVendor,
            bidWei,
            saltBytes32,
          ]
        )
      );
      return { bidWei, saltBytes32, hash };
    } catch {
      return null;
    }
  }

  function getChainNow() {
    return Math.floor(Date.now() / 1000) + state.chainTimeOffset;
  }

  function computeEffectivePhase(tender, nowSec) {
    if (tender.cancelled) return 4;
    if (tender.finalized) return 3;
    if (nowSec <= Number(tender.commitDeadline)) return 0;
    if (nowSec <= Number(tender.revealDeadline)) return 1;
    return 2;
  }

  function formatCountdown(deadlineSec, nowSec) {
    const diff = Math.max(0, Number(deadlineSec) - nowSec);
    const hrs = Math.floor(diff / 3600);
    const mins = Math.floor((diff % 3600) / 60);
    const secs = diff % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    }
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function showToast(title, message, type = "info") {
    const styles = {
      info: "border-[#0b6e4f] bg-white text-slate-800",
      success: "border-emerald-500 bg-white text-slate-800",
      warning: "border-amber-500 bg-white text-slate-800",
      error: "border-rose-500 bg-white text-slate-800",
    };

    const toast = document.createElement("div");
    toast.className = `toast-item pointer-events-auto border-l-4 ${
      styles[type] || styles.info
    } rounded-xl shadow-lg p-3.5 border border-slate-200 flex items-start justify-between gap-3`;
    toast.innerHTML = `
      <div class="min-w-0">
        <p class="text-xs font-bold text-slate-900">${escapeHtml(title)}</p>
        <p class="text-xs text-slate-600 mt-0.5 break-words">${escapeHtml(message)}</p>
      </div>
      <button type="button" class="text-slate-400 hover:text-slate-700 text-xs font-bold shrink-0">&#10005;</button>
    `;
    toast.querySelector("button").addEventListener("click", () => toast.remove());
    el["toast-container"].appendChild(toast);
    setTimeout(() => toast.remove(), 6500);
  }

  function decodeContractError(err) {
    if (!err) return "Terjadi kesalahan yang tidak diketahui.";
    if (err.code === "ACTION_REJECTED" || err.code === 4001) {
      return "Transaksi dibatalkan oleh pengguna di MetaMask.";
    }
    if ([err.code, err.error?.code, err.info?.error?.code].includes(4100)) {
      return `Izinkan akun aktif dan jaringan ${state.targetNetworkName} untuk situs ini di MetaMask.`;
    }

    const candidates = [
      err.data,
      err?.info?.error?.data,
      err?.error?.data,
      err?.info?.data,
    ];
    const hexData = candidates.find(
      (d) => typeof d === "string" && d.startsWith("0x") && d.length >= 10
    );

    if (hexData && state.abi) {
      try {
        const iface = new ethers.Interface(state.abi);
        const parsed = iface.parseError(hexData);
        if (parsed) {
          switch (parsed.name) {
            case "CommitmentMismatch":
              return `CommitmentMismatch: Harga atau Secret Salt tidak cocok dengan hash komitmen awal!`;
            case "BidExceedsHps":
              return `BidExceedsHps: Harga penawaran (${formatCmu(parsed.args[0])}) melebihi batas HPS (${formatCmu(parsed.args[1])}).`;
            case "IncorrectBidBond":
              return `IncorrectBidBond: Wajib menyetor Bid Bond tepat ${formatCmu(parsed.args[0])}.`;
            case "InvalidTenderPhase":
              return `InvalidTenderPhase: Tahap tender saat ini tidak mengizinkan aksi tersebut.`;
            case "BuyerCannotBid":
              return `BuyerCannotBid: Akun Enterprise Buyer dilarang menawar pada tender mana pun (proteksi anti-wash-bidding).`;
            case "ConflictingRoles":
              return `ConflictingRoles: Satu akun tidak boleh merangkap role Buyer dan Vendor sekaligus (proteksi anti-wash-bidding).`;
            case "AlreadyCommitted":
              return `AlreadyCommitted: Wallet vendor ini sudah mengirim komitmen pada tender tersebut.`;
            case "BidAlreadyRevealed":
              return `BidAlreadyRevealed: Penawaran Anda pada tender ini sudah di-reveal sebelumnya.`;
            case "BidNotRevealed":
              return `BidNotRevealed: Tidak dapat menarik Bid Bond karena penawaran tidak di-reveal tepat waktu.`;
            case "BondAlreadySettled":
              return `BondAlreadySettled: Bid Bond pada tender ini sudah diselesaikan (Refunded/Slashed).`;
            case "CannotSlashRevealedBid":
              return `CannotSlashRevealedBid: Vendor yang jujur melakukan Reveal tidak dapat di-slash.`;
            case "NothingToSlash":
              return `NothingToSlash: Tidak ada vendor non-revealer tersisa untuk di-slash.`;
            case "TenderHasBids":
              return "Metadata terkunci karena tender sudah menerima penawaran.";
            case "UnauthorizedTenderBuyer":
              return `UnauthorizedTenderBuyer: Hanya Buyer pemilik tender yang berhak menjalankan aksi ini.`;
            case "AccessControlUnauthorizedAccount":
              return `Akses Ditolak (RBAC): Wallet aktif belum memiliki Role yang disyaratkan di Smart Contract.`;
            default:
              return `Transaksi Ditolak Kontrak: ${parsed.name}`;
          }
        }
      } catch {
        // Fallback below
      }
    }

    return err?.shortMessage || err?.reason || err?.message || "Gagal mengeksekusi transaksi.";
  }

  // =========================================================================
  // LOCAL SECRET STORAGE & JSON RECEIPT EXPORT / IMPORT
  // =========================================================================
  function secretStorageKey(tenderId, vendorAddr) {
    return `${STORAGE_KEYS.BID_SECRET_PREFIX}:${(state.contractAddress || "").toLowerCase()}:${tenderId}:${(
      vendorAddr || ""
    ).toLowerCase()}`;
  }

  function saveBidSecretLocally(tenderId, payload) {
    if (!state.account) return;
    localStorage.setItem(secretStorageKey(tenderId, state.account), JSON.stringify(payload));
  }

  function loadBidSecretLocally(tenderId) {
    if (!state.account || !tenderId) return null;
    const raw = localStorage.getItem(secretStorageKey(tenderId, state.account));
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function downloadBidReceiptJson(receiptData) {
    const blob = new Blob([JSON.stringify(receiptData, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const shortV = (receiptData.vendorAddress || "vendor").slice(2, 8);
    a.href = url;
    a.download = `veribid-bukti-penawaran-tender-${receiptData.tenderId}-${shortV}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  // =========================================================================
  // ABI ARTIFACT & SETTINGS LOADING
  // =========================================================================
  async function loadDeploymentArtifactAndConfig() {
    state.customRpcUrl = (localStorage.getItem(STORAGE_KEYS.CUSTOM_RPC_URL) || "").trim();
    state.pinataJwt = (localStorage.getItem(STORAGE_KEYS.PINATA_JWT) || "").trim();

    const savedOffline = localStorage.getItem(STORAGE_KEYS.OFFLINE_CID);
    state.offlineCidMode = savedOffline === null ? !state.pinataJwt : savedOffline === "true";

    let savedAddr = (localStorage.getItem(STORAGE_KEYS.CONTRACT_ADDRESS) || "").trim();
    const savedTxHash = localStorage.getItem(STORAGE_KEYS.ARTIFACT_TX_HASH) || "";

    try {
      let artifact;
      if (["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) {
        try {
          const response = await fetch("./abi/VeriBidProcurement.local.json", { cache: "no-store" });
          if (response.ok) {
            const local = await response.json();
            const rpc = new URL(local.rpcUrl);
            if (["http:", "https:"].includes(rpc.protocol) &&
                ["localhost", "127.0.0.1", "[::1]"].includes(rpc.hostname) &&
                Number.isSafeInteger(local.chainId) && local.chainId > 0 &&
                ethers.isAddress(local.address) && Array.isArray(local.abi)) {
              artifact = local;
              state.targetChainId = local.chainId;
              state.targetNetworkName = "CointMU Local";
              state.localDeployment = true;
              state.customRpcUrl ||= rpc.href;
            }
          }
        } catch {
          // The official deployment artifact is used if there is no valid local deployment.
        }
      }
      if (!artifact) {
        const response = await fetch("./abi/VeriBidProcurement.json", { cache: "no-store" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        artifact = await response.json();
      }

      state.abi = artifact.abi || null;
      state.artifactAddress = (artifact.address || "").trim();
      state.artifactDeployBlock = Number(artifact.deployBlock || 0);

      // Automatically adopt fresh deploy address whenever deploy.js writes a new deployment
      if (
        ethers.isAddress(state.artifactAddress) &&
        (!ethers.isAddress(savedAddr) ||
          (artifact.deploymentTxHash && artifact.deploymentTxHash !== savedTxHash))
      ) {
        savedAddr = state.artifactAddress;
        localStorage.setItem(STORAGE_KEYS.CONTRACT_ADDRESS, savedAddr);
        if (artifact.deploymentTxHash) {
          localStorage.setItem(STORAGE_KEYS.ARTIFACT_TX_HASH, artifact.deploymentTxHash);
        }
      }
    } catch {
      state.abi = null;
    }

    state.contractAddress = ethers.isAddress(savedAddr) ? ethers.getAddress(savedAddr) : "";
    el["brand-network"].textContent = `COINTMU \u00b7 ${state.targetChainId}`;
    el["switch-network-label"].textContent = `Switch CointMU (${state.targetChainId})`;
    el["footer-network"].textContent = `${state.targetNetworkName} \u00b7 Chain ID ${state.targetChainId} \u00b7 EVM Paris`;
    syncSettingsFormUI();
  }

  function syncSettingsFormUI() {
    el["cfg-contract-address"].value = state.contractAddress || state.artifactAddress || "";
    el["cfg-rpc-url"].value = state.customRpcUrl;
    el["cfg-pinata-jwt"].value = state.pinataJwt;
    el["cfg-offline-cid"].checked = state.offlineCidMode;

    el["ipfs-mode-indicator"].textContent = state.offlineCidMode
      ? "Mode Offline CID (SHA-256)"
      : "Pinata IPFS Aktif";
    el["ipfs-mode-indicator"].className = state.offlineCidMode
      ? "text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-200 text-slate-700"
      : "text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800";
  }

  // =========================================================================
  // METAMASK CONNECTION, NETWORK SWITCHING & CONTRACT CODE VERIFICATION
  // =========================================================================
  async function syncWalletConnectionSilent() {
    if (!window.ethereum) {
      state.browserProvider = null;
      state.signer = null;
      state.account = null;
      state.chainId = null;
      return;
    }

    try {
      state.browserProvider = new ethers.BrowserProvider(window.ethereum);
      const net = await state.browserProvider.getNetwork();
      state.chainId = Number(net.chainId);

      const accounts = await window.ethereum.request({ method: "eth_accounts" });
      if (accounts && accounts.length > 0) {
        state.signer = await state.browserProvider.getSigner();
        state.account = await state.signer.getAddress();
      } else {
        state.signer = null;
        state.account = null;
      }
    } catch {
      state.signer = null;
      state.account = null;
    }
  }

  async function connectMetaMask() {
    if (!window.ethereum) {
      showToast(
        "MetaMask Tidak Terdeteksi",
        "Pasang ekstensi MetaMask pada browser Anda untuk berinteraksi dengan CointMU Devnet.",
        "error"
      );
      return;
    }

    try {
      await window.ethereum.request({ method: "eth_requestAccounts" });
      await syncWalletConnectionSilent();

      if (state.chainId !== state.targetChainId) {
        await switchOrAddCointmuNetwork();
      }

      await syncFullApplicationState({ autoSwitchRoleTab: true, announceRoleChange: true });
    } catch (err) {
      showToast("Gagal Menghubungkan Wallet", decodeContractError(err), "error");
    }
  }

  async function switchOrAddCointmuNetwork() {
    if (!window.ethereum) return;
    const refreshLocalPermissions = state.localDeployment && state.account && state.chainId !== state.targetChainId;

    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: ethers.toQuantity(state.targetChainId) }],
      });
      await syncWalletConnectionSilent();
    } catch (switchErr) {
      if (switchErr.code === 4902 || switchErr?.data?.originalError?.code === 4902) {
        if (!state.customRpcUrl) {
          el["modal-settings"].classList.remove("hidden");
          el["cfg-rpc-url"].focus();
          showToast(
            "Tambahkan URL RPC CointMU",
            `Jaringan CointMU (${state.targetChainId}) belum terdaftar di MetaMask. Isi URL RPC di Pengaturan.`,
            "warning"
          );
          return;
        }

        try {
          await window.ethereum.request({
            method: "wallet_addEthereumChain",
            params: [
              {
                chainId: ethers.toQuantity(state.targetChainId),
                chainName: state.targetNetworkName,
                nativeCurrency: {
                  name: "CointMU",
                  symbol: NATIVE_SYMBOL,
                  decimals: 18,
                },
                rpcUrls: [state.customRpcUrl],
              },
            ],
          });
          await syncWalletConnectionSilent();
        } catch (addErr) {
          showToast("Gagal Menambah Jaringan CointMU", decodeContractError(addErr), "error");
        }
      } else {
        showToast("Pindah Jaringan Dibatalkan", decodeContractError(switchErr), "warning");
      }
    }

    if (refreshLocalPermissions && state.chainId === state.targetChainId) {
      try {
        await window.ethereum.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] });
        await syncWalletConnectionSilent();
      } catch (error) {
        showToast("Izin Jaringan MetaMask", decodeContractError(error), "warning");
      }
    }
  }

  /**
   * Verifies contract deployment using `provider.getCode(contractAddress)` BEFORE
   * instantiating or calling any smart contract function (prevents `missing revert data`).
   */
  async function verifyAndBuildContractInstances() {
    state.contractVerified = false;
    state.contractRead = null;
    state.contractWrite = null;
    state.readProvider = null;

    if (!state.abi) {
      state.contractStatusReason = "NO_ABI";
      return;
    }

    if (!state.contractAddress || !ethers.isAddress(state.contractAddress)) {
      state.contractStatusReason = "NO_ADDRESS";
      return;
    }

    // The local deployment has a direct, verified RPC for fresh reads after mining.
    const useLocalRpc = state.localDeployment && state.customRpcUrl;
    if (!useLocalRpc && state.browserProvider && state.chainId === state.targetChainId) {
      state.readProvider = state.browserProvider;
    } else if (state.customRpcUrl) {
      try {
        state.readProvider = new ethers.JsonRpcProvider(state.customRpcUrl, undefined, { cacheTimeout: -1 });
      } catch {
        state.readProvider = null;
      }
    }

    if (!state.readProvider) {
      state.contractStatusReason =
        state.account && state.chainId !== state.targetChainId ? "WRONG_CHAIN" : "NO_PROVIDER";
      return;
    }

    try {
      const network = await state.readProvider.getNetwork();
      if (Number(network.chainId) !== state.targetChainId) {
        state.contractStatusReason = "WRONG_RPC_CHAIN";
        return;
      }
      const code = await state.readProvider.getCode(state.contractAddress);
      if (!code || code === "0x" || code === "0x0") {
        state.contractStatusReason = "NO_BYTECODE";
        return;
      }

      state.contractVerified = true;
      state.contractStatusReason = "READY";
      state.contractRead = new ethers.Contract(state.contractAddress, state.abi, state.readProvider);

      if (state.signer && state.chainId === state.targetChainId) {
        state.contractWrite = new ethers.Contract(state.contractAddress, state.abi, state.signer);
      }
    } catch {
      state.contractStatusReason = "RPC_UNREACHABLE";
    }
  }

  // =========================================================================
  // FULL APPLICATION SYNC & ROLE ADAPTATION
  // =========================================================================
  async function syncFullApplicationState(options = {}) {
    const gen = ++state.syncGeneration;
    const { autoSwitchRoleTab = false, announceRoleChange = false } = options;

    await syncWalletConnectionSilent();
    if (gen !== state.syncGeneration) return;

    await verifyAndBuildContractInstances();
    if (gen !== state.syncGeneration) return;

    await updateNavbarAndWalletKpi();
    if (gen !== state.syncGeneration) return;

    await detectRolesAndAdaptWorkspace({ autoSwitchRoleTab, announceRoleChange });
    if (gen !== state.syncGeneration) return;

    updateContractDiagnosticCard();
    syncAnalyticsContext();

    if (!state.contractVerified || !state.contractRead) {
      clearContractDataViews();
      return;
    }

    await loadOnChainProcurementData(gen);
  }

  async function updateNavbarAndWalletKpi() {
    const isConnected = Boolean(state.account);
    const isTargetChain = state.chainId === state.targetChainId;

    el["kpi-contract-short"].textContent = state.contractAddress
      ? `Kontrak: ${shortAddr(state.contractAddress)}`
      : "Kontrak belum di-deploy";

    if (!window.ethereum) {
      el["network-dot"].className = "w-2 h-2 rounded-full bg-rose-500";
      el["network-label"].textContent = "MetaMask Tidak Ada";
      el["btn-switch-network"].classList.add("hidden");
    } else if (isConnected && isTargetChain) {
      el["network-dot"].className = "w-2 h-2 rounded-full bg-emerald-400";
      el["network-label"].textContent = `${state.targetNetworkName} (${state.targetChainId})`;
      el["btn-switch-network"].classList.add("hidden");
    } else if (isConnected && !isTargetChain) {
      el["network-dot"].className = "w-2 h-2 rounded-full bg-amber-400";
      el["network-label"].textContent = `Chain ID: ${state.chainId || "?"}`;
      el["btn-switch-network"].classList.remove("hidden");
      el["btn-switch-network"].classList.add("inline-flex");
    } else {
      el["network-dot"].className = "w-2 h-2 rounded-full bg-slate-500";
      el["network-label"].textContent = state.chainId === state.targetChainId
        ? `${state.targetNetworkName} (Siap)`
        : "Wallet Belum Terhubung";
      el["btn-switch-network"].classList.add("hidden");
    }

    if (isConnected) {
      el["wallet-dot"].classList.remove("hidden");
      el["btn-connect-label"].textContent = shortAddr(state.account);
      el["kpi-wallet-address"].textContent = state.account;

      if (state.browserProvider && isTargetChain) {
        try {
          const bal = await state.browserProvider.getBalance(state.account);
          el["kpi-wallet-balance"].textContent = formatCmu(bal);
        } catch {
          el["kpi-wallet-balance"].textContent = `- ${NATIVE_SYMBOL}`;
        }
      } else {
        el["kpi-wallet-balance"].textContent = `Pindah ke Chain ${state.targetChainId}`;
      }
    } else {
      el["wallet-dot"].classList.add("hidden");
      el["btn-connect-label"].textContent = "Connect MetaMask";
      el["kpi-wallet-address"].textContent = "Belum Terhubung";
      el["kpi-wallet-balance"].textContent = `0 ${NATIVE_SYMBOL}`;
    }
  }

  async function detectRolesAndAdaptWorkspace({ autoSwitchRoleTab, announceRoleChange }) {
    state.roles = {
      isAdmin: false,
      isRegistrar: false,
      isBuyer: false,
      isVendor: false,
    };
    state.vendorProfile = null;

    if (state.contractVerified && state.contractRead && state.account) {
      try {
        const [isAdmin, isRegistrar, isBuyer, isVendor] =
          await state.contractRead.getUserRoles(state.account);
        state.roles = { isAdmin, isRegistrar, isBuyer, isVendor };

        const vp = await state.contractRead.getVendorProfile(state.account);
        if (vp && vp.vendor !== ethers.ZeroAddress) {
          state.vendorProfile = {
            vendor: vp.vendor,
            companyName: vp.companyName,
            isActive: vp.isActive,
          };
        }
      } catch {
        // Guarded fallback to Public Auditor
      }
    }

    const { isAdmin, isRegistrar, isBuyer, isVendor } = state.roles;

    // Toggle Role Workspace Tabs
    el["tab-btn-buyer"].classList.toggle("hidden", !isBuyer);
    el["tab-btn-vendor"].classList.toggle("hidden", !isVendor);
    el["tab-btn-kyb"].classList.toggle("hidden", !isRegistrar);
    el["tab-btn-admin"].classList.toggle("hidden", !isAdmin);

    // Build neat compact role label & styling for top navbar
    const activeRoleNames = [];
    if (isAdmin) activeRoleNames.push("Admin");
    if (isRegistrar) activeRoleNames.push("KYB Registrar");
    if (isBuyer) activeRoleNames.push("Buyer");
    if (isVendor) activeRoleNames.push("Vendor");

    let badgeLabel = "Public Auditor";
    let badgeClass =
      "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 text-slate-300 border border-slate-700";
    let kpiSubtitle = "Mode baca & verifikasi publik (Read-Only)";

    if (activeRoleNames.length > 0) {
      badgeLabel = activeRoleNames.join(" · ");
      if (isAdmin) {
        badgeClass =
          "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-400/30";
        kpiSubtitle = "Otorisasi penuh manajemen protokol";
      } else if (isRegistrar) {
        badgeClass =
          "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-400/30";
        kpiSubtitle = "Otoritas verifikasi & registrasi KYB vendor";
      } else if (isBuyer) {
        badgeClass =
          "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30";
        kpiSubtitle = "Publikasi tender, finalisasi & slashing";
      } else if (isVendor) {
        badgeClass =
          "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30";
        kpiSubtitle = state.vendorProfile?.companyName
          ? `Perusahaan: ${state.vendorProfile.companyName}`
          : "Peserta lelang terverifikasi KYB";
      }
    }

    el["role-badge"].textContent = badgeLabel;
    el["role-badge"].className = badgeClass;
    el["kpi-role-title"].textContent = badgeLabel;
    el["kpi-role-subtitle"].textContent = kpiSubtitle;

    if (state.vendorProfile?.companyName) {
      el["vendor-entity-label"].textContent = `${state.vendorProfile.companyName} (${shortAddr(
        state.account
      )})`;
    } else {
      el["vendor-entity-label"].textContent = "Kirim hash penawaran tertutup + setor Bid Bond";
    }

    // Determine appropriate active tab when switching wallets
    const allowedTabs = new Set(["public"]);
    if (isBuyer) allowedTabs.add("buyer");
    if (isVendor) allowedTabs.add("vendor");
    if (isRegistrar) allowedTabs.add("kyb");
    if (isAdmin) allowedTabs.add("admin");

    if (!allowedTabs.has(state.activeTab)) {
      switchWorkspaceTab(pickPrimaryTabForRoles(state.roles));
    } else if (autoSwitchRoleTab) {
      switchWorkspaceTab(pickPrimaryTabForRoles(state.roles));
    }

    if (announceRoleChange && state.account) {
      showToast(
        "Akun MetaMask Aktif",
        `${shortAddr(state.account)} terdeteksi sebagai ${badgeLabel}.`,
        "info"
      );
    }

    updateCommitPreview();
  }

  function pickPrimaryTabForRoles(roles) {
    if (roles.isVendor && !roles.isAdmin && !roles.isBuyer && !roles.isRegistrar) return "vendor";
    if (roles.isRegistrar && !roles.isAdmin && !roles.isBuyer) return "kyb";
    if (roles.isBuyer && !roles.isAdmin) return "buyer";
    return "public";
  }

  function syncAnalyticsContext() {
    window.VeriBidAnalytics.configure({
      provider: state.contractVerified ? state.readProvider : null,
      rpcUrl: state.customRpcUrl,
      contractAddress: state.contractAddress,
      abi: state.abi,
      chainId: state.targetChainId,
      chainName: state.targetNetworkName,
      symbol: NATIVE_SYMBOL,
      addressSource: state.contractAddress === state.artifactAddress ? "Deployment" : "Pengaturan",
      deployBlock: state.contractAddress === state.artifactAddress ? state.artifactDeployBlock : null,
    });
    if (state.activeTab === "analytics") window.VeriBidAnalytics.refresh();
  }

  function switchWorkspaceTab(tabKey) {
    state.activeTab = tabKey;
    const views = ["public", "buyer", "vendor", "kyb", "admin", "analytics"];
    for (const v of views) {
      el[`view-${v}`].classList.toggle("hidden", v !== tabKey);
    }
    el["workspace-tabs"].querySelectorAll("[data-tab]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-tab") === tabKey);
    });
    if (tabKey === "analytics") window.VeriBidAnalytics.activate();
    else window.VeriBidAnalytics.deactivate();
  }

  function updateContractDiagnosticCard() {
    if (state.contractVerified) {
      el["contract-status-card"].classList.add("hidden");
      return;
    }

    el["contract-status-card"].classList.remove("hidden");
    switch (state.contractStatusReason) {
      case "NO_ADDRESS":
        el["contract-status-title"].textContent = "Smart Contract Belum Di-deploy";
        el["contract-status-desc"].textContent =
          "Alamat kontrak pada frontend/abi/VeriBidProcurement.json masih kosong. Jalankan script deploy ke CointMU Devnet atau isi alamat kontrak di Pengaturan.";
        break;
      case "WRONG_RPC_CHAIN":
        el["contract-status-title"].textContent = "Chain ID RPC tidak sesuai";
        el["contract-status-desc"].textContent = `Gunakan RPC untuk Chain ID ${state.targetChainId}.`;
        break;
      case "WRONG_CHAIN":
        el["contract-status-title"].textContent = `Jaringan MetaMask belum di ${state.targetNetworkName} (${state.targetChainId})`;
        el["contract-status-desc"].textContent = `Wallet Anda sedang berada di Chain ID ${state.chainId}. Klik tombol "Switch CointMU (${state.targetChainId})" di navbar atas.`;
        break;
      case "NO_PROVIDER":
        el["contract-status-title"].textContent = "Hubungkan MetaMask untuk Memuat Data On-Chain";
        el["contract-status-desc"].textContent =
          "Klik tombol Connect MetaMask di kanan atas (atau masukkan URL RPC CointMU di Pengaturan untuk mode baca tanpa wallet).";
        break;
      case "NO_BYTECODE":
        el["contract-status-title"].textContent = "Bytecode Kontrak Tidak Ditemukan di Jaringan Ini";
        el["contract-status-desc"].textContent = `Tidak ada smart contract pada alamat ${state.contractAddress} di jaringan aktif. Pastikan deploy sudah dijalankan pada node RPC CointMU yang sama.`;
        break;
      case "RPC_UNREACHABLE":
        el["contract-status-title"].textContent = "Gagal Menghubungi Endpoint RPC CointMU";
        el["contract-status-desc"].textContent =
          "Periksa apakah node CointMU Devnet aktif dan konfigurasi RPC pada MetaMask / Pengaturan sudah sesuai.";
        break;
      default:
        el["contract-status-title"].textContent = "ABI Kontrak Belum Tersedia";
        el["contract-status-desc"].textContent =
          "Jalankan kompilasi & deploy Hardhat terlebih dahulu agar file VeriBidProcurement.json terbentuk.";
    }
  }

  function clearContractDataViews() {
    state.tenders = [];
    state.vendors = [];
    state.myParticipations = [];
    state.auditLogs = [];
    state.auditCursor = null;
    el["kpi-total-tenders"].textContent = "0";
    el["kpi-active-tenders"].textContent = "0 Tender Aktif";
    el["kpi-escrow-balance"].textContent = `0 ${NATIVE_SYMBOL}`;
    renderTenderCatalog();
    renderSelectedTenderInspector();
    renderKybDirectory();
    renderBuyerManagedTenders();
    renderVendorControlsAndBids();
    renderAuditLogsTable();
  }

  // =========================================================================
  // ON-CHAIN DATA LOADING (GUARDED AFTER getCode VERIFICATION)
  // =========================================================================
  async function loadOnChainProcurementData(gen) {
    try {
      const [latestBlock, escrowWei, rawTenders, rawVendors] = await Promise.all([
        state.readProvider.getBlock("latest"),
        state.readProvider.getBalance(state.contractAddress),
        state.contractRead.getAllTenders(),
        state.contractRead.getAllVendors(),
      ]);
      if (gen !== state.syncGeneration) return;

      if (latestBlock) {
        state.chainTimeOffset = Number(latestBlock.timestamp) - Math.floor(Date.now() / 1000);
      }

      el["kpi-escrow-balance"].textContent = formatCmu(escrowWei);

      state.tenders = Array.from(rawTenders).reverse();
      state.vendors = Array.from(rawVendors);

      el["kpi-total-tenders"].textContent = String(state.tenders.length);

      if (
        state.tenders.length > 0 &&
        !state.tenders.some((t) => Number(t.id) === state.selectedTenderId)
      ) {
        state.selectedTenderId = Number(state.tenders[0].id);
      } else if (state.tenders.length === 0) {
        state.selectedTenderId = null;
      }

      // Check current wallet's participation across tenders
      if (state.account && state.tenders.length > 0) {
        const checks = await Promise.all(
          state.tenders.map(async (t) => {
            const bid = await state.contractRead.getBid(t.id, state.account);
            return bid.committed ? { tender: t, bid } : null;
          })
        );
        if (gen !== state.syncGeneration) return;
        state.myParticipations = checks.filter(Boolean);

        // Keep vendor workspace accessible if account has existing committed bids
        if (state.myParticipations.length > 0) {
          el["tab-btn-vendor"].classList.remove("hidden");
        }
      } else {
        state.myParticipations = [];
      }

      renderTenderCatalog();
      await renderSelectedTenderInspector();
      renderBuyerManagedTenders();
      renderVendorControlsAndBids();
      renderKybDirectory();
      if (gen !== state.syncGeneration) return;
      await refreshAuditTrail();
      if (gen !== state.syncGeneration) return;
      startCountdownTicker();
      await refreshAuditorVerifier();
      await refreshRevealPrecheck();
    } catch (err) {
      showToast("Gagal Memuat State Kontrak", decodeContractError(err), "error");
    }
  }

  // =========================================================================
  // RENDERING: TENDER CATALOG & INSPECTOR
  // =========================================================================
  function renderTenderCatalog() {
    const nowSec = getChainNow();
    let activeCount = 0;

    for (const t of state.tenders) {
      const p = computeEffectivePhase(t, nowSec);
      if (p === 0 || p === 1) activeCount++;
    }
    el["kpi-active-tenders"].textContent = `${activeCount} Tender Aktif`;

    const query = state.searchQuery.toLowerCase();
    const filtered = state.tenders.filter((t) => {
      const p = computeEffectivePhase(t, nowSec);
      if (state.phaseFilter !== "ALL" && String(p) !== state.phaseFilter) return false;
      if (query) {
        const matchId = `#${t.id}`.includes(query) || String(t.id) === query;
        const matchTitle = String(t.title || "").toLowerCase().includes(query);
        if (!matchId && !matchTitle) return false;
      }
      return true;
    });

    el["catalog-count-badge"].textContent = `${filtered.length} Paket`;

    if (!filtered.length) {
      el["tender-list-container"].innerHTML = `
        <div class="p-8 text-center text-xs text-slate-500">
          ${
            state.tenders.length === 0
              ? "Belum ada paket tender on-chain."
              : "Tidak ada tender yang cocok dengan filter pencarian."
          }
        </div>
      `;
      return;
    }

    el["tender-list-container"].innerHTML = filtered
      .map((t) => {
        const tid = Number(t.id);
        const phase = computeEffectivePhase(t, nowSec);
        const isSelected = tid === state.selectedTenderId;
        const deadline = phase === 0 ? t.commitDeadline : phase === 1 ? t.revealDeadline : 0;
        const timerText =
          phase <= 1 ? formatCountdown(deadline, nowSec) : PHASE_LABELS[phase];

        return `
          <div
            data-select-tender="${tid}"
            tabindex="0"
            role="button"
            aria-pressed="${isSelected}"
            class="tender-card px-5 py-4 cursor-pointer ${isSelected ? "is-selected" : ""}"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <div class="flex items-center gap-2">
                  <span class="text-xs font-mono font-bold text-[#0b6e4f]">#${tid}</span>
                  <h3 class="text-sm font-bold text-slate-900 truncate">${escapeHtml(t.title)}</h3>
                </div>
                <div class="mt-1.5 flex items-center gap-3 text-[11px] text-slate-500 flex-wrap">
                  <span>HPS: <strong class="font-mono text-slate-800">${escapeHtml(formatCmu(t.hps))}</strong></span>
                  <span>Bond: <strong class="font-mono text-slate-800">${escapeHtml(formatCmu(t.bidBond))}</strong></span>
                  <span>Commit: <strong class="text-slate-800">${t.totalCommits}</strong> (${t.revealedCount} reveal)</span>
                </div>
              </div>
              <div class="text-right shrink-0">
                <span class="phase-badge ${PHASE_CLASSES[phase]}" data-card-phase="${tid}">
                  ${PHASE_LABELS[phase]}
                </span>
                <p class="text-xs font-mono font-bold text-slate-700 mt-1" data-card-timer="${tid}">
                  ${timerText}
                </p>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    el["tender-list-container"].querySelectorAll("[data-select-tender]").forEach((card) => {
      const select = async () => {
        state.selectedTenderId = Number(card.getAttribute("data-select-tender"));
        renderTenderCatalog();
        el["tender-list-container"]
          .querySelector(`[data-select-tender="${state.selectedTenderId}"]`)
          ?.focus({ preventScroll: true });
        await renderSelectedTenderInspector();
      };
      card.addEventListener("click", select);
      card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          select();
        }
      });
    });
  }

  async function renderSelectedTenderInspector() {
    const tender = state.tenders.find((t) => Number(t.id) === state.selectedTenderId);
    if (!tender || !state.contractVerified) {
      closeTenderEditor();
      el["tender-inspector"].classList.add("hidden");
      el["tender-empty-inspector"].classList.remove("hidden");
      return;
    }

    el["tender-empty-inspector"].classList.add("hidden");
    el["tender-inspector"].classList.remove("hidden");

    const tid = Number(tender.id);
    const nowSec = getChainNow();
    const phase = computeEffectivePhase(tender, nowSec);

    el["insp-id"].textContent = `#${tid}`;
    el["insp-title"].textContent = tender.title;
    el["insp-description"].textContent =
      tender.description || "Dokumen spesifikasi lengkap tersedia pada berkas RKS IPFS.";
    el["insp-buyer"].textContent = `Enterprise Buyer: ${tender.buyer}`;
    el["insp-hps"].textContent = formatCmu(tender.hps);
    el["insp-bond"].textContent = formatCmu(tender.bidBond);
    el["insp-counts"].textContent = `${tender.totalCommits} / ${tender.revealedCount}`;

    const cleanRks = sanitizeCid(tender.rksCid);
    el["btn-open-rks"].textContent = cleanRks ? `${cleanRks.slice(0, 14)}... ↗` : "Lihat CID";
    el["btn-open-rks"].onclick = () =>
      openDocumentInspectorModal(`Dokumen RKS — Tender #${tid}`, tender.rksCid);

    updateInspectorHeaderAndTimeline(tender, phase, nowSec);

    // Winner / Status Banner
    const winBox = el["insp-winner-box"];
    if (tender.cancelled) {
      winBox.className = "rounded-lg p-3.5 border text-xs bg-rose-50 border-rose-200 text-rose-900";
      winBox.innerHTML = `<strong>Tender Dibatalkan:</strong> Seluruh peserta yang telah menyetor Bid Bond dapat langsung menariknya melalui tombol <code class="font-mono">Withdraw Refund</code>.`;
      winBox.classList.remove("hidden");
    } else if (tender.winningVendor !== ethers.ZeroAddress) {
      const winnerCompany =
        state.vendors.find((v) => v.vendor.toLowerCase() === tender.winningVendor.toLowerCase())
          ?.companyName || shortAddr(tender.winningVendor);
      const prefix = tender.finalized ? "Pemenang Resmi Tender" : "Penawar Valid Terendah Sementara";
      winBox.className =
        "rounded-lg p-3.5 border text-xs bg-emerald-50 border-emerald-200 text-emerald-900";
      winBox.innerHTML = `<strong>${prefix}:</strong> ${escapeHtml(
        winnerCompany
      )} (<span class="font-mono">${escapeHtml(
        shortAddr(tender.winningVendor)
      )}</span>) dengan nilai <strong class="font-mono">${escapeHtml(
        formatCmu(tender.winningBid)
      )}</strong>.`;
      winBox.classList.remove("hidden");
    } else if (phase >= 2) {
      winBox.className =
        "rounded-lg p-3.5 border text-xs bg-slate-50 border-slate-200 text-slate-700";
      winBox.innerHTML = `Tidak ada penawaran valid yang di-reveal hingga batas waktu berakhir.`;
      winBox.classList.remove("hidden");
    } else {
      winBox.classList.add("hidden");
    }

    // Contextual actions for Buyer / Vendor
    const isOwnerOrAdmin =
      state.account &&
      (tender.buyer.toLowerCase() === state.account.toLowerCase() || state.roles.isAdmin);

    const canFinalize = isOwnerOrAdmin && phase === 2 && !tender.finalized && !tender.cancelled;
    const canCancel = isOwnerOrAdmin && phase === 0 && !tender.cancelled;
    const canVendorJump = state.roles.isVendor && state.account?.toLowerCase() !== tender.buyer.toLowerCase();

    updateTenderEditAccess(tender, phase);
    el["btn-insp-finalize"].classList.toggle("hidden", !canFinalize);
    el["btn-insp-cancel"].classList.toggle("hidden", !canCancel);
    el["btn-insp-go-vendor"].classList.toggle("hidden", !canVendorJump);

    // Load Bidders Table
    await renderInspectorBiddersTable(tender, phase, isOwnerOrAdmin);

    const anyActionVisible =
      !el["btn-insp-edit"].classList.contains("hidden") ||
      !el["btn-insp-finalize"].classList.contains("hidden") ||
      !el["btn-insp-slash-all"].classList.contains("hidden") ||
      !el["btn-insp-cancel"].classList.contains("hidden") ||
      !el["btn-insp-go-vendor"].classList.contains("hidden");
    el["insp-actions-bar"].classList.toggle("hidden", !anyActionVisible);
  }

  function canEditTender(tender, phase) {
    return Boolean(tender && state.contractWrite?.interface.hasFunction("updateTenderMetadata") &&
      state.roles.isBuyer && state.account?.toLowerCase() === tender.buyer.toLowerCase() &&
      phase === 0 && tender.totalCommits === 0n);
  }

  function updateTenderEditAccess(tender, phase) {
    const enabled = canEditTender(tender, phase);
    el["btn-insp-edit"].classList.toggle("hidden", !enabled);
    if (!enabled || state.editTenderId !== Number(tender.id)) closeTenderEditor();
  }

  function closeTenderEditor() {
    state.editTenderId = null;
    el["form-tender-edit"].classList.add("hidden");
  }

  function openTenderEditor() {
    const tender = state.tenders.find((item) => Number(item.id) === state.selectedTenderId);
    if (!tender || !canEditTender(tender, computeEffectivePhase(tender, getChainNow()))) return;
    state.editTenderId = Number(tender.id);
    el["edit-tender-title"].value = tender.title;
    el["edit-tender-description"].value = tender.description;
    el["edit-tender-cid"].value = tender.rksCid;
    el["form-tender-edit"].classList.remove("hidden");
    el["edit-tender-title"].focus();
  }

  async function handleTenderEdit(event) {
    event.preventDefault();
    const id = state.editTenderId;
    const tender = state.tenders.find((item) => Number(item.id) === id);
    if (!tender || !canEditTender(tender, computeEffectivePhase(tender, getChainNow()))) return;
    const title = el["edit-tender-title"].value.trim();
    const description = el["edit-tender-description"].value.trim();
    const rawCid = el["edit-tender-cid"].value.trim();
    const cid = sanitizeCid(rawCid);
    if (!title || !cid || cid !== rawCid) {
      showToast("Metadata belum valid", "Isi judul dan CID RKS yang valid.", "warning");
      return;
    }
    const button = el["btn-save-tender-edit"];
    button.disabled = true;
    try {
      if (!(await ensureWriteReady()) || state.editTenderId !== id) return;
      const transaction = await state.contractWrite.updateTenderMetadata(id, title, description, cid);
      await transaction.wait();
      closeTenderEditor();
      showToast("Metadata diperbarui", `Tender #${id} diperbarui pada blockchain.`, "success");
      await syncFullApplicationState();
    } catch (error) {
      showToast("Gagal memperbarui metadata", decodeContractError(error), "error");
    } finally {
      button.disabled = false;
    }
  }

  function updateInspectorHeaderAndTimeline(tender, phase, nowSec) {
    el["insp-phase-badge"].textContent = PHASE_LABELS[phase];
    el["insp-phase-badge"].className = `phase-badge ${PHASE_CLASSES[phase]}`;

    if (phase === 0) {
      el["insp-countdown"].textContent = `Sisa Commit: ${formatCountdown(
        tender.commitDeadline,
        nowSec
      )}`;
    } else if (phase === 1) {
      el["insp-countdown"].textContent = `Sisa Reveal: ${formatCountdown(
        tender.revealDeadline,
        nowSec
      )}`;
    } else {
      el["insp-countdown"].textContent = PHASE_LABELS[phase];
    }

    el["insp-timeline"].querySelectorAll(".timeline-step").forEach((node) => {
      const idx = Number(node.getAttribute("data-step"));
      node.classList.remove("is-done", "is-active", "is-cancelled");
      if (phase === 4) {
        node.classList.add("is-cancelled");
      } else if (idx < phase) {
        node.classList.add("is-done");
      } else if (idx === phase) {
        node.classList.add("is-active");
      }
    });
  }

  async function renderInspectorBiddersTable(tender, phase, isOwnerOrAdmin) {
    const tbody = el["insp-bidders-tbody"];
    el["btn-insp-slash-all"].classList.add("hidden");

    try {
      const addrs = await state.contractRead.getTenderBidders(tender.id);
      if (!addrs || addrs.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="5" class="px-3 py-5 text-center text-slate-400">
              Belum ada komitmen penawaran masuk pada tender ini.
            </td>
          </tr>
        `;
        return;
      }

      const records = await Promise.all(
        addrs.map(async (addr) => {
          const bid = await state.contractRead.getBid(tender.id, addr);
          const company =
            state.vendors.find((v) => v.vendor.toLowerCase() === addr.toLowerCase())
              ?.companyName || "Registered Vendor";
          return { addr, bid, company };
        })
      );

      let slashableCount = 0;

      tbody.innerHTML = records
        .map(({ addr, bid, company }) => {
          const bondStatusIdx = Number(bid.bondStatus);
          const isSlashable =
            phase >= 2 && !tender.cancelled && !bid.revealed && bondStatusIdx === 1;
          if (isSlashable) slashableCount++;

          const isSelfRefundable =
            state.account &&
            addr.toLowerCase() === state.account.toLowerCase() &&
            bondStatusIdx === 1 &&
            (tender.cancelled || (phase >= 2 && bid.revealed));

          const isWinner =
            tender.winningVendor !== ethers.ZeroAddress &&
            tender.winningVendor.toLowerCase() === addr.toLowerCase();

          const cleanProp = sanitizeCid(bid.proposalCid);
          const propHtml = cleanProp
            ? `<button type="button" data-open-doc="${escapeHtml(
                cleanProp
              )}" class="font-mono text-[#0b6e4f] hover:underline">${escapeHtml(
                cleanProp.slice(0, 10)
              )}... ↗</button>`
            : `<span class="text-slate-400">-</span>`;

          const priceHtml = bid.revealed
            ? `<span class="font-mono font-bold ${
                isWinner ? "text-emerald-700" : "text-slate-800"
              }">${escapeHtml(formatCmu(bid.revealedAmount))} ${isWinner ? "★" : ""}</span>`
            : `<span class="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px]">&#128274; ${escapeHtml(
                shortAddr(bid.commitmentHash)
              )}</span>`;

          const bondStyles = [
            "bg-slate-100 text-slate-600",
            "bg-blue-50 text-blue-700",
            "bg-emerald-50 text-emerald-700",
            "bg-rose-50 text-rose-700",
          ];

          let actionHtml = `<span class="text-slate-400">-</span>`;
          if (isOwnerOrAdmin && isSlashable) {
            actionHtml = `<button type="button" data-slash-addr="${escapeHtml(
              addr
            )}" class="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold transition">Slash</button>`;
          } else if (isSelfRefundable) {
            actionHtml = `<button type="button" data-refund-tid="${Number(
              tender.id
            )}" class="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold transition">Withdraw Refund</button>`;
          }

          return `
            <tr
              data-prefill-audit-vendor="${escapeHtml(addr)}"
              data-prefill-audit-amount="${bid.revealed ? escapeHtml(ethers.formatEther(bid.revealedAmount)) : ""}"
              class="hover:bg-slate-50 cursor-pointer"
            >
              <td class="px-4 py-3">
                <div class="font-semibold text-slate-800">#${bid.bidOrder} &middot; ${escapeHtml(company)}</div>
                <div class="font-mono text-[11px] text-slate-500">${escapeHtml(shortAddr(addr))}</div>
              </td>
              <td class="px-4 py-3">${propHtml}</td>
              <td class="px-4 py-3">${priceHtml}</td>
              <td class="px-4 py-3">
                <span class="px-2 py-0.5 rounded text-[10px] font-bold ${
                  bondStyles[bondStatusIdx] || bondStyles[0]
                }">${BOND_LABELS[bondStatusIdx] || "-"}</span>
              </td>
              <td class="px-4 py-3 text-right">${actionHtml}</td>
            </tr>
          `;
        })
        .join("");

      if (isOwnerOrAdmin && slashableCount > 0) {
        el["btn-insp-slash-all"].classList.remove("hidden");
      }

      tbody.querySelectorAll("[data-open-doc]").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          openDocumentInspectorModal(
            `Proposal Teknis — Tender #${tender.id}`,
            btn.getAttribute("data-open-doc")
          );
        });
      });

      tbody.querySelectorAll("[data-slash-addr]").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          handleSlashNonRevealer(Number(tender.id), btn.getAttribute("data-slash-addr"));
        });
      });

      tbody.querySelectorAll("[data-refund-tid]").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          handleWithdrawRefund(Number(btn.getAttribute("data-refund-tid")));
        });
      });

      tbody.querySelectorAll("[data-prefill-audit-vendor]").forEach((row) => {
        row.addEventListener("click", () => {
          el["audit-tender-id"].value = String(tender.id);
          el["audit-vendor-address"].value = row.getAttribute("data-prefill-audit-vendor") || "";
          const amt = row.getAttribute("data-prefill-audit-amount");
          if (amt) el["audit-bid-amount"].value = amt;
          refreshAuditorVerifier();
        });
      });
    } catch (err) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5" class="px-3 py-4 text-center text-rose-600">
            ${escapeHtml(decodeContractError(err))}
          </td>
        </tr>
      `;
    }
  }

  // =========================================================================
  // RENDERING: BUYER, VENDOR & KYB REGISTRAR WORKSPACES
  // =========================================================================
  function renderBuyerManagedTenders() {
    if (!state.account || !state.tenders.length) {
      el["buyer-tenders-list"].innerHTML = `
        <div class="p-8 text-center text-xs text-slate-500">
          Belum ada paket tender yang diterbitkan oleh wallet ini.
        </div>
      `;
      return;
    }

    const nowSec = getChainNow();
    const mine = state.tenders.filter(
      (t) =>
        t.buyer.toLowerCase() === state.account.toLowerCase() || state.roles.isAdmin
    );

    if (!mine.length) {
      el["buyer-tenders-list"].innerHTML = `
        <div class="p-8 text-center text-xs text-slate-500">
          Wallet Buyer ini belum menerbitkan paket tender.
        </div>
      `;
      return;
    }

    el["buyer-tenders-list"].innerHTML = mine
      .map((t) => {
        const tid = Number(t.id);
        const phase = computeEffectivePhase(t, nowSec);
        const hasUnrevealed = Number(t.totalCommits) > Number(t.revealedCount);

        return `
          <div class="p-4 space-y-2.5">
            <div class="flex items-start justify-between gap-2">
              <div>
                <span class="font-mono text-xs font-bold text-[#0b6e4f]">#${tid}</span>
                <span class="text-sm font-bold text-slate-900 ml-1">${escapeHtml(t.title)}</span>
                <p class="text-[11px] text-slate-500 mt-0.5">
                  HPS: <strong class="font-mono">${escapeHtml(formatCmu(t.hps))}</strong> &middot;
                  Commit: <strong>${t.totalCommits}</strong> &middot;
                  Reveal: <strong>${t.revealedCount}</strong>
                </p>
              </div>
              <span class="phase-badge ${PHASE_CLASSES[phase]}">${PHASE_LABELS[phase]}</span>
            </div>

            <div class="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                data-buyer-inspect="${tid}"
                class="px-2.5 py-1 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-[11px] font-semibold"
              >
                Detail &amp; Peserta
              </button>
              ${
                phase === 2 && !t.finalized && !t.cancelled
                  ? `<button type="button" data-buyer-finalize="${tid}" class="btn-sovereign px-2.5 py-1 rounded-lg text-[11px] font-semibold">Finalisasi Pemenang</button>`
                  : ""
              }
              ${
                phase >= 2 && !t.cancelled && hasUnrevealed
                  ? `<button type="button" data-buyer-slashall="${tid}" class="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold">Slash Non-Revealer</button>`
                  : ""
              }
              ${
                phase === 0 && !t.cancelled
                  ? `<button type="button" data-buyer-cancel="${tid}" class="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold">Batalkan</button>`
                  : ""
              }
            </div>
          </div>
        `;
      })
      .join("");

    el["buyer-tenders-list"].querySelectorAll("[data-buyer-inspect]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        state.selectedTenderId = Number(btn.getAttribute("data-buyer-inspect"));
        switchWorkspaceTab("public");
        renderTenderCatalog();
        await renderSelectedTenderInspector();
      });
    });

    el["buyer-tenders-list"].querySelectorAll("[data-buyer-finalize]").forEach((btn) => {
      btn.addEventListener("click", () =>
        handleFinalizeTender(Number(btn.getAttribute("data-buyer-finalize")))
      );
    });

    el["buyer-tenders-list"].querySelectorAll("[data-buyer-slashall]").forEach((btn) => {
      btn.addEventListener("click", () =>
        handleSlashAllNonRevealers(Number(btn.getAttribute("data-buyer-slashall")))
      );
    });

    el["buyer-tenders-list"].querySelectorAll("[data-buyer-cancel]").forEach((btn) => {
      btn.addEventListener("click", () =>
        openCancelTenderModal(Number(btn.getAttribute("data-buyer-cancel")))
      );
    });
  }

  function renderVendorControlsAndBids() {
    const nowSec = getChainNow();
    const openCommitTenders = state.tenders.filter((t) => {
      const p = computeEffectivePhase(t, nowSec);
      const notSelfBuyer =
        !state.account || t.buyer.toLowerCase() !== state.account.toLowerCase();
      return p === 0 && notSelfBuyer;
    });

    const prevSelected = el["commit-tender-select"].value;
    if (!openCommitTenders.length) {
      el["commit-tender-select"].innerHTML = `<option value="">-- Tidak ada tender fase Commit yang tersedia --</option>`;
      el["commit-required-bond"].textContent = `- ${NATIVE_SYMBOL}`;
    } else {
      el["commit-tender-select"].innerHTML = openCommitTenders
        .map(
          (t) =>
            `<option value="${Number(t.id)}">#${Number(t.id)} — ${escapeHtml(
              t.title
            )} (HPS: ${escapeHtml(formatCmu(t.hps))})</option>`
        )
        .join("");

      if (openCommitTenders.some((t) => String(t.id) === prevSelected)) {
        el["commit-tender-select"].value = prevSelected;
      } else if (
        state.selectedTenderId &&
        openCommitTenders.some((t) => Number(t.id) === state.selectedTenderId)
      ) {
        el["commit-tender-select"].value = String(state.selectedTenderId);
      }
      updateSelectedCommitTenderBond();
    }

    updateCommitPreview();

    if (!state.myParticipations.length) {
      el["vendor-my-bids-list"].innerHTML = `
        <div class="p-6 text-center text-xs text-slate-500">
          Belum ada penawaran yang dikirim dari wallet vendor ini.
        </div>
      `;
      return;
    }

    el["vendor-my-bids-list"].innerHTML = state.myParticipations
      .map(({ tender, bid }) => {
        const tid = Number(tender.id);
        const phase = computeEffectivePhase(tender, nowSec);
        const bondIdx = Number(bid.bondStatus);
        const canRevealNow = phase === 1 && !bid.revealed;
        const canWithdrawNow =
          bondIdx === 1 && (tender.cancelled || (phase >= 2 && bid.revealed));

        return `
          <div class="p-4 flex items-center justify-between gap-3 flex-wrap">
            <div>
              <div class="flex items-center gap-2">
                <span class="font-mono text-xs font-bold text-[#0b6e4f]">#${tid}</span>
                <span class="text-xs font-bold text-slate-900">${escapeHtml(tender.title)}</span>
                <span class="phase-badge ${PHASE_CLASSES[phase]}">${PHASE_LABELS[phase]}</span>
              </div>
              <p class="text-[11px] text-slate-500 mt-1">
                Status Bid: <strong>${bid.revealed ? `Revealed (${formatCmu(bid.revealedAmount)})` : "Masih Tersegel"}</strong>
                &middot; Bond (${escapeHtml(formatCmu(bid.bondDeposited))}): <strong>${BOND_LABELS[bondIdx]}</strong>
              </p>
            </div>
            <div class="flex items-center gap-2">
              ${
                canRevealNow
                  ? `<button type="button" data-prep-reveal="${tid}" class="btn-obsidian px-3 py-1.5 rounded-lg text-xs font-semibold">Isi Form Reveal</button>`
                  : ""
              }
              ${
                canWithdrawNow
                  ? `<button type="button" data-vendor-withdraw="${tid}" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold">Withdraw Refund</button>`
                  : ""
              }
            </div>
          </div>
        `;
      })
      .join("");

    el["vendor-my-bids-list"].querySelectorAll("[data-prep-reveal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tid = Number(btn.getAttribute("data-prep-reveal"));
        el["reveal-tender-id"].value = String(tid);
        loadSavedSecretToRevealInputs(tid, true);
      });
    });

    el["vendor-my-bids-list"].querySelectorAll("[data-vendor-withdraw]").forEach((btn) => {
      btn.addEventListener("click", () =>
        handleWithdrawRefund(Number(btn.getAttribute("data-vendor-withdraw")))
      );
    });
  }

  function renderKybDirectory() {
    el["kyb-vendor-count"].textContent = `${state.vendors.length} Vendor`;

    if (!state.vendors.length) {
      el["kyb-vendors-tbody"].innerHTML = `
        <tr>
          <td colspan="4" class="px-4 py-8 text-center text-slate-400">
            Belum ada vendor terdaftar di kontrak ini.
          </td>
        </tr>
      `;
      return;
    }

    el["kyb-vendors-tbody"].innerHTML = state.vendors
      .map((v) => {
        const badge = v.isActive
          ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">Aktif</span>`
          : `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">Dicabut</span>`;

        const actionBtn = v.isActive
          ? `<button type="button" data-revoke-vendor="${escapeHtml(
              v.vendor
            )}" class="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold transition">Cabut (revokeVendor)</button>`
          : `<button type="button" data-refill-vendor="${escapeHtml(
              v.vendor
            )}" data-refill-name="${escapeHtml(
              v.companyName
            )}" class="px-2.5 py-1 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-[11px] font-semibold transition">Aktifkan Ulang</button>`;

        return `
          <tr class="hover:bg-slate-50">
            <td class="px-4 py-3 font-semibold text-slate-900">${escapeHtml(v.companyName)}</td>
            <td class="px-4 py-3 font-mono text-slate-600">${escapeHtml(v.vendor)}</td>
            <td class="px-4 py-3">${badge}</td>
            <td class="px-4 py-3 text-right">${actionBtn}</td>
          </tr>
        `;
      })
      .join("");

    el["kyb-vendors-tbody"].querySelectorAll("[data-revoke-vendor]").forEach((btn) => {
      btn.addEventListener("click", () =>
        handleRevokeVendor(btn.getAttribute("data-revoke-vendor"))
      );
    });

    el["kyb-vendors-tbody"].querySelectorAll("[data-refill-vendor]").forEach((btn) => {
      btn.addEventListener("click", () => {
        el["kyb-vendor-address"].value = btn.getAttribute("data-refill-vendor") || "";
        el["kyb-company-name"].value = btn.getAttribute("data-refill-name") || "";
        el["kyb-vendor-address"].focus();
      });
    });
  }

  // =========================================================================
  // AUDIT TRAIL (SAFE BLOCK RANGE QUERYING)
  // =========================================================================
  const AUDIT_EVENTS = new Map([
      { name: "TenderCreated", badge: "bg-[#e6f4ee] text-[#08563d]" },
      { name: "BidCommitted", badge: "bg-blue-100 text-blue-800" },
      { name: "BidRevealed", badge: "bg-amber-100 text-amber-800" },
      { name: "TenderFinalized", badge: "bg-emerald-100 text-emerald-800" },
      { name: "NonRevealerSlashed", badge: "bg-rose-100 text-rose-800" },
      { name: "RefundWithdrawn", badge: "bg-teal-100 text-teal-800" },
      { name: "TenderMetadataUpdated", badge: "bg-cyan-100 text-cyan-800" },
      { name: "TenderCancelled", badge: "bg-red-100 text-red-800" },
      { name: "VendorRegistered", badge: "bg-amber-100 text-amber-800" },
      { name: "VendorRevoked", badge: "bg-slate-200 text-slate-800" },
      { name: "RoleGranted", badge: "bg-slate-100 text-slate-700" },
      { name: "RoleRevoked", badge: "bg-slate-200 text-slate-700" },
  ].map((spec) => [spec.name, spec]));

  function refreshAuditTrail() {
    const { contractRead, readProvider, syncGeneration } = state;
    if (!state.contractVerified || !contractRead) return;
    if (state.auditRefresh?.generation === syncGeneration) return state.auditRefresh.promise;

    const key = JSON.stringify([state.targetChainId, state.contractAddress.toLowerCase(), state.customRpcUrl]);
    if (state.auditCursor && state.auditCursor.key !== key) {
      state.auditCursor = null;
      state.auditLogs = [];
      renderAuditLogsTable();
    }

    const request = { generation: syncGeneration };
    const cursor = state.auditCursor;
    request.promise = (async () => {
      const latest = await readProvider.getBlock("latest");
      if (!latest || latest.hash === cursor?.hash || syncGeneration !== state.syncGeneration) return;

      const deployBlock = state.contractAddress === state.artifactAddress ? state.artifactDeployBlock : 0;
      const start = deployBlock > 0 && deployBlock <= latest.number
        ? deployBlock
        : Math.max(0, latest.number - 5000);
      // Re-read the last six blocks to replace logs after short reorganizations.
      const incremental = cursor && latest.number >= cursor.number;
      const from = incremental ? Math.max(start, cursor.number - 5) : start;
      const rows = new Map();
      if (incremental) {
        for (const row of state.auditLogs) {
          if (row.ev.blockNumber < from) rows.set(auditLogKey(row.ev), row);
        }
      }

      const topics = Array.from(AUDIT_EVENTS.keys()).filter((name) => contractRead.interface.hasEvent(name));
      for (let block = from; block <= latest.number && topics.length; block += 1000) {
        const logs = await contractRead.queryFilter([topics], block, Math.min(block + 999, latest.number));
        if (syncGeneration !== state.syncGeneration) return;
        for (const ev of logs) {
          const spec = AUDIT_EVENTS.get(ev.eventName);
          if (spec) rows.set(auditLogKey(ev), { spec, ev });
        }
      }

      state.auditCursor = { key, number: latest.number, hash: latest.hash };
      state.auditLogs = Array.from(rows.values()).sort((a, b) =>
        b.ev.blockNumber - a.ev.blockNumber || b.ev.index - a.ev.index
      );
      renderAuditLogsTable();
    })().catch(() => {
      // Keep the last successful rows and retry the same range on the next refresh.
    }).finally(() => {
      if (state.auditRefresh === request) state.auditRefresh = null;
    });
    state.auditRefresh = request;
    return request.promise;
  }

  function auditLogKey(ev) {
    return `${ev.transactionHash}:${ev.index}`;
  }

  function resolveRoleName(roleBytes) {
    if (roleBytes === ROLE_HASHES.DEFAULT_ADMIN_ROLE) return "DEFAULT_ADMIN_ROLE";
    if (roleBytes === ROLE_HASHES.VENDOR_REGISTRAR_ROLE) return "VENDOR_REGISTRAR_ROLE";
    if (roleBytes === ROLE_HASHES.BUYER_ROLE) return "BUYER_ROLE";
    if (roleBytes === ROLE_HASHES.VENDOR_ROLE) return "VENDOR_ROLE";
    return shortAddr(roleBytes);
  }

  function summarizeAuditEvent(name, args) {
    switch (name) {
      case "TenderCreated":
        return {
          tid: `#${args.tenderId}`,
          actor: args.buyer,
          detail: `${args.title} | HPS: ${formatCmu(args.hps)} | Bond: ${formatCmu(args.bidBond)}`,
        };
      case "BidCommitted":
        return {
          tid: `#${args.tenderId}`,
          actor: args.vendor,
          detail: `Commit #${args.bidOrder} | Hash: ${shortAddr(args.commitmentHash)} | Bond: ${formatCmu(args.bondDeposited)}`,
        };
      case "BidRevealed":
        return {
          tid: `#${args.tenderId}`,
          actor: args.vendor,
          detail: `Reveal Harga: ${formatCmu(args.bidAmount)} ${args.isCurrentLowest ? "★ Terendah" : ""}`,
        };
      case "TenderFinalized":
        return {
          tid: `#${args.tenderId}`,
          actor: args.winningVendor,
          detail:
            args.winningVendor === ethers.ZeroAddress
              ? "Ditutup tanpa pemenang valid"
              : `Pemenang: ${shortAddr(args.winningVendor)} (${formatCmu(args.winningBid)})`,
        };
      case "NonRevealerSlashed":
        return {
          tid: `#${args.tenderId}`,
          actor: args.vendor,
          detail: `Slashed ${formatCmu(args.slashedAmount)} ke Buyer ${shortAddr(args.buyerRecipient)}`,
        };
      case "RefundWithdrawn":
        return {
          tid: `#${args.tenderId}`,
          actor: args.vendor,
          detail: `Refund Bid Bond: ${formatCmu(args.refundedAmount)}`,
        };
      case "TenderMetadataUpdated":
        return {
          tid: `#${args.tenderId}`,
          actor: args.buyer,
          detail: `Metadata diperbarui: ${args.title}`,
        };
      case "TenderCancelled":
        return {
          tid: `#${args.tenderId}`,
          actor: args.buyer,
          detail: `Dibatalkan: ${args.reason}`,
        };
      case "VendorRegistered":
        return {
          tid: "-",
          actor: args.vendor,
          detail: `KYB Terdaftar: ${args.companyName} (oleh ${shortAddr(args.registrar)})`,
        };
      case "VendorRevoked":
        return {
          tid: "-",
          actor: args.vendor,
          detail: `Akses Vendor Dicabut oleh ${shortAddr(args.registrar)}`,
        };
      case "RoleGranted":
        return {
          tid: "-",
          actor: args.account,
          detail: `Role Diberikan: ${resolveRoleName(args.role)} (oleh ${shortAddr(args.sender)})`,
        };
      case "RoleRevoked":
        return {
          tid: "-",
          actor: args.account,
          detail: `Role Dicabut: ${resolveRoleName(args.role)} (oleh ${shortAddr(args.sender)})`,
        };
      default:
        return { tid: "-", actor: "-", detail: "-" };
    }
  }

  function renderAuditLogsTable() {
    const evFilter = el["filter-audit-event"].value;
    const tidFilter = (el["filter-audit-tender"].value || "").trim();

    const filtered = state.auditLogs.filter(({ spec, ev }) => {
      if (evFilter !== "ALL" && spec.name !== evFilter) return false;
      if (tidFilter) {
        const argTid = ev.args?.tenderId ? String(ev.args.tenderId) : "";
        if (argTid !== tidFilter) return false;
      }
      return true;
    });

    if (!filtered.length) {
      el["audit-trail-tbody"].innerHTML = `
        <tr>
          <td colspan="6" class="px-4 py-8 text-center text-slate-400">
            Belum ada event on-chain yang sesuai filter.
          </td>
        </tr>
      `;
      return;
    }

    el["audit-trail-tbody"].innerHTML = filtered
      .map(({ spec, ev }) => {
        const { tid, actor, detail } = summarizeAuditEvent(spec.name, ev.args || {});
        const txHash = ev.transactionHash || "";
        return `
          <tr class="hover:bg-slate-50">
            <td class="px-4 py-3 font-mono text-slate-600">#${ev.blockNumber}</td>
            <td class="px-4 py-3">
              <span class="px-2 py-0.5 rounded text-[10px] font-bold ${spec.badge}">
                ${escapeHtml(spec.name)}
              </span>
            </td>
            <td class="px-4 py-3 font-mono font-bold text-slate-800">${escapeHtml(tid)}</td>
            <td class="px-4 py-3 font-mono text-slate-600" title="${escapeHtml(actor)}">
              ${escapeHtml(shortAddr(actor))}
            </td>
            <td class="px-4 py-3 text-slate-700 max-w-md truncate" title="${escapeHtml(detail)}">
              ${escapeHtml(detail)}
            </td>
            <td class="px-4 py-3 font-mono">
              <button
                type="button"
                data-copy-tx="${escapeHtml(txHash)}"
                class="text-[#0b6e4f] hover:underline"
                title="Salin Transaction Hash"
              >
                ${escapeHtml(shortAddr(txHash))} &#128203;
              </button>
            </td>
          </tr>
        `;
      })
      .join("");

    el["audit-trail-tbody"].querySelectorAll("[data-copy-tx]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const hash = btn.getAttribute("data-copy-tx") || "";
        if (!hash) return;
        await navigator.clipboard.writeText(hash);
        showToast("Tx Hash Disalin", hash, "info");
      });
    });
  }

  // =========================================================================
  // IPFS / OFFLINE SHA-256 CID UPLOAD & DOCUMENT VERIFICATION MODAL
  // =========================================================================
  async function computeFileSha256Hex(file) {
    const buffer = await file.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  async function processDocumentUpload(fileInputEl, cidInputEl, label) {
    const file = fileInputEl.files && fileInputEl.files[0];
    if (!file) {
      showToast("Pilih File PDF", `Pilih dokumen PDF ${label} terlebih dahulu.`, "warning");
      return;
    }

    if (state.offlineCidMode) {
      const hex = await computeFileSha256Hex(file);
      const offlineCid = `bafybeisha256${hex.slice(0, 44)}`;
      cidInputEl.value = offlineCid;
      showToast(
        "Offline CID (SHA-256) Dibuat",
        `${label} menghasilkan CID deterministik: ${offlineCid}`,
        "success"
      );
      return;
    }

    if (!state.pinataJwt) {
      el["modal-settings"].classList.remove("hidden");
      showToast(
        "Pinata JWT Kosong",
        "Masukkan Pinata JWT di Pengaturan atau aktifkan Mode Offline CID (SHA-256).",
        "warning"
      );
      return;
    }

    try {
      showToast("Mengunggah ke IPFS...", `Mengirim ${file.name} ke Pinata...`, "info");
      const formData = new FormData();
      formData.append("file", file);
      formData.append(
        "pinataMetadata",
        JSON.stringify({ name: `VeriBid-${label}-${Date.now()}-${file.name}` })
      );

      const resp = await fetch(PINATA_PIN_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${state.pinataJwt}` },
        body: formData,
      });

      if (!resp.ok) {
        const errBody = await resp.text();
        throw new Error(`Pinata HTTP ${resp.status}: ${errBody}`);
      }

      const json = await resp.json();
      cidInputEl.value = json.IpfsHash;
      showToast("Berhasil Diunggah ke IPFS", `CID: ${json.IpfsHash}`, "success");
    } catch (err) {
      showToast("Gagal Unggah IPFS", err.message || String(err), "error");
    }
  }

  function openDocumentInspectorModal(title, rawCid) {
    const clean = sanitizeCid(rawCid);
    state.activeDocCid = clean;

    el["doc-modal-title"].textContent = title;
    el["doc-modal-cid"].textContent = clean || "(CID tidak valid)";
    el["doc-verify-file"].value = "";
    el["doc-verify-result"].className = "text-[11px] text-slate-500";
    el["doc-verify-result"].textContent =
      "Pilih salinan file PDF lokal untuk membuktikan dokumen belum direvisi sejak dikunci on-chain.";

    const isOfflineShaCid = clean.startsWith("bafybeisha256") || clean.startsWith("bafybeidemo");
    if (clean && !isOfflineShaCid) {
      el["doc-modal-gateway-box"].classList.remove("hidden");
      el["doc-modal-gateway-link"].href = `${IPFS_GATEWAY_BASE}${clean}`;
    } else {
      el["doc-modal-gateway-box"].classList.add("hidden");
    }

    el["modal-document"].classList.remove("hidden");
  }

  async function verifyLocalPdfAgainstActiveCid() {
    const file = el["doc-verify-file"].files && el["doc-verify-file"].files[0];
    if (!file || !state.activeDocCid) return;

    const shaHex = await computeFileSha256Hex(file);
    const expectedOffline = `bafybeisha256${shaHex.slice(0, 44)}`;
    const legacyOffline = `bafybeidemo${shaHex.slice(0, 44)}`;

    if (state.activeDocCid === expectedOffline || state.activeDocCid === legacyOffline) {
      el["doc-verify-result"].className =
        "text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-2.5";
      el["doc-verify-result"].textContent = `COCOK: Prefix SHA-256 PDF sesuai dengan referensi Offline CID (${state.activeDocCid}).`;
    } else if (
      state.activeDocCid.startsWith("bafybeisha256") ||
      state.activeDocCid.startsWith("bafybeidemo")
    ) {
      el["doc-verify-result"].className =
        "text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2.5";
      el["doc-verify-result"].textContent = `TIDAK COCOK: File PDF ini berbeda dari dokumen yang tercatat di blockchain!`;
    } else {
      el["doc-verify-result"].className =
        "text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-2.5 font-mono break-all";
      el["doc-verify-result"].textContent = `SHA-256 Lokal: 0x${shaHex} (Unduh file dari IPFS Gateway di atas untuk membandingkan isi dokumen).`;
    }
  }

  // =========================================================================
  // WRITE TRANSACTION GUARD & HANDLERS (5 AUCTION STAGES)
  // =========================================================================
  async function ensureWriteReady() {
    if (!state.account || !state.signer || !state.browserProvider) {
      showToast("Wallet Belum Terhubung", "Klik Connect MetaMask di kanan atas terlebih dahulu.", "warning");
      return false;
    }
    if (state.chainId !== state.targetChainId) {
      showToast(
        `Jaringan Belum di CointMU (${state.targetChainId})`,
        `Silakan pindah ke ${state.targetNetworkName} (Chain ID ${state.targetChainId}).`,
        "warning"
      );
      await switchOrAddCointmuNetwork();
      return false;
    }
    if (!state.contractAddress || !ethers.isAddress(state.contractAddress)) {
      showToast("Alamat Kontrak Kosong", "Deploy smart contract terlebih dahulu.", "error");
      return false;
    }

    // Re-check getCode right before sending transaction to prevent raw missing revert data
    try {
      const code = await state.browserProvider.getCode(state.contractAddress);
      if (!code || code === "0x" || code === "0x0") {
        showToast(
          "Kontrak Tidak Ditemukan",
          `Tidak ada kode kontrak pada ${shortAddr(state.contractAddress)} di jaringan CointMU aktif.`,
          "error"
        );
        return false;
      }
    } catch (err) {
      showToast("Koneksi RPC Bermasalah", decodeContractError(err), "error");
      return false;
    }

    if (!state.contractWrite) {
      state.contractWrite = new ethers.Contract(state.contractAddress, state.abi, state.signer);
    }
    return true;
  }

  // --- Stage 1A: Admin grantRole / revokeRole ---
  async function handleAdminRoleMutation(mode) {
    if (!(await ensureWriteReady())) return;

    const roleKey = el["admin-role-select"].value;
    const roleBytes = ROLE_HASHES[roleKey];
    const targetAddr = el["admin-target-address"].value.trim();

    if (!ethers.isAddress(targetAddr)) {
      showToast("Alamat Tidak Valid", "Masukkan alamat wallet 0x... yang valid.", "error");
      return;
    }

    try {
      const tx =
        mode === "grant"
          ? await state.contractWrite.grantRole(roleBytes, targetAddr)
          : await state.contractWrite.revokeRole(roleBytes, targetAddr);

      showToast(
        "Transaksi RBAC Dikirim",
        `Menunggu konfirmasi ${mode === "grant" ? "grantRole" : "revokeRole"} (${shortAddr(tx.hash)})...`,
        "info"
      );
      await tx.wait();
      showToast(
        "Role Berhasil Diperbarui",
        `${roleKey} telah ${mode === "grant" ? "diberikan ke" : "dicabut dari"} ${shortAddr(targetAddr)}.`,
        "success"
      );
      await syncFullApplicationState();
    } catch (err) {
      showToast("Gagal Mengubah Role", decodeContractError(err), "error");
    }
  }

  async function handleInspectWalletRoles() {
    const addr = el["admin-inspect-address"].value.trim();
    if (!ethers.isAddress(addr)) {
      showToast("Alamat Tidak Valid", "Masukkan alamat wallet 0x... yang benar.", "warning");
      return;
    }
    if (!state.contractVerified || !state.contractRead) {
      showToast("Kontrak Belum Terhubung", "Pastikan kontrak sudah di-deploy di CointMU Devnet.", "warning");
      return;
    }

    try {
      const [isAdmin, isRegistrar, isBuyer, isVendor] =
        await state.contractRead.getUserRoles(addr);
      const vp = await state.contractRead.getVendorProfile(addr);

      const pill = (ok, label) =>
        `<span class="px-2.5 py-1 rounded-full text-[11px] font-bold ${
          ok
            ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
            : "bg-slate-100 text-slate-400 border border-slate-200"
        }">${ok ? "✓" : "✕"} ${label}</span>`;

      el["admin-inspect-result"].innerHTML = `
        <div class="space-y-2.5">
          <div class="font-mono text-xs text-slate-800 font-semibold break-all">${escapeHtml(addr)}</div>
          <div class="flex flex-wrap gap-1.5">
            ${pill(isAdmin, "DEFAULT_ADMIN_ROLE")}
            ${pill(isRegistrar, "VENDOR_REGISTRAR_ROLE")}
            ${pill(isBuyer, "BUYER_ROLE")}
            ${pill(isVendor, "VENDOR_ROLE")}
          </div>
          ${
            vp && vp.companyName
              ? `<p class="text-xs text-slate-600 pt-1">Entitas KYB: <strong>${escapeHtml(vp.companyName)}</strong></p>`
              : ""
          }
        </div>
      `;
    } catch (err) {
      showToast("Gagal Membaca Role", decodeContractError(err), "error");
    }
  }

  // --- Stage 1B: KYB Registrar registerVendor / revokeVendor ---
  async function handleRegisterVendor(e) {
    e.preventDefault();
    if (!(await ensureWriteReady())) return;

    const vendorAddr = el["kyb-vendor-address"].value.trim();
    const companyName = el["kyb-company-name"].value.trim();

    if (!ethers.isAddress(vendorAddr)) {
      showToast("Alamat Vendor Tidak Valid", "Masukkan alamat wallet 0x... yang valid.", "error");
      return;
    }
    if (!companyName) {
      showToast("Nama Perusahaan Kosong", "Isi nama resmi perusahaan vendor.", "warning");
      return;
    }

    try {
      const tx = await state.contractWrite.registerVendor(vendorAddr, companyName);
      showToast("Mendaftarkan Vendor KYB...", `Tx: ${shortAddr(tx.hash)}`, "info");
      await tx.wait();
      showToast(
        "Vendor Berhasil Terdaftar",
        `${companyName} (${shortAddr(vendorAddr)}) kini memiliki VENDOR_ROLE.`,
        "success"
      );
      el["form-register-vendor"].reset();
      await syncFullApplicationState();
    } catch (err) {
      showToast("Registrasi Vendor Ditolak", decodeContractError(err), "error");
    }
  }

  async function handleRevokeVendor(vendorAddr) {
    if (!(await ensureWriteReady())) return;
    try {
      const tx = await state.contractWrite.revokeVendor(vendorAddr);
      showToast("Mencabut Hak Vendor...", `Tx: ${shortAddr(tx.hash)}`, "info");
      await tx.wait();
      showToast("Vendor Dicabut", `VENDOR_ROLE untuk ${shortAddr(vendorAddr)} telah dicabut.`, "success");
      await syncFullApplicationState();
    } catch (err) {
      showToast("Gagal Mencabut Vendor", decodeContractError(err), "error");
    }
  }

  // --- Stage 2: Enterprise Buyer createTender & cancelTender ---
  async function handleCreateTender(e) {
    e.preventDefault();
    if (!(await ensureWriteReady())) return;

    const title = el["buyer-tender-title"].value.trim();
    const desc = el["buyer-tender-desc"].value.trim();
    const hpsStr = el["buyer-tender-hps"].value.trim();
    const bondStr = el["buyer-tender-bond"].value.trim();
    const commitDur = Number(el["buyer-commit-dur"].value);
    const revealDur = Number(el["buyer-reveal-dur"].value);
    const rksCid = el["buyer-rks-cid"].value.trim();

    if (!rksCid) {
      showToast("CID RKS Kosong", "Unggah/proses PDF RKS terlebih dahulu.", "warning");
      return;
    }

    try {
      const tx = await state.contractWrite.createTender(
        title,
        desc,
        ethers.parseEther(hpsStr),
        ethers.parseEther(bondStr),
        commitDur,
        revealDur,
        rksCid
      );
      showToast("Menerbitkan Tender...", `Tx: ${shortAddr(tx.hash)}`, "info");
      await tx.wait();
      showToast("Tender Berhasil Diterbitkan", title, "success");

      el["form-create-tender"].reset();
      el["buyer-tender-hps"].value = "100";
      el["buyer-tender-bond"].value = "5";
      el["buyer-commit-dur"].value = "180";
      el["buyer-reveal-dur"].value = "180";

      await syncFullApplicationState();
    } catch (err) {
      showToast("Gagal Membuat Tender", decodeContractError(err), "error");
    }
  }

  function openCancelTenderModal(tenderId) {
    el["cancel-modal-tender-id"].value = String(tenderId);
    el["cancel-modal-reason"].value = "";
    el["modal-cancel-tender"].classList.remove("hidden");
  }

  async function handleConfirmCancelTender(e) {
    e.preventDefault();
    if (!(await ensureWriteReady())) return;

    const tid = Number(el["cancel-modal-tender-id"].value);
    const reason = el["cancel-modal-reason"].value.trim();
    if (!tid || !reason) return;

    try {
      const tx = await state.contractWrite.cancelTender(tid, reason);
      el["modal-cancel-tender"].classList.add("hidden");
      showToast("Membatalkan Tender...", `Tx: ${shortAddr(tx.hash)}`, "info");
      await tx.wait();
      showToast("Tender Dibatalkan", `Tender #${tid} telah dibatalkan.`, "warning");
      await syncFullApplicationState();
    } catch (err) {
      showToast("Gagal Membatalkan Tender", decodeContractError(err), "error");
    }
  }

  // --- Stage 3: Registered Vendor commitBid + Auto-Download JSON Receipt ---
  function buildCurrentCommitReceiptPayload(txHash = null) {
    const tid = Number(el["commit-tender-select"].value);
    const amountStr = el["commit-bid-amount"].value.trim();
    const rawSalt = el["commit-secret-salt"].value.trim();
    const proposalCid = el["commit-proposal-cid"].value.trim();

    if (!state.account || !tid) return null;
    const computed = computeBidHash(tid, state.account, amountStr, rawSalt);
    if (!computed) return null;

    const tender = state.tenders.find((t) => Number(t.id) === tid);

    return {
      protocol: "VeriBid-CointMU-v2",
      chainId: state.chainId || state.targetChainId,
      contractAddress: state.contractAddress,
      tenderId: tid,
      tenderTitle: tender ? tender.title : `Tender #${tid}`,
      vendorAddress: state.account,
      bidAmountCMU: amountStr,
      bidAmountWei: computed.bidWei.toString(),
      secretSaltBytes32: computed.saltBytes32,
      commitmentHash: computed.hash,
      proposalCid,
      txHash,
      exportedAt: new Date().toISOString(),
    };
  }

  async function handleCommitBid(e) {
    e.preventDefault();
    if (!(await ensureWriteReady())) return;

    const tid = Number(el["commit-tender-select"].value);
    const tender = state.tenders.find((t) => Number(t.id) === tid);
    if (!tender) {
      showToast("Pilih Tender", "Pilih paket tender fase Commit terlebih dahulu.", "warning");
      return;
    }

    const draftReceipt = buildCurrentCommitReceiptPayload(null);
    if (!draftReceipt) {
      showToast(
        "Data Penawaran Belum Lengkap",
        "Masukkan harga penawaran valid dan generate 32-byte Secret Salt.",
        "warning"
      );
      return;
    }

    // Save locally BEFORE broadcasting transaction so secret is safe even on browser crash
    saveBidSecretLocally(tid, draftReceipt);

    try {
      const tx = await state.contractWrite.commitBid(
        tid,
        draftReceipt.commitmentHash,
        draftReceipt.proposalCid,
        { value: tender.bidBond }
      );
      showToast(
        "Mengirim Sealed Commit...",
        `Menyetor Bid Bond ${formatCmu(tender.bidBond)} (${shortAddr(tx.hash)})`,
        "info"
      );
      await tx.wait();

      const finalReceipt = { ...draftReceipt, txHash: tx.hash };
      saveBidSecretLocally(tid, finalReceipt);
      downloadBidReceiptJson(finalReceipt);

      showToast(
        "Sealed Bid Tersimpan & Bukti JSON Terunduh!",
        `Hash ${shortAddr(finalReceipt.commitmentHash)} tercatat on-chain. Simpan file JSON untuk tahap Reveal.`,
        "success"
      );

      state.selectedTenderId = tid;
      await syncFullApplicationState();
    } catch (err) {
      showToast("Commit Bid Gagal", decodeContractError(err), "error");
    }
  }

  // --- Stage 4: Registered Vendor revealBid ---
  async function handleRevealBid(e) {
    e.preventDefault();
    if (!(await ensureWriteReady())) return;

    const tid = Number(el["reveal-tender-id"].value);
    const amountStr = el["reveal-bid-amount"].value.trim();
    const rawSalt = el["reveal-secret-salt"].value.trim();

    const saltBytes32 = normalizeSaltBytes32(rawSalt);
    if (!tid || !amountStr || !saltBytes32) {
      showToast("Input Reveal Belum Lengkap", "Impor file bukti JSON atau lengkapi harga & salt.", "warning");
      return;
    }

    try {
      const bidWei = ethers.parseEther(amountStr);
      const tx = await state.contractWrite.revealBid(tid, bidWei, saltBytes32);
      showToast("Membuka Penawaran (Reveal)...", `Tx: ${shortAddr(tx.hash)}`, "info");
      await tx.wait();
      showToast(
        "Reveal Penawaran Berhasil!",
        `Harga ${amountStr} ${NATIVE_SYMBOL} terverifikasi cocok dengan hash komitmen.`,
        "success"
      );
      state.selectedTenderId = tid;
      await syncFullApplicationState();
    } catch (err) {
      showToast("Reveal Ditolak Smart Contract", decodeContractError(err), "error");
    }
  }

  // --- Stage 5: Finalization, Slashing & Pull-over-Push Refund ---
  async function handleFinalizeTender(tenderId) {
    if (!(await ensureWriteReady())) return;
    try {
      const tx = await state.contractWrite.finalizeTender(tenderId);
      showToast("Memfinalisasi Tender...", `Tx: ${shortAddr(tx.hash)}`, "info");
      await tx.wait();
      showToast("Tender Resmi Difinalisasi", `Pemenang Tender #${tenderId} telah ditetapkan.`, "success");
      await syncFullApplicationState();
    } catch (err) {
      showToast("Gagal Finalisasi", decodeContractError(err), "error");
    }
  }

  async function handleSlashNonRevealer(tenderId, vendorAddr) {
    if (!(await ensureWriteReady())) return;
    try {
      const tx = await state.contractWrite.slashNonRevealer(tenderId, vendorAddr);
      showToast("Men-slash Non-Revealer...", `Vendor: ${shortAddr(vendorAddr)}`, "info");
      await tx.wait();
      showToast("Slashing Berhasil", `Bid Bond ${shortAddr(vendorAddr)} disita ke Buyer.`, "success");
      await syncFullApplicationState();
    } catch (err) {
      showToast("Gagal Slashing", decodeContractError(err), "error");
    }
  }

  async function handleSlashAllNonRevealers(tenderId) {
    if (!(await ensureWriteReady())) return;
    try {
      const tx = await state.contractWrite.slashAllNonRevealers(tenderId);
      showToast("Men-slash Seluruh Non-Revealer...", `Tx: ${shortAddr(tx.hash)}`, "info");
      await tx.wait();
      showToast("Batch Slashing Berhasil", `Seluruh Bid Bond vendor mangkir pada Tender #${tenderId} telah disita.`, "success");
      await syncFullApplicationState();
    } catch (err) {
      showToast("Gagal Batch Slashing", decodeContractError(err), "error");
    }
  }

  async function handleWithdrawRefund(tenderId) {
    if (!(await ensureWriteReady())) return;
    try {
      const tx = await state.contractWrite.withdrawRefund(tenderId);
      showToast("Menarik Refund Bid Bond...", `Tx: ${shortAddr(tx.hash)}`, "info");
      await tx.wait();
      showToast(
        "Bid Bond Dikembalikan!",
        `Refund 100% Bid Bond Tender #${tenderId} telah masuk ke wallet Anda.`,
        "success"
      );
      await syncFullApplicationState();
    } catch (err) {
      showToast("Gagal Menarik Refund", decodeContractError(err), "error");
    }
  }

  // =========================================================================
  // INTERACTIVE HASH CALCULATORS & TIMERS
  // =========================================================================
  function updateSelectedCommitTenderBond() {
    const tid = Number(el["commit-tender-select"].value);
    const tender = state.tenders.find((t) => Number(t.id) === tid);
    el["commit-required-bond"].textContent = tender
      ? formatCmu(tender.bidBond)
      : `- ${NATIVE_SYMBOL}`;
  }

  function updateCommitPreview() {
    const tid = Number(el["commit-tender-select"].value);
    const amount = el["commit-bid-amount"].value.trim();
    const salt = el["commit-secret-salt"].value.trim();
    const vendor = state.account || "";

    const res = computeBidHash(tid, vendor, amount, salt);
    el["commit-hash-preview"].textContent = res ? res.hash : "-";
  }

  async function refreshRevealPrecheck() {
    const box = el["reveal-precheck-box"];
    const tid = Number(el["reveal-tender-id"].value);
    const amount = el["reveal-bid-amount"].value.trim();
    const salt = el["reveal-secret-salt"].value.trim();

    if (!tid || !state.account || !amount || !salt) {
      box.className =
        "bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[11px] text-slate-600";
      box.textContent =
        "Impor file JSON bukti penawaran atau masukkan data untuk memvalidasi hash sebelum Reveal.";
      return;
    }

    const computed = computeBidHash(tid, state.account, amount, salt);
    if (!computed || !state.contractVerified || !state.contractRead) return;

    try {
      const onChainBid = await state.contractRead.getBid(tid, state.account);
      if (!onChainBid.committed) {
        box.className =
          "bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-[11px] text-amber-800 font-semibold";
        box.textContent = `Wallet aktif (${shortAddr(state.account)}) belum tercatat melakukan Commit pada Tender #${tid}.`;
      } else if (onChainBid.commitmentHash.toLowerCase() === computed.hash.toLowerCase()) {
        box.className =
          "bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-[11px] text-emerald-800 font-semibold";
        box.textContent = `✓ Hash cocok 100% dengan komitmen on-chain (${shortAddr(computed.hash)}). Siap di-reveal!`;
      } else {
        box.className =
          "bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 text-[11px] text-rose-800 font-semibold";
        box.textContent = `✕ Hash TIDAK cocok dengan komitmen on-chain! Periksa kembali harga & Secret Salt.`;
      }
    } catch {
      // Ignore if tenderId does not exist yet
    }
  }

  async function refreshAuditorVerifier() {
    const tid = Number(el["audit-tender-id"].value);
    const amount = el["audit-bid-amount"].value.trim();
    const vendor = el["audit-vendor-address"].value.trim();
    const salt = el["audit-secret-salt"].value.trim();

    const computed = computeBidHash(tid, vendor, amount, salt);
    el["audit-computed-hash"].textContent = computed ? computed.hash : "-";

    const badge = el["audit-match-badge"];
    el["audit-onchain-hash"].textContent = "-";
    badge.classList.add("hidden");

    if (!state.contractVerified || !state.contractRead || !tid || !ethers.isAddress(vendor)) {
      return;
    }

    try {
      const bid = await state.contractRead.getBid(tid, vendor);
      if (!bid.committed) {
        el["audit-onchain-hash"].textContent = "(Vendor ini belum commit pada tender tersebut)";
        return;
      }

      el["audit-onchain-hash"].textContent = bid.commitmentHash;
      if (computed) {
        const matched = bid.commitmentHash.toLowerCase() === computed.hash.toLowerCase();
        badge.classList.remove("hidden");
        badge.innerHTML = matched
          ? `<span class="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">✓ TERVERIFIKASI COCOK DENGAN KOMITMEN ON-CHAIN</span>`
          : `<span class="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-bold bg-rose-100 text-rose-800 border border-rose-300">✕ TIDAK COCOK DENGAN KOMITMEN ON-CHAIN</span>`;
      }
    } catch {
      el["audit-onchain-hash"].textContent = "(Tender ID belum ditemukan)";
    }
  }

  function loadSavedSecretToRevealInputs(tenderId, notifyIfMissing = true) {
    const saved = loadBidSecretLocally(tenderId);
    if (!saved) {
      if (notifyIfMissing) {
        showToast(
          "Cadangan Lokal Tidak Ditemukan",
          "Gunakan tombol 'Impor Bukti JSON' untuk memuat file bukti penawaran yang terunduh saat Commit.",
          "warning"
        );
      }
      return;
    }

    el["reveal-tender-id"].value = String(saved.tenderId);
    el["reveal-bid-amount"].value = saved.bidAmountCMU || "";
    el["reveal-secret-salt"].value = saved.secretSaltBytes32 || "";
    refreshRevealPrecheck();
    showToast("Bukti Penawaran Dimuat", `Data Tender #${saved.tenderId} siap untuk Reveal.`, "info");
  }

  async function handleImportJsonFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw);

      if (!parsed.tenderId || !parsed.bidAmountCMU || !parsed.secretSaltBytes32) {
        throw new Error("Format file JSON bukti penawaran tidak lengkap.");
      }

      el["reveal-tender-id"].value = String(parsed.tenderId);
      el["reveal-bid-amount"].value = String(parsed.bidAmountCMU);
      el["reveal-secret-salt"].value = String(parsed.secretSaltBytes32);
      await refreshRevealPrecheck();

      showToast(
        "File Bukti JSON Berhasil Diimpor",
        `Tender #${parsed.tenderId} — Harga & Secret Salt telah dimuat.`,
        "success"
      );
    } catch (err) {
      showToast("Gagal Membaca JSON", err.message || "File JSON tidak valid.", "error");
    } finally {
      e.target.value = "";
    }
  }

  function startCountdownTicker() {
    if (state.countdownIntervalId) clearInterval(state.countdownIntervalId);

    state.countdownIntervalId = setInterval(() => {
      if (!state.tenders.length) return;
      const nowSec = getChainNow();

      for (const t of state.tenders) {
        const tid = Number(t.id);
        const phase = computeEffectivePhase(t, nowSec);
        const badgeEl = document.querySelector(`[data-card-phase="${tid}"]`);
        const timerEl = document.querySelector(`[data-card-timer="${tid}"]`);

        if (badgeEl) {
          badgeEl.textContent = PHASE_LABELS[phase];
          badgeEl.className = `phase-badge ${PHASE_CLASSES[phase]}`;
        }
        if (timerEl) {
          const deadline = phase === 0 ? t.commitDeadline : phase === 1 ? t.revealDeadline : 0;
          timerEl.textContent =
            phase <= 1 ? formatCountdown(deadline, nowSec) : PHASE_LABELS[phase];
        }

        if (tid === state.selectedTenderId && !el["tender-inspector"].classList.contains("hidden")) {
          updateInspectorHeaderAndTimeline(t, phase, nowSec);
          updateTenderEditAccess(t, phase);
        }
      }
    }, 1000);
  }

  // =========================================================================
  // EVENT BINDINGS & APPLICATION BOOTSTRAP
  // =========================================================================
  function bindUiEvents() {
    el["btn-insp-edit"].addEventListener("click", openTenderEditor);
    el["btn-cancel-tender-edit"].addEventListener("click", closeTenderEditor);
    el["form-tender-edit"].addEventListener("submit", handleTenderEdit);
    el["btn-connect-wallet"].addEventListener("click", connectMetaMask);
    el["btn-switch-network"].addEventListener("click", async () => {
      await switchOrAddCointmuNetwork();
      await syncFullApplicationState({ autoSwitchRoleTab: true });
    });
    el["btn-refresh-all"].addEventListener("click", () => syncFullApplicationState());
    el["btn-status-retry"].addEventListener("click", () => syncFullApplicationState());

    // Workspace Tabs
    el["workspace-tabs"].querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchWorkspaceTab(btn.getAttribute("data-tab")));
    });

    // Settings Modal
    const openSettings = () => {
      syncSettingsFormUI();
      el["modal-settings"].classList.remove("hidden");
    };
    const closeSettings = () => el["modal-settings"].classList.add("hidden");

    el["btn-open-settings"].addEventListener("click", openSettings);
    el["btn-status-settings"].addEventListener("click", openSettings);
    el["btn-close-settings"].addEventListener("click", closeSettings);
    el["btn-cancel-settings"].addEventListener("click", closeSettings);

    el["btn-sync-artifact-address"].addEventListener("click", () => {
      if (ethers.isAddress(state.artifactAddress)) {
        el["cfg-contract-address"].value = state.artifactAddress;
        showToast("Alamat Dimuat", `Alamat kontrak dari artifact: ${shortAddr(state.artifactAddress)}`, "info");
      } else {
        showToast("Artifact Belum Berisi Alamat", "File VeriBidProcurement.json belum memiliki alamat hasil deploy.", "warning");
      }
    });

    el["btn-save-settings"].addEventListener("click", async () => {
      const addrRaw = el["cfg-contract-address"].value.trim();
      if (addrRaw && !ethers.isAddress(addrRaw)) {
        showToast("Alamat Kontrak Tidak Valid", "Gunakan format alamat wallet/kontrak 0x... 40 karakter hex.", "error");
        return;
      }

      state.contractAddress = addrRaw ? ethers.getAddress(addrRaw) : "";
      state.customRpcUrl = el["cfg-rpc-url"].value.trim();
      state.pinataJwt = el["cfg-pinata-jwt"].value.trim();
      state.offlineCidMode = el["cfg-offline-cid"].checked;

      localStorage.setItem(STORAGE_KEYS.CONTRACT_ADDRESS, state.contractAddress);
      localStorage.setItem(STORAGE_KEYS.CUSTOM_RPC_URL, state.customRpcUrl);
      localStorage.setItem(STORAGE_KEYS.PINATA_JWT, state.pinataJwt);
      localStorage.setItem(STORAGE_KEYS.OFFLINE_CID, String(state.offlineCidMode));

      syncSettingsFormUI();
      closeSettings();
      await syncFullApplicationState();
      showToast("Pengaturan Disimpan", "Konfigurasi koneksi dan IPFS telah diterapkan.", "success");
    });

    // Catalog Search & Phase Filters
    el["input-search-tender"].addEventListener("input", (e) => {
      state.searchQuery = e.target.value.trim();
      renderTenderCatalog();
    });

    el["phase-filter-group"].querySelectorAll("[data-phase-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.phaseFilter = btn.getAttribute("data-phase-filter");
        el["phase-filter-group"].querySelectorAll("[data-phase-filter]").forEach((b) =>
          b.classList.toggle("is-active", b === btn)
        );
        renderTenderCatalog();
      });
    });

    // Inspector quick actions
    el["btn-insp-finalize"].addEventListener("click", () => {
      if (state.selectedTenderId) handleFinalizeTender(state.selectedTenderId);
    });
    el["btn-insp-slash-all"].addEventListener("click", () => {
      if (state.selectedTenderId) handleSlashAllNonRevealers(state.selectedTenderId);
    });
    el["btn-insp-cancel"].addEventListener("click", () => {
      if (state.selectedTenderId) openCancelTenderModal(state.selectedTenderId);
    });
    el["btn-insp-go-vendor"].addEventListener("click", () => {
      switchWorkspaceTab("vendor");
      if (state.selectedTenderId) {
        el["commit-tender-select"].value = String(state.selectedTenderId);
        el["reveal-tender-id"].value = String(state.selectedTenderId);
        updateSelectedCommitTenderBond();
        updateCommitPreview();
        refreshRevealPrecheck();
      }
    });

    // Cancel Tender Modal
    const closeCancelModal = () => el["modal-cancel-tender"].classList.add("hidden");
    el["btn-close-cancel-modal"].addEventListener("click", closeCancelModal);
    el["btn-abort-cancel-modal"].addEventListener("click", closeCancelModal);
    el["form-cancel-tender"].addEventListener("submit", handleConfirmCancelTender);

    // Document Modal
    el["btn-close-doc-modal"].addEventListener("click", () =>
      el["modal-document"].classList.add("hidden")
    );
    el["doc-verify-file"].addEventListener("change", verifyLocalPdfAgainstActiveCid);

    // Buyer Form
    document.querySelectorAll("[data-dur-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sec = btn.getAttribute("data-dur-preset");
        el["buyer-commit-dur"].value = sec;
        el["buyer-reveal-dur"].value = sec;
      });
    });
    el["btn-upload-rks"].addEventListener("click", () =>
      processDocumentUpload(el["buyer-rks-file"], el["buyer-rks-cid"], "RKS")
    );
    el["form-create-tender"].addEventListener("submit", handleCreateTender);

    // Vendor Commit & Reveal Forms
    el["commit-tender-select"].addEventListener("change", () => {
      updateSelectedCommitTenderBond();
      updateCommitPreview();
    });
    el["commit-bid-amount"].addEventListener("input", updateCommitPreview);
    el["commit-secret-salt"].addEventListener("input", updateCommitPreview);
    el["btn-generate-salt"].addEventListener("click", () => {
      el["commit-secret-salt"].value = ethers.hexlify(ethers.randomBytes(32));
      updateCommitPreview();
    });
    el["btn-upload-proposal"].addEventListener("click", () =>
      processDocumentUpload(el["vendor-proposal-file"], el["commit-proposal-cid"], "Proposal")
    );
    el["btn-download-draft-json"].addEventListener("click", () => {
      const draft = buildCurrentCommitReceiptPayload(null);
      if (!draft) {
        showToast("Data Belum Lengkap", "Pilih tender, isi harga, dan generate Secret Salt terlebih dahulu.", "warning");
        return;
      }
      downloadBidReceiptJson(draft);
      showToast("Draft JSON Diunduh", "Simpan file bukti penawaran ini untuk fase Reveal.", "info");
    });
    el["form-commit-bid"].addEventListener("submit", handleCommitBid);

    el["input-import-json"].addEventListener("change", handleImportJsonFile);
    el["btn-load-local-secret"].addEventListener("click", () => {
      const tid = Number(el["reveal-tender-id"].value || state.selectedTenderId);
      if (!tid) {
        showToast("Masukkan Tender ID", "Isi Tender ID yang ingin dimuat cadangannya.", "warning");
        return;
      }
      loadSavedSecretToRevealInputs(tid, true);
    });
    el["reveal-tender-id"].addEventListener("input", refreshRevealPrecheck);
    el["reveal-bid-amount"].addEventListener("input", refreshRevealPrecheck);
    el["reveal-secret-salt"].addEventListener("input", refreshRevealPrecheck);
    el["form-reveal-bid"].addEventListener("submit", handleRevealBid);

    // KYB Registrar Form
    el["form-register-vendor"].addEventListener("submit", handleRegisterVendor);

    // Admin RBAC Form
    el["btn-grant-role"].addEventListener("click", () => handleAdminRoleMutation("grant"));
    el["btn-revoke-role"].addEventListener("click", () => handleAdminRoleMutation("revoke"));
    el["btn-inspect-role"].addEventListener("click", handleInspectWalletRoles);

    // Public Auditor Hash Verifier & Event Filters
    el["audit-tender-id"].addEventListener("input", refreshAuditorVerifier);
    el["audit-bid-amount"].addEventListener("input", refreshAuditorVerifier);
    el["audit-vendor-address"].addEventListener("input", refreshAuditorVerifier);
    el["audit-secret-salt"].addEventListener("input", refreshAuditorVerifier);
    el["filter-audit-event"].addEventListener("change", renderAuditLogsTable);
    el["filter-audit-tender"].addEventListener("input", renderAuditLogsTable);

    // MetaMask Reactive Account & Network Listeners (Auto-adapt UI without manual refresh!)
    if (window.ethereum) {
      window.ethereum.on("accountsChanged", () => {
        syncFullApplicationState({ autoSwitchRoleTab: true, announceRoleChange: true });
      });

      window.ethereum.on("chainChanged", () => {
        syncFullApplicationState({ autoSwitchRoleTab: false, announceRoleChange: false });
      });
    }
  }

  async function bootstrap() {
    cacheDom();
    bindUiEvents();
    await loadDeploymentArtifactAndConfig();
    await syncFullApplicationState({ autoSwitchRoleTab: false, announceRoleChange: false });
    if (location.hash === "#analytics") switchWorkspaceTab("analytics");
    setInterval(() => {
      if (!document.hidden && state.activeTab === "public") refreshAuditTrail();
    }, 12000);
  }

  document.addEventListener("DOMContentLoaded", bootstrap);
})();
