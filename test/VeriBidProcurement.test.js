const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("VeriBidProcurement — 5-Stage Sealed-Bid Protocol Suite", function () {
  async function deployFixture(useSeparateRegistrar = true) {
    const [adminDeployer, kybRegistrar, buyer2, vendorA, vendorB, vendorC, publicAuditor] =
      await ethers.getSigners();

    const Factory = await ethers.getContractFactory("VeriBidProcurement", adminDeployer);
    const initialRegistrar = useSeparateRegistrar ? kybRegistrar.address : ethers.ZeroAddress;
    const contract = await Factory.deploy(initialRegistrar);
    await contract.waitForDeployment();

    return {
      contract,
      adminDeployer,
      kybRegistrar,
      buyer2,
      vendorA,
      vendorB,
      vendorC,
      publicAuditor,
    };
  }

  function buildHash(tenderId, vendorAddr, bidAmountWei, saltBytes32) {
    return ethers.solidityPackedKeccak256(
      ["uint256", "address", "uint256", "bytes32"],
      [tenderId, vendorAddr, bidAmountWei, saltBytes32]
    );
  }

  describe("1. Role Setup & KYB Registry", function () {
    it("Assigns DEFAULT_ADMIN_ROLE and BUYER_ROLE to deployer, and falls back KYB to deployer if zero address", async function () {
      const { contract, adminDeployer } = await deployFixture(false);
      const [isAdmin, isRegistrar, isBuyer, isVendor] = await contract.getUserRoles(
        adminDeployer.address
      );
      expect(isAdmin).to.equal(true);
      expect(isRegistrar).to.equal(true);
      expect(isBuyer).to.equal(true);
      expect(isVendor).to.equal(false);
    });

    it("Allows Admin to grantRole and revokeRole, and KYB Registrar to registerVendor & revokeVendor", async function () {
      const { contract, adminDeployer, kybRegistrar, buyer2, vendorA, publicAuditor } =
        await deployFixture(true);

      const BUYER_ROLE = await contract.BUYER_ROLE();
      await contract.connect(adminDeployer).grantRole(BUYER_ROLE, buyer2.address);
      expect(await contract.hasRole(BUYER_ROLE, buyer2.address)).to.equal(true);

      await contract.connect(adminDeployer).revokeRole(BUYER_ROLE, buyer2.address);
      expect(await contract.hasRole(BUYER_ROLE, buyer2.address)).to.equal(false);

      await expect(
        contract.connect(publicAuditor).registerVendor(vendorA.address, "PT Alpha Digital")
      ).to.be.reverted;

      await expect(
        contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT Alpha Digital")
      ).to.emit(contract, "VendorRegistered");

      let vendors = await contract.getAllVendors();
      expect(vendors.length).to.equal(1);
      expect(vendors[0].companyName).to.equal("PT Alpha Digital");
      expect(vendors[0].isActive).to.equal(true);

      await expect(contract.connect(kybRegistrar).revokeVendor(vendorA.address)).to.emit(
        contract,
        "VendorRevoked"
      );

      vendors = await contract.getAllVendors();
      expect(vendors[0].isActive).to.equal(false);
    });
  });

  describe("2. Full 5-Stage Lifecycle (Create -> Commit -> Reveal -> Finalize, Slash & Pull Refund)", function () {
    it("Executes complete procurement flow cleanly with Pull-over-Push refunds and Non-Revealer slashing", async function () {
      const { contract, adminDeployer, kybRegistrar, vendorA, vendorB, vendorC } =
        await deployFixture(true);

      await contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT Nusantara Infra");
      await contract.connect(kybRegistrar).registerVendor(vendorB.address, "PT Bintang Cloud");
      await contract.connect(kybRegistrar).registerVendor(vendorC.address, "PT Mangkir Jaya");

      const hps = ethers.parseEther("100");
      const bidBond = ethers.parseEther("5");

      await expect(
        contract
          .connect(adminDeployer)
          .createTender(
            "Pengadaan Server Data Center",
            "50 Unit Rackmount Dual Xeon + Garansi 3 Tahun",
            hps,
            bidBond,
            120,
            120,
            "bafybeirksdocumentcid1234567890"
          )
      ).to.emit(contract, "TenderCreated");

      const tenderId = 1;
      const saltA = ethers.id("rahasia-vendor-a");
      const saltB = ethers.id("rahasia-vendor-b");
      const saltC = ethers.id("rahasia-vendor-c");

      const priceA = ethers.parseEther("88");
      const priceB = ethers.parseEther("82.5");
      const priceC = ethers.parseEther("79");

      const hashA = buildHash(tenderId, vendorA.address, priceA, saltA);
      const hashB = buildHash(tenderId, vendorB.address, priceB, saltB);
      const hashC = buildHash(tenderId, vendorC.address, priceC, saltC);

      // Verify Solidity pure helper matches off-chain packed keccak256
      expect(
        await contract.computeCommitmentHash(tenderId, vendorB.address, priceB, saltB)
      ).to.equal(hashB);

      // Stage 3: Commit
      await contract
        .connect(vendorA)
        .commitBid(tenderId, hashA, "bafybeiproposalA", { value: bidBond });
      await contract
        .connect(vendorB)
        .commitBid(tenderId, hashB, "bafybeiproposalB", { value: bidBond });
      await contract.connect(vendorC).commitBid(tenderId, hashC, "", { value: bidBond });

      // Advance past commitDeadline into Reveal phase
      await time.increase(125);

      // Stage 4: Reveal (Vendor A & B reveal honestly; Vendor C defaults/fails to reveal)
      await contract.connect(vendorA).revealBid(tenderId, priceA, saltA);
      await contract.connect(vendorB).revealBid(tenderId, priceB, saltB);

      // Advance past revealDeadline into Finalization phase
      await time.increase(125);

      // Stage 5: Finalize, Slash Non-Revealer (Vendor C), Pull-over-Push Refund (Vendor A & B)
      await expect(contract.connect(adminDeployer).finalizeTender(tenderId))
        .to.emit(contract, "TenderFinalized")
        .withArgs(
          tenderId,
          vendorB.address,
          priceB,
          2,
          3,
          (ts) => ts > 0n
        );

      // Slash non-revealing Vendor C -> Bid Bond transferred to Buyer
      await expect(
        contract.connect(adminDeployer).slashNonRevealer(tenderId, vendorC.address)
      ).to.changeEtherBalances([contract, adminDeployer], [-bidBond, bidBond]);

      // Honest vendors A & B withdraw their 100% Bid Bond refunds
      await expect(contract.connect(vendorA).withdrawRefund(tenderId)).to.changeEtherBalances(
        [contract, vendorA],
        [-bidBond, bidBond]
      );
      await expect(contract.connect(vendorB).withdrawRefund(tenderId)).to.changeEtherBalances(
        [contract, vendorB],
        [-bidBond, bidBond]
      );

      const finalView = await contract.getTender(tenderId);
      expect(finalView.finalized).to.equal(true);
      expect(finalView.winningVendor).to.equal(vendorB.address);
      expect(finalView.winningBid).to.equal(priceB);
      expect(finalView.escrowedBonds).to.equal(0n);
    });
  });

  describe("3. Cryptographic & Security Guards", function () {
    it("Rejects price tampering, wrong salt, over-HPS bids, buyer self-bidding, and double withdrawals", async function () {
      const { contract, adminDeployer, kybRegistrar, vendorA, vendorB } =
        await deployFixture(true);

      await contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT Vendor A");
      await contract.connect(kybRegistrar).registerVendor(vendorB.address, "PT Vendor B");
      // Even if buyer somehow gets VENDOR_ROLE, buyer cannot bid on own tender
      await contract.connect(kybRegistrar).registerVendor(adminDeployer.address, "Buyer Self");

      const hps = ethers.parseEther("50");
      const bond = ethers.parseEther("2");
      await contract
        .connect(adminDeployer)
        .createTender("Tender Jaringan", "Upgrade Core Switch", hps, bond, 60, 60, "bafyrks1");

      const saltA = ethers.id("salt-a");
      const realPriceA = ethers.parseEther("45");
      const overHpsPriceB = ethers.parseEther("60");
      const hashA = buildHash(1, vendorA.address, realPriceA, saltA);
      const hashB = buildHash(1, vendorB.address, overHpsPriceB, saltA);

      await expect(
        contract.connect(adminDeployer).commitBid(1, hashA, "", { value: bond })
      ).to.be.revertedWithCustomError(contract, "BuyerCannotBidOnOwnTender");

      await expect(
        contract.connect(vendorA).commitBid(1, hashA, "", { value: ethers.parseEther("1") })
      ).to.be.revertedWithCustomError(contract, "IncorrectBidBond");

      await contract.connect(vendorA).commitBid(1, hashA, "", { value: bond });
      await contract.connect(vendorB).commitBid(1, hashB, "", { value: bond });

      // Premature reveal rejected
      await expect(
        contract.connect(vendorA).revealBid(1, realPriceA, saltA)
      ).to.be.revertedWithCustomError(contract, "InvalidTenderPhase");

      await time.increase(65);

      // Tampered price rejected
      await expect(
        contract.connect(vendorA).revealBid(1, ethers.parseEther("40"), saltA)
      ).to.be.revertedWithCustomError(contract, "CommitmentMismatch");

      // Bid exceeding HPS rejected
      await expect(
        contract.connect(vendorB).revealBid(1, overHpsPriceB, saltA)
      ).to.be.revertedWithCustomError(contract, "BidExceedsHps");

      // Honest reveal succeeds
      await contract.connect(vendorA).revealBid(1, realPriceA, saltA);

      await time.increase(65);

      // Cannot slash honest revealed vendor
      await expect(
        contract.connect(adminDeployer).slashNonRevealer(1, vendorA.address)
      ).to.be.revertedWithCustomError(contract, "CannotSlashRevealedBid");

      // Non-revealing vendor cannot withdraw refund
      await expect(contract.connect(vendorB).withdrawRefund(1)).to.be.revertedWithCustomError(
        contract,
        "BidNotRevealed"
      );

      // Honest vendor withdraws once; second attempt reverts
      await contract.connect(vendorA).withdrawRefund(1);
      await expect(contract.connect(vendorA).withdrawRefund(1)).to.be.revertedWithCustomError(
        contract,
        "BondAlreadySettled"
      );
    });

    it("Resolves tied lowest prices deterministically by earliest commit order", async function () {
      const { contract, adminDeployer, kybRegistrar, vendorA, vendorB } =
        await deployFixture(true);

      await contract.connect(kybRegistrar).registerVendor(vendorA.address, "PT Pertama");
      await contract.connect(kybRegistrar).registerVendor(vendorB.address, "PT Kedua");

      const hps = ethers.parseEther("100");
      const bond = ethers.parseEther("1");
      await contract
        .connect(adminDeployer)
        .createTender("Tender Seri", "Uji Tie Breaker", hps, bond, 60, 60, "bafytie");

      const samePrice = ethers.parseEther("75");
      const salt = ethers.id("tie-salt");

      // Vendor A commits first (#1), Vendor B commits second (#2)
      await contract
        .connect(vendorA)
        .commitBid(1, buildHash(1, vendorA.address, samePrice, salt), "", { value: bond });
      await contract
        .connect(vendorB)
        .commitBid(1, buildHash(1, vendorB.address, samePrice, salt), "", { value: bond });

      await time.increase(65);

      // Even though Vendor B reveals BEFORE Vendor A, Vendor A must win because bidOrder #1 < #2
      await contract.connect(vendorB).revealBid(1, samePrice, salt);
      await contract.connect(vendorA).revealBid(1, samePrice, salt);

      const t = await contract.getTender(1);
      expect(t.winningVendor).to.equal(vendorA.address);
    });
  });
});
