// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title VeriBidProcurement
 * @notice Decentralized B2B Sealed-Bid Procurement Protocol implementing a domain-separated
 *         Commit-Reveal cryptographic scheme, strict Role-Based Access Control (RBAC) with
 *         anti-wash-bidding guards, Bid Bond Escrow, Non-Revealer Slashing, Pull-over-Push
 *         Refunds, and IPFS Document Anchoring.
 * @dev Optimized for EVM / CointMU Devnet (Chain ID: 1912, EVM Target: Paris) and MetaMask.
 */
contract VeriBidProcurement is AccessControl, ReentrancyGuard {
    // =========================================================================
    //                        ROLES & DOMAIN SEPARATION
    // =========================================================================

    /// @notice KYB Registrar authorized to verify legal entities and whitelist vendors.
    bytes32 public constant VENDOR_REGISTRAR_ROLE = keccak256("VENDOR_REGISTRAR_ROLE");

    /// @notice Enterprise Buyer authorized to create tenders, finalize winners, and slash defaulters.
    bytes32 public constant BUYER_ROLE = keccak256("BUYER_ROLE");

    /// @notice Registered Vendor authorized to submit sealed bids.
    bytes32 public constant VENDOR_ROLE = keccak256("VENDOR_ROLE");

    /// @notice Domain-separation typehash binding protocol version, chainId, contract address, tender, vendor, amount, and salt.
    bytes32 public constant COMMITMENT_TYPEHASH = keccak256(
        "VeriBidCommitment(uint256 version,uint256 chainId,address contractAddress,uint256 tenderId,address vendor,uint256 amount,bytes32 salt)"
    );

    uint256 public constant COMMITMENT_VERSION = 1;

    // =========================================================================
    //                                  ENUMS
    // =========================================================================

    enum TenderPhase {
        Commit,
        Reveal,
        AwaitingFinalization,
        Finalized,
        Cancelled
    }

    enum BondStatus {
        None,
        Escrowed,
        Refunded,
        Slashed
    }

    // =========================================================================
    //                                 STRUCTS
    // =========================================================================

    struct VendorProfile {
        address vendor;
        string companyName;
        bool isActive;
        uint256 registeredAt;
    }

    struct Tender {
        uint256 id;
        address buyer;
        string title;
        string description;
        string rksCid;
        uint256 hps;
        uint256 bidBond;
        uint256 createdAt;
        uint256 commitDeadline;
        uint256 revealDeadline;
        uint256 totalCommits;
        uint256 revealedCount;
        uint256 escrowedBonds;
        address winningVendor;
        uint256 winningBid;
        uint256 winningOrder;
        bool finalized;
        bool cancelled;
    }

    struct TenderView {
        uint256 id;
        address buyer;
        string title;
        string description;
        string rksCid;
        uint256 hps;
        uint256 bidBond;
        uint256 createdAt;
        uint256 commitDeadline;
        uint256 revealDeadline;
        uint256 totalCommits;
        uint256 revealedCount;
        uint256 escrowedBonds;
        address winningVendor;
        uint256 winningBid;
        bool finalized;
        bool cancelled;
        TenderPhase currentPhase;
    }

    struct Bid {
        bytes32 commitmentHash;
        string proposalCid;
        uint256 bondDeposited;
        uint256 revealedAmount;
        uint256 committedAt;
        uint256 bidOrder;
        bool committed;
        bool revealed;
        BondStatus bondStatus;
    }

    // =========================================================================
    //                                 STORAGE
    // =========================================================================

    uint256 public tenderCount;

    mapping(uint256 => Tender) private tenders;
    mapping(uint256 => mapping(address => Bid)) private bids;
    mapping(uint256 => address[]) private tenderBidders;

    address[] private vendorList;
    mapping(address => VendorProfile) private vendorProfiles;
    mapping(address => bool) private vendorExists;

    // =========================================================================
    //                              CUSTOM ERRORS
    // =========================================================================

    error ZeroAddress();
    error ConflictingRoles(address account);
    error EmptyTitle();
    error EmptyRksCid();
    error EmptyCompanyName();
    error EmptyCancelReason();
    error InvalidHps();
    error InvalidBidBond();
    error InvalidDuration();
    error TenderNotFound(uint256 tenderId);
    error UnauthorizedTenderBuyer(uint256 tenderId, address caller);
    error BuyerCannotBid(uint256 tenderId, address buyer);
    error InvalidTenderPhase(uint256 tenderId, TenderPhase expected, TenderPhase actual);
    error TenderAlreadyFinalized(uint256 tenderId);
    error TenderAlreadyCancelled(uint256 tenderId);
    error TenderHasBids(uint256 tenderId);
    error ZeroCommitmentHash();
    error AlreadyCommitted(uint256 tenderId, address vendor);
    error IncorrectBidBond(uint256 expected, uint256 provided);
    error BidNotCommitted(uint256 tenderId, address vendor);
    error BidAlreadyRevealed(uint256 tenderId, address vendor);
    error CommitmentMismatch(bytes32 expectedHash, bytes32 actualHash);
    error ZeroBidAmount();
    error BidExceedsHps(uint256 bidAmount, uint256 hps);
    error BidNotRevealed(uint256 tenderId, address vendor);
    error BondAlreadySettled(uint256 tenderId, address vendor);
    error CannotSlashRevealedBid(uint256 tenderId, address vendor);
    error NothingToSlash(uint256 tenderId);
    error TransferFailed(address recipient, uint256 amount);
    error DirectTransferNotAllowed();

    // =========================================================================
    //                                 EVENTS
    // =========================================================================

    event VendorRegistered(
        address indexed vendor,
        string companyName,
        address indexed registrar,
        uint256 timestamp
    );

    event VendorRevoked(
        address indexed vendor,
        address indexed registrar,
        uint256 timestamp
    );

    event TenderCreated(
        uint256 indexed tenderId,
        address indexed buyer,
        string title,
        uint256 hps,
        uint256 bidBond,
        uint256 commitDeadline,
        uint256 revealDeadline,
        string rksCid
    );

    event TenderMetadataUpdated(
        uint256 indexed tenderId,
        address indexed buyer,
        string title,
        string description,
        string rksCid,
        uint256 timestamp
    );

    event TenderCancelled(
        uint256 indexed tenderId,
        address indexed buyer,
        string reason,
        uint256 timestamp
    );

    event BidCommitted(
        uint256 indexed tenderId,
        address indexed vendor,
        bytes32 commitmentHash,
        string proposalCid,
        uint256 bondDeposited,
        uint256 bidOrder,
        uint256 timestamp
    );

    event BidRevealed(
        uint256 indexed tenderId,
        address indexed vendor,
        uint256 bidAmount,
        bool isCurrentLowest,
        uint256 timestamp
    );

    event TenderFinalized(
        uint256 indexed tenderId,
        address indexed winningVendor,
        uint256 winningBid,
        uint256 revealedCount,
        uint256 totalCommits,
        uint256 timestamp
    );

    event NonRevealerSlashed(
        uint256 indexed tenderId,
        address indexed vendor,
        address indexed buyerRecipient,
        uint256 slashedAmount,
        uint256 timestamp
    );

    event RefundWithdrawn(
        uint256 indexed tenderId,
        address indexed vendor,
        uint256 refundedAmount,
        uint256 timestamp
    );

    // =========================================================================
    //                                MODIFIERS
    // =========================================================================

    modifier tenderExists(uint256 tenderId) {
        if (tenderId == 0 || tenderId > tenderCount) {
            revert TenderNotFound(tenderId);
        }
        _;
    }

    modifier onlyTenderBuyer(uint256 tenderId) {
        if (msg.sender != tenders[tenderId].buyer && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert UnauthorizedTenderBuyer(tenderId, msg.sender);
        }
        _;
    }

    modifier notBuyer(uint256 tenderId) {
        if (msg.sender == tenders[tenderId].buyer || hasRole(BUYER_ROLE, msg.sender)) {
            revert BuyerCannotBid(tenderId, msg.sender);
        }
        _;
    }

    modifier inCommitPhase(uint256 tenderId) {
        Tender storage t = tenders[tenderId];
        if (t.cancelled) revert TenderAlreadyCancelled(tenderId);
        if (t.finalized) revert TenderAlreadyFinalized(tenderId);
        if (block.timestamp > t.commitDeadline) {
            revert InvalidTenderPhase(tenderId, TenderPhase.Commit, _getPhase(tenderId));
        }
        _;
    }

    modifier inRevealPhase(uint256 tenderId) {
        Tender storage t = tenders[tenderId];
        if (t.cancelled) revert TenderAlreadyCancelled(tenderId);
        if (t.finalized) revert TenderAlreadyFinalized(tenderId);
        if (block.timestamp <= t.commitDeadline || block.timestamp > t.revealDeadline) {
            revert InvalidTenderPhase(tenderId, TenderPhase.Reveal, _getPhase(tenderId));
        }
        _;
    }

    modifier afterRevealPhase(uint256 tenderId) {
        Tender storage t = tenders[tenderId];
        if (t.cancelled) revert TenderAlreadyCancelled(tenderId);
        if (block.timestamp <= t.revealDeadline) {
            revert InvalidTenderPhase(
                tenderId,
                TenderPhase.AwaitingFinalization,
                _getPhase(tenderId)
            );
        }
        _;
    }

    // =========================================================================
    //                               CONSTRUCTOR
    // =========================================================================

    /**
     * @notice Grants Admin and Buyer roles to deployer, and assigns initial KYB Registrar.
     * @param initialKybRegistrar Optional KYB Registrar wallet; falls back to deployer if address(0).
     */
    constructor(address initialKybRegistrar) {
        address registrar = initialKybRegistrar == address(0)
            ? msg.sender
            : initialKybRegistrar;

        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(BUYER_ROLE, msg.sender);
        _grantRole(VENDOR_REGISTRAR_ROLE, registrar);
    }

    // =========================================================================
    //                  STAGE 1: ROLE SETUP & VENDOR KYB REGISTRY
    // =========================================================================

    /**
     * @notice Grants a role to `account` (Admin only), enforcing anti-wash-bidding separation
     *         between BUYER_ROLE and VENDOR_ROLE.
     */
    function grantRole(
        bytes32 role,
        address account
    ) public override onlyRole(getRoleAdmin(role)) {
        if (account == address(0)) revert ZeroAddress();
        if (
            (role == BUYER_ROLE && hasRole(VENDOR_ROLE, account)) ||
            (role == VENDOR_ROLE && hasRole(BUYER_ROLE, account))
        ) {
            revert ConflictingRoles(account);
        }

        super.grantRole(role, account);

        if (role == VENDOR_ROLE) {
            _upsertVendorProfile(account, vendorProfiles[account].companyName, true);
        }
    }

    /**
     * @notice Revokes a role from `account` (Admin only) and updates vendor directory status.
     */
    function revokeRole(
        bytes32 role,
        address account
    ) public override onlyRole(getRoleAdmin(role)) {
        if (account == address(0)) revert ZeroAddress();
        super.revokeRole(role, account);

        if (role == VENDOR_ROLE && vendorExists[account]) {
            vendorProfiles[account].isActive = false;
        }
    }

    /**
     * @notice Registers or re-activates a KYB-verified vendor with its legal company name.
     * @dev Rejects addresses holding BUYER_ROLE to prevent wash-bidding.
     */
    function registerVendor(
        address vendor,
        string calldata companyName
    ) external onlyRole(VENDOR_REGISTRAR_ROLE) {
        if (vendor == address(0)) revert ZeroAddress();
        if (bytes(companyName).length == 0) revert EmptyCompanyName();
        if (hasRole(BUYER_ROLE, vendor)) revert ConflictingRoles(vendor);

        _grantRole(VENDOR_ROLE, vendor);
        _upsertVendorProfile(vendor, companyName, true);

        emit VendorRegistered(vendor, companyName, msg.sender, block.timestamp);
    }

    /**
     * @notice Revokes a vendor's VENDOR_ROLE from future tenders without censoring committed bids.
     */
    function revokeVendor(address vendor) external onlyRole(VENDOR_REGISTRAR_ROLE) {
        if (vendor == address(0)) revert ZeroAddress();

        _revokeRole(VENDOR_ROLE, vendor);
        if (vendorExists[vendor]) {
            vendorProfiles[vendor].isActive = false;
        }

        emit VendorRevoked(vendor, msg.sender, block.timestamp);
    }

    // =========================================================================
    //                      STAGE 2: CREATE & CANCEL TENDER
    // =========================================================================

    /**
     * @notice Publishes a new B2B sealed-bid procurement tender on-chain.
     */
    function createTender(
        string calldata title,
        string calldata description,
        uint256 hps,
        uint256 bidBond,
        uint256 commitDuration,
        uint256 revealDuration,
        string calldata rksCid
    ) external onlyRole(BUYER_ROLE) returns (uint256 tenderId) {
        if (bytes(title).length == 0) revert EmptyTitle();
        if (bytes(rksCid).length == 0) revert EmptyRksCid();
        if (hps == 0) revert InvalidHps();
        if (bidBond == 0) revert InvalidBidBond();
        if (commitDuration == 0 || revealDuration == 0) revert InvalidDuration();

        tenderId = ++tenderCount;

        Tender storage t = tenders[tenderId];
        t.id = tenderId;
        t.buyer = msg.sender;
        t.title = title;
        t.description = description;
        t.rksCid = rksCid;
        t.hps = hps;
        t.bidBond = bidBond;
        t.createdAt = block.timestamp;
        t.commitDeadline = block.timestamp + commitDuration;
        t.revealDeadline = t.commitDeadline + revealDuration;

        emit TenderCreated(
            tenderId,
            msg.sender,
            t.title,
            t.hps,
            t.bidBond,
            t.commitDeadline,
            t.revealDeadline,
            t.rksCid
        );
    }

    /**
     * @notice Lets the owning buyer correct descriptive metadata before the first commitment.
     * @dev Financial terms and phase deadlines are fixed at creation.
     */
    function updateTenderMetadata(
        uint256 tenderId,
        string calldata title,
        string calldata description,
        string calldata rksCid
    ) external tenderExists(tenderId) inCommitPhase(tenderId) {
        Tender storage t = tenders[tenderId];
        if (msg.sender != t.buyer) revert UnauthorizedTenderBuyer(tenderId, msg.sender);
        _checkRole(BUYER_ROLE);
        if (t.totalCommits != 0) revert TenderHasBids(tenderId);
        if (bytes(title).length == 0) revert EmptyTitle();
        if (bytes(rksCid).length == 0) revert EmptyRksCid();

        t.title = title;
        t.description = description;
        t.rksCid = rksCid;
        emit TenderMetadataUpdated(tenderId, msg.sender, title, description, rksCid, block.timestamp);
    }

    /**
     * @notice Cancels a tender strictly during the Commit phase before any bid is revealed.
     */
    function cancelTender(
        uint256 tenderId,
        string calldata reason
    ) external tenderExists(tenderId) onlyTenderBuyer(tenderId) inCommitPhase(tenderId) {
        if (bytes(reason).length == 0) revert EmptyCancelReason();
        tenders[tenderId].cancelled = true;
        emit TenderCancelled(tenderId, msg.sender, reason, block.timestamp);
    }

    // =========================================================================
    //                      STAGE 3: SEALED COMMIT PHASE
    // =========================================================================

    /**
     * @notice Submits a domain-separated `keccak256` commitment hash and locks the exact Bid Bond.
     */
    function commitBid(
        uint256 tenderId,
        bytes32 commitmentHash,
        string calldata proposalCid
    )
        external
        payable
        tenderExists(tenderId)
        notBuyer(tenderId)
        onlyRole(VENDOR_ROLE)
        inCommitPhase(tenderId)
        nonReentrant
    {
        if (commitmentHash == bytes32(0)) revert ZeroCommitmentHash();

        Tender storage t = tenders[tenderId];
        Bid storage b = bids[tenderId][msg.sender];
        if (b.committed) revert AlreadyCommitted(tenderId, msg.sender);
        if (msg.value != t.bidBond) revert IncorrectBidBond(t.bidBond, msg.value);

        uint256 order = ++t.totalCommits;
        t.escrowedBonds += msg.value;

        bids[tenderId][msg.sender] = Bid({
            commitmentHash: commitmentHash,
            proposalCid: proposalCid,
            bondDeposited: msg.value,
            revealedAmount: 0,
            committedAt: block.timestamp,
            bidOrder: order,
            committed: true,
            revealed: false,
            bondStatus: BondStatus.Escrowed
        });

        tenderBidders[tenderId].push(msg.sender);

        emit BidCommitted(
            tenderId,
            msg.sender,
            commitmentHash,
            proposalCid,
            msg.value,
            order,
            block.timestamp
        );
    }

    // =========================================================================
    //                      STAGE 4: TRANSPARENT REVEAL PHASE
    // =========================================================================

    /**
     * @notice Opens a sealed bid by verifying `(bidAmount, secretSalt)` against the domain-separated hash.
     */
    function revealBid(
        uint256 tenderId,
        uint256 bidAmount,
        bytes32 secretSalt
    ) external tenderExists(tenderId) notBuyer(tenderId) inRevealPhase(tenderId) nonReentrant {
        Tender storage t = tenders[tenderId];
        Bid storage b = bids[tenderId][msg.sender];

        if (!b.committed) revert BidNotCommitted(tenderId, msg.sender);
        if (b.revealed) revert BidAlreadyRevealed(tenderId, msg.sender);

        bytes32 computed = _computeCommitmentHash(tenderId, msg.sender, bidAmount, secretSalt);
        if (computed != b.commitmentHash) {
            revert CommitmentMismatch(b.commitmentHash, computed);
        }

        if (bidAmount == 0) revert ZeroBidAmount();
        if (bidAmount > t.hps) revert BidExceedsHps(bidAmount, t.hps);

        b.revealed = true;
        b.revealedAmount = bidAmount;
        t.revealedCount += 1;

        bool isNewLowest = false;
        if (
            t.winningVendor == address(0) ||
            bidAmount < t.winningBid ||
            (bidAmount == t.winningBid && b.bidOrder < t.winningOrder)
        ) {
            t.winningVendor = msg.sender;
            t.winningBid = bidAmount;
            t.winningOrder = b.bidOrder;
            isNewLowest = true;
        }

        emit BidRevealed(tenderId, msg.sender, bidAmount, isNewLowest, block.timestamp);
    }

    // =========================================================================
    //           STAGE 5: FINALIZATION, SLASHING & PULL-OVER-PUSH REFUND
    // =========================================================================

    /**
     * @notice Finalizes the tender after the Reveal phase closes and locks the official winner record.
     */
    function finalizeTender(
        uint256 tenderId
    ) external tenderExists(tenderId) onlyTenderBuyer(tenderId) afterRevealPhase(tenderId) {
        Tender storage t = tenders[tenderId];
        if (t.finalized) revert TenderAlreadyFinalized(tenderId);

        t.finalized = true;
        uint256 finalWinningBid = t.winningVendor == address(0) ? 0 : t.winningBid;

        emit TenderFinalized(
            tenderId,
            t.winningVendor,
            finalWinningBid,
            t.revealedCount,
            t.totalCommits,
            block.timestamp
        );
    }

    /**
     * @notice Slashes the escrowed Bid Bond of a vendor who committed a bid but failed to reveal on time.
     */
    function slashNonRevealer(
        uint256 tenderId,
        address vendor
    )
        external
        tenderExists(tenderId)
        onlyTenderBuyer(tenderId)
        afterRevealPhase(tenderId)
        nonReentrant
    {
        Tender storage t = tenders[tenderId];
        Bid storage b = bids[tenderId][vendor];

        if (!b.committed) revert BidNotCommitted(tenderId, vendor);
        if (b.revealed) revert CannotSlashRevealedBid(tenderId, vendor);
        if (b.bondStatus != BondStatus.Escrowed) revert BondAlreadySettled(tenderId, vendor);

        uint256 amount = b.bondDeposited;
        address recipient = t.buyer;

        b.bondStatus = BondStatus.Slashed;
        t.escrowedBonds -= amount;

        emit NonRevealerSlashed(tenderId, vendor, recipient, amount, block.timestamp);

        (bool ok, ) = payable(recipient).call{value: amount}("");
        if (!ok) revert TransferFailed(recipient, amount);
    }

    /**
     * @notice Batch-slashes all remaining non-revealing vendors on a tender after the Reveal phase ends.
     */
    function slashAllNonRevealers(
        uint256 tenderId
    )
        external
        tenderExists(tenderId)
        onlyTenderBuyer(tenderId)
        afterRevealPhase(tenderId)
        nonReentrant
        returns (uint256 totalSlashed)
    {
        Tender storage t = tenders[tenderId];
        address[] storage bidders = tenderBidders[tenderId];
        uint256 len = bidders.length;
        address recipient = t.buyer;

        for (uint256 i = 0; i < len; ) {
            address vendor = bidders[i];
            Bid storage b = bids[tenderId][vendor];

            if (b.committed && !b.revealed && b.bondStatus == BondStatus.Escrowed) {
                uint256 amount = b.bondDeposited;
                b.bondStatus = BondStatus.Slashed;
                totalSlashed += amount;

                emit NonRevealerSlashed(tenderId, vendor, recipient, amount, block.timestamp);
            }

            unchecked {
                ++i;
            }
        }

        if (totalSlashed == 0) revert NothingToSlash(tenderId);
        t.escrowedBonds -= totalSlashed;

        (bool ok, ) = payable(recipient).call{value: totalSlashed}("");
        if (!ok) revert TransferFailed(recipient, totalSlashed);
    }

    /**
     * @notice Pull-over-Push Bid Bond refund for honest vendors who revealed (or any bidder if cancelled).
     */
    function withdrawRefund(
        uint256 tenderId
    ) external tenderExists(tenderId) nonReentrant {
        Tender storage t = tenders[tenderId];
        Bid storage b = bids[tenderId][msg.sender];

        if (!b.committed) revert BidNotCommitted(tenderId, msg.sender);
        if (b.bondStatus != BondStatus.Escrowed) revert BondAlreadySettled(tenderId, msg.sender);

        if (!t.cancelled) {
            if (block.timestamp <= t.revealDeadline) {
                revert InvalidTenderPhase(
                    tenderId,
                    TenderPhase.AwaitingFinalization,
                    _getPhase(tenderId)
                );
            }
            if (!b.revealed) revert BidNotRevealed(tenderId, msg.sender);
        }

        uint256 amount = b.bondDeposited;

        b.bondStatus = BondStatus.Refunded;
        t.escrowedBonds -= amount;

        emit RefundWithdrawn(tenderId, msg.sender, amount, block.timestamp);

        (bool ok, ) = payable(msg.sender).call{value: amount}("");
        if (!ok) revert TransferFailed(msg.sender, amount);
    }

    // =========================================================================
    //                           VIEW & PURE FUNCTIONS
    // =========================================================================

    /**
     * @notice Computes the domain-separated `keccak256` commitment hash bound to chainId,
     *         this contract's address, tenderId, vendor wallet, bidAmount, and secretSalt.
     */
    function computeCommitmentHash(
        uint256 tenderId,
        address vendor,
        uint256 bidAmount,
        bytes32 secretSalt
    ) external view returns (bytes32) {
        return _computeCommitmentHash(tenderId, vendor, bidAmount, secretSalt);
    }

    /**
     * @notice Returns all 4 role statuses for `account` in a single RPC call.
     */
    function getUserRoles(
        address account
    )
        external
        view
        returns (bool isAdmin, bool isRegistrar, bool isBuyer, bool isVendor)
    {
        isAdmin = hasRole(DEFAULT_ADMIN_ROLE, account);
        isRegistrar = hasRole(VENDOR_REGISTRAR_ROLE, account);
        isBuyer = hasRole(BUYER_ROLE, account);
        isVendor = hasRole(VENDOR_ROLE, account);
    }

    /**
     * @notice Returns the KYB profile for a given vendor address.
     */
    function getVendorProfile(
        address vendor
    ) external view returns (VendorProfile memory) {
        return vendorProfiles[vendor];
    }

    /**
     * @notice Returns all registered vendor profiles for the KYB directory table.
     */
    function getAllVendors() external view returns (VendorProfile[] memory items) {
        uint256 len = vendorList.length;
        items = new VendorProfile[](len);
        for (uint256 i = 0; i < len; ) {
            address v = vendorList[i];
            VendorProfile memory p = vendorProfiles[v];
            p.isActive = hasRole(VENDOR_ROLE, v);
            items[i] = p;
            unchecked {
                ++i;
            }
        }
    }

    /**
     * @notice Returns full tender metadata and dynamically computed phase.
     */
    function getTender(
        uint256 tenderId
    ) external view tenderExists(tenderId) returns (TenderView memory) {
        return _buildTenderView(tenderId);
    }

    /**
     * @notice Returns a paginated slice of tenders.
     */
    function getTenders(
        uint256 offset,
        uint256 limit
    ) external view returns (TenderView[] memory items) {
        if (offset >= tenderCount || limit == 0) {
            return new TenderView[](0);
        }
        uint256 available = tenderCount - offset;
        uint256 count = limit < available ? limit : available;
        items = new TenderView[](count);

        for (uint256 i = 0; i < count; ) {
            items[i] = _buildTenderView(offset + i + 1);
            unchecked {
                ++i;
            }
        }
    }

    /**
     * @notice Returns all tenders on-chain.
     */
    function getAllTenders() external view returns (TenderView[] memory items) {
        items = new TenderView[](tenderCount);
        for (uint256 i = 0; i < tenderCount; ) {
            items[i] = _buildTenderView(i + 1);
            unchecked {
                ++i;
            }
        }
    }

    /**
     * @notice Returns all bidder addresses for a given tender.
     */
    function getTenderBidders(
        uint256 tenderId
    ) external view tenderExists(tenderId) returns (address[] memory) {
        return tenderBidders[tenderId];
    }

    /**
     * @notice Returns a vendor's bid record for a specific tender.
     */
    function getBid(
        uint256 tenderId,
        address vendor
    ) external view tenderExists(tenderId) returns (Bid memory) {
        return bids[tenderId][vendor];
    }

    // =========================================================================
    //                            INTERNAL HELPERS
    // =========================================================================

    function _computeCommitmentHash(
        uint256 tenderId,
        address vendor,
        uint256 bidAmount,
        bytes32 secretSalt
    ) internal view returns (bytes32) {
        return keccak256(
            abi.encode(
                COMMITMENT_TYPEHASH,
                COMMITMENT_VERSION,
                block.chainid,
                address(this),
                tenderId,
                vendor,
                bidAmount,
                secretSalt
            )
        );
    }

    function _upsertVendorProfile(
        address vendor,
        string memory companyName,
        bool active
    ) internal {
        if (!vendorExists[vendor]) {
            vendorExists[vendor] = true;
            vendorList.push(vendor);
        }

        string memory resolvedName = bytes(companyName).length > 0
            ? companyName
            : (
                bytes(vendorProfiles[vendor].companyName).length > 0
                    ? vendorProfiles[vendor].companyName
                    : "Verified Vendor"
            );

        vendorProfiles[vendor] = VendorProfile({
            vendor: vendor,
            companyName: resolvedName,
            isActive: active,
            registeredAt: block.timestamp
        });
    }

    function _getPhase(uint256 tenderId) internal view returns (TenderPhase) {
        Tender storage t = tenders[tenderId];
        if (t.cancelled) return TenderPhase.Cancelled;
        if (t.finalized) return TenderPhase.Finalized;
        if (block.timestamp <= t.commitDeadline) return TenderPhase.Commit;
        if (block.timestamp <= t.revealDeadline) return TenderPhase.Reveal;
        return TenderPhase.AwaitingFinalization;
    }

    function _buildTenderView(uint256 tenderId) internal view returns (TenderView memory) {
        Tender storage t = tenders[tenderId];
        return TenderView({
            id: t.id,
            buyer: t.buyer,
            title: t.title,
            description: t.description,
            rksCid: t.rksCid,
            hps: t.hps,
            bidBond: t.bidBond,
            createdAt: t.createdAt,
            commitDeadline: t.commitDeadline,
            revealDeadline: t.revealDeadline,
            totalCommits: t.totalCommits,
            revealedCount: t.revealedCount,
            escrowedBonds: t.escrowedBonds,
            winningVendor: t.winningVendor,
            winningBid: t.winningBid,
            finalized: t.finalized,
            cancelled: t.cancelled,
            currentPhase: _getPhase(tenderId)
        });
    }

    receive() external payable {
        revert DirectTransferNotAllowed();
    }

    fallback() external payable {
        revert DirectTransferNotAllowed();
    }
}
