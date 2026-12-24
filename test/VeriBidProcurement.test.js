const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

const COMMITMENT_TYPEHASH = ethers.id(
  "VeriBidCommitment(uint256 version,uint256 chainId,address contractAddress,uint256 tenderId,address vendor,uint256 amount,bytes32 salt)"
);

describe("VeriBidProcurement — Comprehensive Security & 5-Stage Lifecycle Suite", function () {
  async function deployFixture(useSeparateRegistrar = true) {
    const [adminDeployer, kybRegistrar, buyer2, vendorA, vendorB, vendorC, publicAuditor] =
      await ethers.getSigners();

    const Factory = await ethers.getContractFactory("VeriBidProcurement", adminDeployer);
    const initialRegistrar = useSeparateRegistrar ? kybRegistrar.address : ethers.ZeroAddress;
    const contract = await Factory.deploy(initialRegistrar);
    await contract.waitForDeployment();

    const contractAddress = await contract.getAddress();
    const net = await ethers.provider.getNetwork();
    const chainId = net.chainId;

    return {
      contract,
      contractAddress,
      chainId,
      adminDeployer,
      kybRegistrar,
      buyer2,
      vendorA,
      vendorB,
      vendorC,
      publicAuditor,
    };
  }

  function buildDomainHash(chainId, contractAddress, tenderId, vendorAddr, bidAmountWei, saltBytes32) {
    return ethers.keccak256(
      ethers.AbiCoder.defaultAbiCoder().encode(
        ["bytes32", "uint256", "uint256", "address", "uint256", "address", "uint256", "bytes32"],
        [
          COMMITMENT_TYPEHASH,
          1n,
          BigInt(chainId),
          contractAddress,
          BigInt(tenderId),
          vendorAddr,
          bidAmountWei,
          saltBytes32,
        ]
      )
    );
  }

  // ===========================================================================
  // 1. Deployment & Role-Based Access Control (6 Tests)
  // ===========================================================================
  describe("1. Deployment & Role-Based Access Control (RBAC & Anti-Wash-Bidding)", function () {
    it("Should assign DEFAULT_ADMIN_ROLE and BUYER_ROLE to deployer, with KYB fallback when zero address", async function () {
      const { contract, adminDeployer } = await deployFixture(false);
      const [isAdmin, isRegistrar, isBuyer, isVendor] = await contract.getUserRoles(
        adminDeployer.address
      );
      expect(isAdmin).to.equal(true);
      expect(isRegistrar).to.equal(true);
      expect(isBuyer).to.equal(true);
      expect(isVendor).to.equal(false);
    });

    it("Should assign independent VENDOR_REGISTRAR_ROLE when registrar address is specified", async function () {
      const { contract, adminDeployer, kybRegistrar } = await deployFixture(true);
      const [, adminIsReg] = await contract.getUserRoles(adminDeployer.address);
      const [regIsAdmin, regIsReg, regIsBuyer] = await contract.getUserRoles(kybRegistrar.address);
      expect(adminIsReg).to.equal(false);
      expect(regIsAdmin).to.equal(false);
      expect(regIsReg).to.equal(true);
      expect(regIsBuyer).to.equal(false);
    });

    it("Should allow Admin to grantRole and revokeRole for BUYER_ROLE and VENDOR_REGISTRAR_ROLE", async function () {
      const { contract, adminDeployer, buyer2, publicAuditor } = await deployFixture(true);
      const BUYER_ROLE = await contract.BUYER_ROLE();
      const REGISTRAR_ROLE = await contract.VENDOR_REGISTRAR_ROLE();

      await contract.connect(adminDeployer).grantRole(BUYER_ROLE, buyer2.address);
      expect(await contract.hasRole(BUYER_ROLE, buyer2.address)).to.equal(true);

      await contract.connect(adminDeployer).grantRole(REGISTRAR_ROLE, publicAuditor.address);
      expect(await contract.hasRole(REGISTRAR_ROLE, publicAuditor.address)).to.equal(true);

      await contract.connect(adminDeployer).revokeRole(BUYER_ROLE, buyer2.address);
      expect(await contract.hasRole(BUYER_ROLE, buyer2.address)).to.equal(false);
    });

    it("Should reject non-admin attempting grantRole/revokeRole and reject ZeroAddress", async function () {
      const { contract, adminDeployer, publicAuditor, buyer2 } = await deployFixture(true);
      const BUYER_ROLE = await contract.BUYER_ROLE();

      await expect(
        contract.connect(publicAuditor).grantRole(BUYER_ROLE, buyer2.address)
      ).to.be.revertedWithCustomError(contract, "AccessControlUnauthorizedAccount");

      await expect(
        contract.connect(adminDeployer).grantRole(BUYER_ROLE, ethers.ZeroAddress)
      ).to.be.revertedWithCustomError(contract, "ZeroAddress");

      await expect(
        contract.connect(adminDeployer).revokeRole(BUYER_ROLE, ethers.ZeroAddress)
      ).to.be.revertedWithCustomError(contract, "ZeroAddress");
    });

    it("Should allow KYB Registrar to registerVendor and revokeVendor while validating inputs", async function () {
      const { contract, kybRegistrar, vendorA, publicAuditor } = await deployFixture(true);

      await expect(
        contract.connect(publicAuditor).registerVendor(vendorA.address, "PT Alpha")
      ).to.be.revertedWithCustomError(contract, "AccessControlUnauthorizedAccount");

      await expect(
        contract.connect(kybRegistrar).registerVendor(ethers.ZeroAddress, "PT Alpha")
      ).to.be.revertedWithCustomError(contract, "ZeroAddress");

      await expect(
        contract.connect(kybRegistrar).registerVendor(vendorA.address, "")
      ).to.be.revertedWithCustomError(contract, "EmptyCompanyName");

      await expect(
        contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT Alpha Solusi")
      ).to.emit(contract, "VendorRegistered");

      let all = await contract.getAllVendors();
      expect(all.length).to.equal(1);
      expect(all[0].companyName).to.equal("PT Alpha Solusi");
      expect(all[0].isActive).to.equal(true);

      await expect(contract.connect(kybRegistrar).revokeVendor(ethers.ZeroAddress)).to.be.revertedWithCustomError(
        contract,
        "ZeroAddress"
      );

      await expect(contract.connect(kybRegistrar).revokeVendor(vendorA.address)).to.emit(
        contract,
        "VendorRevoked"
      );
      all = await contract.getAllVendors();
      expect(all[0].isActive).to.equal(false);
    });

    it("Should enforce ConflictingRoles anti-wash-bidding between Buyer and Vendor and preserve committed bids on vendor revocation", async function () {
      const { contract, contractAddress, chainId, adminDeployer, kybRegistrar, vendorA } =
        await deployFixture(true);
      const BUYER_ROLE = await contract.BUYER_ROLE();
      const VENDOR_ROLE = await contract.VENDOR_ROLE();

      // Buyer cannot be registered as Vendor (anti-wash-bidding)
      await expect(
        contract.connect(kybRegistrar).registerVendor(adminDeployer.address, "PT Buyer Samaran")
      ).to.be.revertedWithCustomError(contract, "ConflictingRoles");

      await expect(
        contract.connect(adminDeployer).grantRole(VENDOR_ROLE, adminDeployer.address)
      ).to.be.revertedWithCustomError(contract, "ConflictingRoles");

      // Register Vendor A, then verify Vendor A cannot be granted BUYER_ROLE
      await contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT Jujur");
      await expect(
        contract.connect(adminDeployer).grantRole(BUYER_ROLE, vendorA.address)
      ).to.be.revertedWithCustomError(contract, "ConflictingRoles");

      // Vendor A commits to Tender #1, then gets revoked -> can still reveal & withdraw refund!
      const hps = ethers.parseEther("50");
      const bond = ethers.parseEther("2");
      await contract
        .connect(adminDeployer)
        .createTender("Pengadaan Lisensi", "Enterprise Cloud", hps, bond, 60, 60, "bafyrks");

      const salt = ethers.id("salt-anticensor");
      const price = ethers.parseEther("40");
      const hash = buildDomainHash(chainId, contractAddress, 1, vendorA.address, price, salt);

      await contract.connect(vendorA).commitBid(1, hash, "bafyprop", { value: bond });
      await contract.connect(kybRegistrar).revokeVendor(vendorA.address);

      await time.increase(65);
      await expect(contract.connect(vendorA).revealBid(1, price, salt)).to.emit(
        contract,
        "BidRevealed"
      );

      await time.increase(65);
      await expect(contract.connect(vendorA).withdrawRefund(1)).to.changeEtherBalances(
        [contract, vendorA],
        [-bond, bond]
      );
    });
  });

  // ===========================================================================
  // 2. Stage 2 — Tender Creation & Cancellation (5 Tests)
  // ===========================================================================
  describe("2. Stage 2 — Tender Creation & Cancellation", function () {
    it("Should create a tender with accurate deadlines, description, HPS, Bid Bond, and RKS IPFS CID", async function () {
      const { contract, adminDeployer } = await deployFixture(true);
      const hps = ethers.parseEther("120");
      const bond = ethers.parseEther("4");

      await expect(
        contract
          .connect(adminDeployer)
          .createTender("Server Core", "Spesifikasi Tier-3", hps, bond, 100, 200, "bafybeirks01")
      ).to.emit(contract, "TenderCreated");

      const t = await contract.getTender(1);
      expect(t.id).to.equal(1n);
      expect(t.buyer).to.equal(adminDeployer.address);
      expect(t.title).to.equal("Server Core");
      expect(t.description).to.equal("Spesifikasi Tier-3");
      expect(t.hps).to.equal(hps);
      expect(t.bidBond).to.equal(bond);
      expect(t.rksCid).to.equal("bafybeirks01");
      expect(t.commitDeadline - t.createdAt).to.equal(100n);
      expect(t.revealDeadline - t.commitDeadline).to.equal(200n);
      expect(t.currentPhase).to.equal(0n);
    });

    it("Should reject createTender from accounts without BUYER_ROLE", async function () {
      const { contract, publicAuditor } = await deployFixture(true);
      await expect(
        contract
          .connect(publicAuditor)
          .createTender("Ilegal", "Desc", ethers.parseEther("10"), ethers.parseEther("1"), 60, 60, "bafy1")
      ).to.be.revertedWithCustomError(contract, "AccessControlUnauthorizedAccount");
    });

    it("Should reject createTender with invalid parameters (empty title/CID or zero HPS/bond/duration)", async function () {
      const { contract, adminDeployer } = await deployFixture(true);
      const hps = ethers.parseEther("10");
      const bond = ethers.parseEther("1");

      await expect(
        contract.connect(adminDeployer).createTender("", "Desc", hps, bond, 60, 60, "bafy1")
      ).to.be.revertedWithCustomError(contract, "EmptyTitle");

      await expect(
        contract.connect(adminDeployer).createTender("Judul", "Desc", hps, bond, 60, 60, "")
      ).to.be.revertedWithCustomError(contract, "EmptyRksCid");

      await expect(
        contract.connect(adminDeployer).createTender("Judul", "Desc", 0, bond, 60, 60, "bafy1")
      ).to.be.revertedWithCustomError(contract, "InvalidHps");

      await expect(
        contract.connect(adminDeployer).createTender("Judul", "Desc", hps, 0, 60, 60, "bafy1")
      ).to.be.revertedWithCustomError(contract, "InvalidBidBond");

      await expect(
        contract.connect(adminDeployer).createTender("Judul", "Desc", hps, bond, 0, 60, "bafy1")
      ).to.be.revertedWithCustomError(contract, "InvalidDuration");

      await expect(
        contract.connect(adminDeployer).createTender("Judul", "Desc", hps, bond, 60, 0, "bafy1")
      ).to.be.revertedWithCustomError(contract, "InvalidDuration");
    });

    it("Should revert with TenderNotFound for tenderId 0 or out-of-range IDs", async function () {
      const { contract } = await deployFixture(true);
      await expect(contract.getTender(0)).to.be.revertedWithCustomError(contract, "TenderNotFound");
      await expect(contract.getTender(99)).to.be.revertedWithCustomError(contract, "TenderNotFound");
    });

    it("Should allow cancelTender ONLY during Commit phase by owner Buyer with a non-empty reason", async function () {
      const { contract, adminDeployer } = await deployFixture(true);
      const hps = ethers.parseEther("50");
      const bond = ethers.parseEther("2");

      await contract.connect(adminDeployer).createTender("Tender A", "D", hps, bond, 60, 60, "cidA");
      await contract.connect(adminDeployer).createTender("Tender B", "D", hps, bond, 60, 60, "cidB");

      await expect(contract.connect(adminDeployer).cancelTender(1, "")).to.be.revertedWithCustomError(
        contract,
        "EmptyCancelReason"
      );

      await expect(
        contract.connect(adminDeployer).cancelTender(1, "Revisi anggaran tahunan")
      ).to.emit(contract, "TenderCancelled");

      const t1 = await contract.getTender(1);
      expect(t1.cancelled).to.equal(true);
      expect(t1.currentPhase).to.equal(4n);

      // Advance past commitDeadline -> Tender B can no longer be cancelled
      await time.increase(65);
      await expect(
        contract.connect(adminDeployer).cancelTender(2, "Terlambat batal")
      ).to.be.revertedWithCustomError(contract, "InvalidTenderPhase");
    });
  });

  // ===========================================================================
  // 3. Happy Path — Full 5-Stage Sealed-Bid Lifecycle (2 Tests)
  // ===========================================================================
  describe("3. Happy Path — Full 5-Stage Sealed-Bid Lifecycle", function () {
    it("Should execute KYB -> Create -> Sealed Commit -> Reveal -> Finalize -> Pull Refund & Slashing cleanly", async function () {
      const { contract, contractAddress, chainId, adminDeployer, kybRegistrar, vendorA, vendorB, vendorC } =
        await deployFixture(true);

      await contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT Nusantara Infra");
      await contract.connect(kybRegistrar).registerVendor(vendorB.address, "PT Bintang Cloud");
      await contract.connect(kybRegistrar).registerVendor(vendorC.address, "PT Mangkir Jaya");

      const hps = ethers.parseEther("100");
      const bond = ethers.parseEther("5");

      await contract
        .connect(adminDeployer)
        .createTender(
          "Pengadaan Server Rack",
          "50 Unit Dual Xeon",
          hps,
          bond,
          120,
          120,
          "bafybeirksdoc"
        );

      const saltA = ethers.id("salt-a");
      const saltB = ethers.id("salt-b");
      const saltC = ethers.id("salt-c");
      const priceA = ethers.parseEther("88");
      const priceB = ethers.parseEther("81.5");
      const priceC = ethers.parseEther("75");

      const hashA = buildDomainHash(chainId, contractAddress, 1, vendorA.address, priceA, saltA);
      const hashB = buildDomainHash(chainId, contractAddress, 1, vendorB.address, priceB, saltB);
      const hashC = buildDomainHash(chainId, contractAddress, 1, vendorC.address, priceC, saltC);

      expect(await contract.computeCommitmentHash(1, vendorB.address, priceB, saltB)).to.equal(hashB);

      await contract.connect(vendorA).commitBid(1, hashA, "bafypropA", { value: bond });
      await contract.connect(vendorB).commitBid(1, hashB, "bafypropB", { value: bond });
      await contract.connect(vendorC).commitBid(1, hashC, "", { value: bond });

      await time.increase(125);

      await contract.connect(vendorA).revealBid(1, priceA, saltA);
      await contract.connect(vendorB).revealBid(1, priceB, saltB);

      await time.increase(125);

      await expect(contract.connect(adminDeployer).finalizeTender(1))
        .to.emit(contract, "TenderFinalized")
        .withArgs(1, vendorB.address, priceB, 2, 3, (ts) => ts > 0n);

      await expect(
        contract.connect(adminDeployer).slashNonRevealer(1, vendorC.address)
      ).to.changeEtherBalances([contract, adminDeployer], [-bond, bond]);

      await expect(contract.connect(vendorA).withdrawRefund(1)).to.changeEtherBalances(
        [contract, vendorA],
        [-bond, bond]
      );
      await expect(contract.connect(vendorB).withdrawRefund(1)).to.changeEtherBalances(
        [contract, vendorB],
        [-bond, bond]
      );

      const finalView = await contract.getTender(1);
      expect(finalView.finalized).to.equal(true);
      expect(finalView.winningVendor).to.equal(vendorB.address);
      expect(finalView.winningBid).to.equal(priceB);
      expect(finalView.escrowedBonds).to.equal(0n);
    });

    it("Should allow immediate Pull-over-Push Bid Bond refund when a tender is cancelled in Commit phase", async function () {
      const { contract, contractAddress, chainId, adminDeployer, kybRegistrar, vendorA } =
        await deployFixture(true);

      await contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT Mitra");
      const bond = ethers.parseEther("3");
      await contract
        .connect(adminDeployer)
        .createTender("Tender Batal", "Desc", ethers.parseEther("50"), bond, 120, 120, "bafycid");

      const hash = buildDomainHash(
        chainId,
        contractAddress,
        1,
        vendorA.address,
        ethers.parseEther("40"),
        ethers.id("s")
      );
      await contract.connect(vendorA).commitBid(1, hash, "", { value: bond });
      await contract.connect(adminDeployer).cancelTender(1, "Perubahan kebutuhan");

      await expect(contract.connect(vendorA).withdrawRefund(1)).to.changeEtherBalances(
        [contract, vendorA],
        [-bond, bond]
      );
    });
  });

  // ===========================================================================
  // 4. Cryptographic Domain-Separation & Security Guards (10 Tests)
  // ===========================================================================
  describe("4. Cryptographic Domain-Separation & Security Guards", function () {
    it("Should REJECT revealBid when bidAmount is altered after commit (price tampering)", async function () {
      const { contract, contractAddress, chainId, adminDeployer, kybRegistrar, vendorA } =
        await deployFixture(true);
      await contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT A");
      const bond = ethers.parseEther("2");
      await contract
        .connect(adminDeployer)
        .createTender("T1", "D", ethers.parseEther("100"), bond, 60, 60, "cid");

      const salt = ethers.id("salt1");
      const hash = buildDomainHash(
        chainId,
        contractAddress,
        1,
        vendorA.address,
        ethers.parseEther("80"),
        salt
      );
      await contract.connect(vendorA).commitBid(1, hash, "", { value: bond });
      await time.increase(65);

      await expect(
        contract.connect(vendorA).revealBid(1, ethers.parseEther("75"), salt)
      ).to.be.revertedWithCustomError(contract, "CommitmentMismatch");
    });

    it("Should REJECT revealBid when secretSalt is wrong", async function () {
      const { contract, contractAddress, chainId, adminDeployer, kybRegistrar, vendorA } =
        await deployFixture(true);
      await contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT A");
      const bond = ethers.parseEther("2");
      await contract
        .connect(adminDeployer)
        .createTender("T1", "D", ethers.parseEther("100"), bond, 60, 60, "cid");

      const price = ethers.parseEther("80");
      const hash = buildDomainHash(chainId, contractAddress, 1, vendorA.address, price, ethers.id("benar"));
      await contract.connect(vendorA).commitBid(1, hash, "", { value: bond });
      await time.increase(65);

      await expect(
        contract.connect(vendorA).revealBid(1, price, ethers.id("salah"))
      ).to.be.revertedWithCustomError(contract, "CommitmentMismatch");
    });

    it("Should PREVENT front-running / commitment-copying across different vendor wallets", async function () {
      const { contract, contractAddress, chainId, adminDeployer, kybRegistrar, vendorA, vendorB } =
        await deployFixture(true);
      await contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT A");
      await contract.connect(kybRegistrar).registerVendor(vendorB.address, "PT Copycat");

      const bond = ethers.parseEther("2");
      await contract
        .connect(adminDeployer)
        .createTender("T1", "D", ethers.parseEther("100"), bond, 60, 60, "cid");

      const price = ethers.parseEther("70");
      const salt = ethers.id("salt-shared");
      const hashA = buildDomainHash(chainId, contractAddress, 1, vendorA.address, price, salt);

      // Vendor B copies Vendor A's exact commitmentHash from mempool
      await contract.connect(vendorA).commitBid(1, hashA, "", { value: bond });
      await contract.connect(vendorB).commitBid(1, hashA, "", { value: bond });

      await time.increase(65);
      await contract.connect(vendorA).revealBid(1, price, salt);

      // Even if Vendor B learns Vendor A's price and salt in Reveal phase, Vendor B's reveal fails!
      await expect(
        contract.connect(vendorB).revealBid(1, price, salt)
      ).to.be.revertedWithCustomError(contract, "CommitmentMismatch");
    });

    it("Should PREVENT replaying a valid commitment hash in another tenderId", async function () {
      const { contract, contractAddress, chainId, adminDeployer, kybRegistrar, vendorA } =
        await deployFixture(true);
      await contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT A");
      const bond = ethers.parseEther("1");

      await contract
        .connect(adminDeployer)
        .createTender("T1", "D", ethers.parseEther("100"), bond, 60, 60, "cid1");
      await contract
        .connect(adminDeployer)
        .createTender("T2", "D", ethers.parseEther("100"), bond, 60, 60, "cid2");

      const price = ethers.parseEther("50");
      const salt = ethers.id("replay-salt");
      const hashForT1 = buildDomainHash(chainId, contractAddress, 1, vendorA.address, price, salt);

      // Replaying Tender #1's hash into Tender #2 fails on reveal
      await contract.connect(vendorA).commitBid(2, hashForT1, "", { value: bond });
      await time.increase(65);

      await expect(
        contract.connect(vendorA).revealBid(2, price, salt)
      ).to.be.revertedWithCustomError(contract, "CommitmentMismatch");
    });

    it("Should domain-separate commitment hashes across distinct contract deployments", async function () {
      const { contract, adminDeployer, kybRegistrar, vendorA } = await deployFixture(true);
      const Factory = await ethers.getContractFactory("VeriBidProcurement", adminDeployer);
      const secondContract = await Factory.deploy(kybRegistrar.address);
      await secondContract.waitForDeployment();

      const price = ethers.parseEther("42");
      const salt = ethers.id("cross-contract-salt");

      const h1 = await contract.computeCommitmentHash(1, vendorA.address, price, salt);
      const h2 = await secondContract.computeCommitmentHash(1, vendorA.address, price, salt);
      expect(h1).to.not.equal(h2);
    });

    it("Should REJECT any BUYER_ROLE account from bidding even on another Buyer's tender", async function () {
      const { contract, contractAddress, chainId, adminDeployer, buyer2 } =
        await deployFixture(true);
      const BUYER_ROLE = await contract.BUYER_ROLE();
      await contract.connect(adminDeployer).grantRole(BUYER_ROLE, buyer2.address);

      const bond = ethers.parseEther("1");
      await contract
        .connect(adminDeployer)
        .createTender("T1", "D", ethers.parseEther("50"), bond, 60, 60, "cid");

      const hash = buildDomainHash(
        chainId,
        contractAddress,
        1,
        buyer2.address,
        ethers.parseEther("30"),
        ethers.id("s")
      );
      await expect(
        contract.connect(buyer2).commitBid(1, hash, "", { value: bond })
      ).to.be.revertedWithCustomError(contract, "BuyerCannotBid");
    });

    it("Should REJECT unregistered accounts, wrong Bid Bond, zero hash, and duplicate commits", async function () {
      const { contract, contractAddress, chainId, adminDeployer, kybRegistrar, vendorA, publicAuditor } =
        await deployFixture(true);
      await contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT A");

      const bond = ethers.parseEther("2");
      await contract
        .connect(adminDeployer)
        .createTender("T1", "D", ethers.parseEther("50"), bond, 60, 60, "cid");

      const hash = buildDomainHash(
        chainId,
        contractAddress,
        1,
        vendorA.address,
        ethers.parseEther("30"),
        ethers.id("s")
      );

      await expect(
        contract.connect(publicAuditor).commitBid(1, hash, "", { value: bond })
      ).to.be.revertedWithCustomError(contract, "AccessControlUnauthorizedAccount");

      await expect(
        contract.connect(vendorA).commitBid(1, ethers.ZeroHash, "", { value: bond })
      ).to.be.revertedWithCustomError(contract, "ZeroCommitmentHash");

      await expect(
        contract.connect(vendorA).commitBid(1, hash, "", { value: ethers.parseEther("1") })
      ).to.be.revertedWithCustomError(contract, "IncorrectBidBond");

      await contract.connect(vendorA).commitBid(1, hash, "", { value: bond });
      await expect(
        contract.connect(vendorA).commitBid(1, hash, "", { value: bond })
      ).to.be.revertedWithCustomError(contract, "AlreadyCommitted");
    });

    it("Should ENFORCE strict phase time boundaries (reject premature reveal and late commit/reveal)", async function () {
      const { contract, contractAddress, chainId, adminDeployer, kybRegistrar, vendorA, vendorB } =
        await deployFixture(true);
      await contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT A");
      await contract.connect(kybRegistrar).registerVendor(vendorB.address, "PT B");

      const bond = ethers.parseEther("1");
      await contract
        .connect(adminDeployer)
        .createTender("T1", "D", ethers.parseEther("50"), bond, 60, 60, "cid");

      const price = ethers.parseEther("30");
      const salt = ethers.id("s");
      const hashA = buildDomainHash(chainId, contractAddress, 1, vendorA.address, price, salt);
      const hashB = buildDomainHash(chainId, contractAddress, 1, vendorB.address, price, salt);

      await contract.connect(vendorA).commitBid(1, hashA, "", { value: bond });

      // Premature reveal during Commit phase
      await expect(
        contract.connect(vendorA).revealBid(1, price, salt)
      ).to.be.revertedWithCustomError(contract, "InvalidTenderPhase");

      await time.increase(65);

      // Late commit during Reveal phase
      await expect(
        contract.connect(vendorB).commitBid(1, hashB, "", { value: bond })
      ).to.be.revertedWithCustomError(contract, "InvalidTenderPhase");

      // Premature finalize during Reveal phase
      await expect(contract.connect(adminDeployer).finalizeTender(1)).to.be.revertedWithCustomError(
        contract,
        "InvalidTenderPhase"
      );

      await time.increase(65);

      // Late reveal after revealDeadline
      await expect(
        contract.connect(vendorA).revealBid(1, price, salt)
      ).to.be.revertedWithCustomError(contract, "InvalidTenderPhase");
    });

    it("Should REJECT zero bidAmount, bid exceeding HPS, un-committed reveal, and duplicate reveal", async function () {
      const { contract, contractAddress, chainId, adminDeployer, kybRegistrar, vendorA, vendorB, vendorC } =
        await deployFixture(true);
      await contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT Zero");
      await contract.connect(kybRegistrar).registerVendor(vendorB.address, "PT Mahal");
      await contract.connect(kybRegistrar).registerVendor(vendorC.address, "PT Valid");

      const hps = ethers.parseEther("50");
      const bond = ethers.parseEther("1");
      await contract.connect(adminDeployer).createTender("T1", "D", hps, bond, 60, 60, "cid");

      const salt = ethers.id("s");
      await contract
        .connect(vendorA)
        .commitBid(1, buildDomainHash(chainId, contractAddress, 1, vendorA.address, 0n, salt), "", {
          value: bond,
        });
      await contract
        .connect(vendorB)
        .commitBid(
          1,
          buildDomainHash(chainId, contractAddress, 1, vendorB.address, ethers.parseEther("60"), salt),
          "",
          { value: bond }
        );
      await contract
        .connect(vendorC)
        .commitBid(
          1,
          buildDomainHash(chainId, contractAddress, 1, vendorC.address, ethers.parseEther("40"), salt),
          "",
          { value: bond }
        );

      await time.increase(65);

      await expect(contract.connect(vendorA).revealBid(1, 0n, salt)).to.be.revertedWithCustomError(
        contract,
        "ZeroBidAmount"
      );
      await expect(
        contract.connect(vendorB).revealBid(1, ethers.parseEther("60"), salt)
      ).to.be.revertedWithCustomError(contract, "BidExceedsHps");

      await contract.connect(vendorC).revealBid(1, ethers.parseEther("40"), salt);
      await expect(
        contract.connect(vendorC).revealBid(1, ethers.parseEther("40"), salt)
      ).to.be.revertedWithCustomError(contract, "BidAlreadyRevealed");
    });

    it("Should REJECT unauthorized callers on finalizeTender, slashNonRevealer, and cancelTender", async function () {
      const { contract, contractAddress, chainId, adminDeployer, kybRegistrar, buyer2, vendorA } =
        await deployFixture(true);
      const BUYER_ROLE = await contract.BUYER_ROLE();
      await contract.connect(adminDeployer).grantRole(BUYER_ROLE, buyer2.address);
      await contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT A");

      const bond = ethers.parseEther("1");
      await contract
        .connect(adminDeployer)
        .createTender("T1", "D", ethers.parseEther("50"), bond, 60, 60, "cid");

      // Another Buyer who is NOT the creator of Tender #1 cannot cancel/finalize/slash it
      await expect(
        contract.connect(buyer2).cancelTender(1, "Sabotase")
      ).to.be.revertedWithCustomError(contract, "UnauthorizedTenderBuyer");

      const hash = buildDomainHash(
        chainId,
        contractAddress,
        1,
        vendorA.address,
        ethers.parseEther("30"),
        ethers.id("s")
      );
      await contract.connect(vendorA).commitBid(1, hash, "", { value: bond });

      await time.increase(130);

      await expect(contract.connect(buyer2).finalizeTender(1)).to.be.revertedWithCustomError(
        contract,
        "UnauthorizedTenderBuyer"
      );
      await expect(
        contract.connect(buyer2).slashNonRevealer(1, vendorA.address)
      ).to.be.revertedWithCustomError(contract, "UnauthorizedTenderBuyer");
    });
  });

  // ===========================================================================
  // 5. Edge Cases, Settlement Invariants & Protocol Views (5 Tests)
  // ===========================================================================
  describe("5. Edge Cases, Settlement Invariants & Protocol Views", function () {
    it("Should resolve tied lowest bids deterministically by earliest commit bidOrder", async function () {
      const { contract, contractAddress, chainId, adminDeployer, kybRegistrar, vendorA, vendorB } =
        await deployFixture(true);
      await contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT Pertama");
      await contract.connect(kybRegistrar).registerVendor(vendorB.address, "PT Kedua");

      const bond = ethers.parseEther("1");
      await contract
        .connect(adminDeployer)
        .createTender("Tie Test", "D", ethers.parseEther("100"), bond, 60, 60, "cid");

      const samePrice = ethers.parseEther("70");
      const salt = ethers.id("tie");

      await contract
        .connect(vendorA)
        .commitBid(1, buildDomainHash(chainId, contractAddress, 1, vendorA.address, samePrice, salt), "", {
          value: bond,
        });
      await contract
        .connect(vendorB)
        .commitBid(1, buildDomainHash(chainId, contractAddress, 1, vendorB.address, samePrice, salt), "", {
          value: bond,
        });

      await time.increase(65);

      // Vendor B reveals first, Vendor A reveals second -> Vendor A still wins (bidOrder #1 < #2)
      await contract.connect(vendorB).revealBid(1, samePrice, salt);
      await contract.connect(vendorA).revealBid(1, samePrice, salt);

      const t = await contract.getTender(1);
      expect(t.winningVendor).to.equal(vendorA.address);
    });

    it("Should batch-slash all defaulting vendors via slashAllNonRevealers and revert NothingToSlash when none remain", async function () {
      const { contract, contractAddress, chainId, adminDeployer, kybRegistrar, vendorA, vendorB } =
        await deployFixture(true);
      await contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT Default 1");
      await contract.connect(kybRegistrar).registerVendor(vendorB.address, "PT Default 2");

      const bond = ethers.parseEther("2");
      await contract
        .connect(adminDeployer)
        .createTender("Batch Slash", "D", ethers.parseEther("100"), bond, 60, 60, "cid");

      await contract
        .connect(vendorA)
        .commitBid(
          1,
          buildDomainHash(chainId, contractAddress, 1, vendorA.address, ethers.parseEther("50"), ethers.id("a")),
          "",
          { value: bond }
        );
      await contract
        .connect(vendorB)
        .commitBid(
          1,
          buildDomainHash(chainId, contractAddress, 1, vendorB.address, ethers.parseEther("55"), ethers.id("b")),
          "",
          { value: bond }
        );

      await time.increase(130);

      await expect(contract.connect(adminDeployer).slashAllNonRevealers(1)).to.changeEtherBalances(
        [contract, adminDeployer],
        [-bond * 2n, bond * 2n]
      );

      await expect(
        contract.connect(adminDeployer).slashAllNonRevealers(1)
      ).to.be.revertedWithCustomError(contract, "NothingToSlash");
    });

    it("Should protect honest revealers from slashing and block non-revealers from withdrawRefund", async function () {
      const { contract, contractAddress, chainId, adminDeployer, kybRegistrar, vendorA, vendorB } =
        await deployFixture(true);
      await contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT Jujur");
      await contract.connect(kybRegistrar).registerVendor(vendorB.address, "PT Mangkir");

      const bond = ethers.parseEther("2");
      await contract
        .connect(adminDeployer)
        .createTender("T1", "D", ethers.parseEther("100"), bond, 60, 60, "cid");

      const price = ethers.parseEther("80");
      const salt = ethers.id("s");

      await contract
        .connect(vendorA)
        .commitBid(1, buildDomainHash(chainId, contractAddress, 1, vendorA.address, price, salt), "", {
          value: bond,
        });
      await contract
        .connect(vendorB)
        .commitBid(1, buildDomainHash(chainId, contractAddress, 1, vendorB.address, price, salt), "", {
          value: bond,
        });

      await time.increase(65);
      await contract.connect(vendorA).revealBid(1, price, salt);

      await time.increase(65);

      await expect(
        contract.connect(adminDeployer).slashNonRevealer(1, vendorA.address)
      ).to.be.revertedWithCustomError(contract, "CannotSlashRevealedBid");

      await expect(contract.connect(vendorB).withdrawRefund(1)).to.be.revertedWithCustomError(
        contract,
        "BidNotRevealed"
      );
    });

    it("Should allow honest vendors to withdrawRefund after revealDeadline even if Buyer delays finalizeTender and block double refund", async function () {
      const { contract, contractAddress, chainId, adminDeployer, kybRegistrar, vendorA } =
        await deployFixture(true);
      await contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT Jujur");

      const bond = ethers.parseEther("3");
      await contract
        .connect(adminDeployer)
        .createTender("Anti Grief", "D", ethers.parseEther("100"), bond, 60, 60, "cid");

      const price = ethers.parseEther("85");
      const salt = ethers.id("s");
      await contract
        .connect(vendorA)
        .commitBid(1, buildDomainHash(chainId, contractAddress, 1, vendorA.address, price, salt), "", {
          value: bond,
        });

      await time.increase(65);
      await contract.connect(vendorA).revealBid(1, price, salt);

      await time.increase(65);
      // Notice Buyer has NOT called finalizeTender(1) yet — honest vendor can still withdraw refund!
      await expect(contract.connect(vendorA).withdrawRefund(1)).to.changeEtherBalances(
        [contract, vendorA],
        [-bond, bond]
      );

      await expect(contract.connect(vendorA).withdrawRefund(1)).to.be.revertedWithCustomError(
        contract,
        "BondAlreadySettled"
      );
    });

    it("Should support paginated getTenders, getAllTenders, and reject direct native transfers via receive/fallback", async function () {
      const { contract, contractAddress, adminDeployer } = await deployFixture(true);
      const hps = ethers.parseEther("10");
      const bond = ethers.parseEther("1");

      await contract.connect(adminDeployer).createTender("T1", "D1", hps, bond, 60, 60, "c1");
      await contract.connect(adminDeployer).createTender("T2", "D2", hps, bond, 60, 60, "c2");
      await contract.connect(adminDeployer).createTender("T3", "D3", hps, bond, 60, 60, "c3");

      const page = await contract.getTenders(1, 2);
      expect(page.length).to.equal(2);
      expect(page[0].id).to.equal(2n);
      expect(page[1].id).to.equal(3n);

      const emptyPage = await contract.getTenders(5, 2);
      expect(emptyPage.length).to.equal(0);

      const all = await contract.getAllTenders();
      expect(all.length).to.equal(3);

      // Direct native transfer without calldata -> hits receive() -> DirectTransferNotAllowed
      await expect(
        adminDeployer.sendTransaction({ to: contractAddress, value: ethers.parseEther("1") })
      ).to.be.revertedWithCustomError(contract, "DirectTransferNotAllowed");

      // Direct native transfer with unknown calldata -> hits fallback() -> DirectTransferNotAllowed
      await expect(
        adminDeployer.sendTransaction({
          to: contractAddress,
          value: ethers.parseEther("1"),
          data: "0x12345678",
        })
      ).to.be.revertedWithCustomError(contract, "DirectTransferNotAllowed");
    });
  });
});
