const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

/**
 * Tender Management CRUD — verifies the UPDATE path added to close the CRUD gap.
 *
 * Existing coverage (create / read / cancel) lives in VeriBidProcurement.test.js and is
 * intentionally not duplicated here; this suite focuses on `updateTenderMetadata`, its
 * security boundaries, and one end-to-end Create -> Read -> Update -> Cancel flow.
 */
describe("Tender Management CRUD — updateTenderMetadata", function () {
  const Phase = { Commit: 0, Reveal: 1, Awaiting: 2, Finalized: 3, Cancelled: 4 };

  const TITLE = "Pengadaan 50 Unit Enterprise Rack Server & Redundant UPS";
  const UPDATED_TITLE = "Pengadaan 50 Unit Rack Server, Redundant UPS & PDU Terkelola";
  const RKS_CID = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";
  const RKS_CID_V2 = "bafybeib2k3m4n5o6p7q8r9s0t1u2v3w4x5y6z7a8b9c0d1e2f3g4h5i6j7k8l9";
  const PROPOSAL_CID = "bafybeihkoviema7g3gxyt6la7vd5ho32ictqbilu3wnlo3rs7ewhnp7lly";

  const MAX_BUDGET = ethers.parseEther("100");
  const BID_BOND = ethers.parseEther("2");
  const COMMIT_DURATION = 3600;
  const REVEAL_DURATION = 1800;

  const COMMITMENT_TYPEHASH = ethers.id(
    "VeriBidCommitment(uint256 version,uint256 chainId,address contractAddress,uint256 tenderId,address vendor,uint256 amount,bytes32 salt)"
  );

  let veriBid;
  let buyer;
  let otherBuyer;
  let vendorA;
  let vendorB;
  let registrar;
  let outsider;

  async function makeCommitment(tenderId, bidAmount, salt, vendorAddress) {
    const network = await ethers.provider.getNetwork();
    return ethers.keccak256(
      ethers.AbiCoder.defaultAbiCoder().encode(
        ["bytes32", "uint256", "uint256", "address", "uint256", "address", "uint256", "bytes32"],
        [
          COMMITMENT_TYPEHASH,
          1n,
          network.chainId,
          await veriBid.getAddress(),
          tenderId,
          vendorAddress,
          bidAmount,
          salt,
        ]
      )
    );
  }

  async function createTender(title = TITLE, cid = RKS_CID) {
    await (
      await veriBid
        .connect(buyer)
        .createTender(title, "Ruang lingkup awal", MAX_BUDGET, BID_BOND, COMMIT_DURATION, REVEAL_DURATION, cid)
    ).wait();
    return 1n;
  }

  beforeEach(async function () {
    const signers = await ethers.getSigners();
    [buyer, vendorA, vendorB, registrar, otherBuyer, outsider] = signers;

    const Factory = await ethers.getContractFactory("VeriBidProcurement");
    veriBid = await Factory.deploy(registrar.address);
    await veriBid.waitForDeployment();

    await (await veriBid.connect(registrar).registerVendor(vendorA.address, "PT Alpha")).wait();
    await (await veriBid.connect(registrar).registerVendor(vendorB.address, "PT Beta")).wait();

    // A second authorized buyer must still never touch another buyer's tender.
    await (await veriBid.connect(buyer).grantRole(await veriBid.BUYER_ROLE(), otherBuyer.address)).wait();
  });

  // ---------------------------------------------------------------------
  // Create / Read (sanity, not a duplicate of the main suite)
  // ---------------------------------------------------------------------
  describe("Create + Read baseline", function () {
    it("creates a tender that is readable with its metadata and Commit phase", async function () {
      const tenderId = await createTender();
      const tender = await veriBid.getTender(tenderId);

      expect(tender.title).to.equal(TITLE);
      expect(tender.rksCid).to.equal(RKS_CID);
      expect(tender.hps).to.equal(MAX_BUDGET);
      expect(tender.bidBond).to.equal(BID_BOND);
      expect(Number(tender.currentPhase)).to.equal(Phase.Commit);
      expect(await veriBid.tenderCount()).to.equal(1n);

      const page = await veriBid.getTenders(0, 10);
      expect(page.length).to.equal(1);
      expect(page[0].title).to.equal(TITLE);
    });
  });

  // ---------------------------------------------------------------------
  // Update — happy path
  // ---------------------------------------------------------------------
  describe("Update — happy path", function () {
    it("lets the owning buyer correct title and RKS CID before any bid", async function () {
      const tenderId = await createTender();

      await expect(
        veriBid.connect(buyer).updateTenderMetadata(tenderId, UPDATED_TITLE, "Ruang lingkup diperbarui", RKS_CID_V2)
      )
        .to.emit(veriBid, "TenderMetadataUpdated")
        .withArgs(tenderId, buyer.address, UPDATED_TITLE, "Ruang lingkup diperbarui", RKS_CID_V2, (ts) => ts > 0n);

      const tender = await veriBid.getTender(tenderId);
      expect(tender.title).to.equal(UPDATED_TITLE);
      expect(tender.description).to.equal("Ruang lingkup diperbarui");
      expect(tender.rksCid).to.equal(RKS_CID_V2);
    });

    it("leaves financial terms, deadlines, buyer, and phase untouched", async function () {
      const tenderId = await createTender();
      const before = await veriBid.getTender(tenderId);

      await (
        await veriBid.connect(buyer).updateTenderMetadata(tenderId, UPDATED_TITLE, "Ruang lingkup diperbarui", RKS_CID_V2)
      ).wait();
      const after = await veriBid.getTender(tenderId);

      expect(after.hps).to.equal(before.hps);
      expect(after.bidBond).to.equal(before.bidBond);
      expect(after.createdAt).to.equal(before.createdAt);
      expect(after.commitDeadline).to.equal(before.commitDeadline);
      expect(after.revealDeadline).to.equal(before.revealDeadline);
      expect(after.buyer).to.equal(before.buyer);
      expect(after.totalCommits).to.equal(before.totalCommits);
      expect(Number(after.currentPhase)).to.equal(Number(before.currentPhase));
    });

    it("can be applied twice while no bid exists", async function () {
      const tenderId = await createTender();
      await (await veriBid.connect(buyer).updateTenderMetadata(tenderId, "Title v2", "Ruang lingkup diperbarui", RKS_CID_V2)).wait();
      await (await veriBid.connect(buyer).updateTenderMetadata(tenderId, "Title v3", "Ruang lingkup diperbarui", RKS_CID_V2)).wait();

      const tender = await veriBid.getTender(tenderId);
      expect(tender.title).to.equal("Title v3");
    });
  });

  // ---------------------------------------------------------------------
  // Update — authorization (never harm bidders / never unauthorized)
  // ---------------------------------------------------------------------
  describe("Update — access control", function () {
    it("rejects a non-owner admin, another buyer, a vendor, and an outsider", async function () {
      const tenderId = await createTender();
      await (await veriBid.connect(buyer).grantRole(ethers.ZeroHash, registrar.address)).wait();

      for (const caller of [registrar, otherBuyer, vendorA, outsider]) {
        await expect(
          veriBid.connect(caller).updateTenderMetadata(tenderId, "Hacked", "Ruang lingkup diperbarui", RKS_CID_V2)
        )
          .to.be.revertedWithCustomError(veriBid, "UnauthorizedTenderBuyer")
          .withArgs(tenderId, caller.address);
      }

      // State unchanged after the rejected attempts.
      expect((await veriBid.getTender(tenderId)).title).to.equal(TITLE);
    });

    it("rejects a tender owner whose buyer role was revoked", async function () {
      const tenderId = await createTender();
      const role = await veriBid.BUYER_ROLE();
      await (await veriBid.connect(buyer).revokeRole(role, buyer.address)).wait();
      await expect(veriBid.connect(buyer).updateTenderMetadata(tenderId, UPDATED_TITLE, "", RKS_CID_V2))
        .to.be.revertedWithCustomError(veriBid, "AccessControlUnauthorizedAccount")
        .withArgs(buyer.address, role);
    });

    it("reverts for a non-existent tender", async function () {
      await expect(
        veriBid.connect(buyer).updateTenderMetadata(99n, "X", "Ruang lingkup diperbarui", RKS_CID_V2)
      )
        .to.be.revertedWithCustomError(veriBid, "TenderNotFound")
        .withArgs(99n);
    });
  });

  // ---------------------------------------------------------------------
  // Update — sealing rule (totalBids == 0)
  // ---------------------------------------------------------------------
  describe("Update — sealed once bidding starts", function () {
    it("rejects the update after the first sealed commitment", async function () {
      const tenderId = await createTender();
      const salt = ethers.id("salt-a");
      const bidAmount = ethers.parseEther("84.5");
      const commit = await makeCommitment(tenderId, bidAmount, salt, vendorA.address);

      await (
        await veriBid.connect(vendorA).commitBid(tenderId, commit, PROPOSAL_CID, { value: BID_BOND })
      ).wait();

      await expect(
        veriBid.connect(buyer).updateTenderMetadata(tenderId, UPDATED_TITLE, "Ruang lingkup diperbarui", RKS_CID_V2)
      )
        .to.be.revertedWithCustomError(veriBid, "TenderHasBids")
        .withArgs(tenderId);

      // The vendor's sealed bid stands against the ORIGINAL metadata.
      const tender = await veriBid.getTender(tenderId);
      expect(tender.title).to.equal(TITLE);
      expect(tender.rksCid).to.equal(RKS_CID);
      expect(tender.totalCommits).to.equal(1);
    });

    it("rejects the update once the Commit phase is over", async function () {
      const tenderId = await createTender();
      await time.increase(COMMIT_DURATION + 10);

      await expect(
        veriBid.connect(buyer).updateTenderMetadata(tenderId, UPDATED_TITLE, "Ruang lingkup diperbarui", RKS_CID_V2)
      ).to.be.revertedWithCustomError(veriBid, "InvalidTenderPhase");
    });

    it("rejects the update on a cancelled (soft-deleted) tender", async function () {
      const tenderId = await createTender();
      await (await veriBid.connect(buyer).cancelTender(tenderId, "Revisi paket")).wait();

      await expect(
        veriBid.connect(buyer).updateTenderMetadata(tenderId, UPDATED_TITLE, "Ruang lingkup diperbarui", RKS_CID_V2)
      )
        .to.be.revertedWithCustomError(veriBid, "TenderAlreadyCancelled")
        .withArgs(tenderId);
    });

    it("rejects the update on a finalized tender", async function () {
      const tenderId = await createTender();

      const salt = ethers.id("salt-b");
      const bidAmount = ethers.parseEther("90");
      const commit = await makeCommitment(tenderId, bidAmount, salt, vendorB.address);
      await (
        await veriBid.connect(vendorB).commitBid(tenderId, commit, PROPOSAL_CID, { value: BID_BOND })
      ).wait();

      await time.increase(COMMIT_DURATION + 10);
      await (await veriBid.connect(vendorB).revealBid(tenderId, bidAmount, salt)).wait();
      await time.increase(REVEAL_DURATION + 10);
      await (await veriBid.connect(buyer).finalizeTender(tenderId)).wait();

      await expect(
        veriBid.connect(buyer).updateTenderMetadata(tenderId, UPDATED_TITLE, "Ruang lingkup diperbarui", RKS_CID_V2)
      ).to.be.revertedWithCustomError(veriBid, "TenderAlreadyFinalized")
        .withArgs(tenderId);
    });

    it("rejects empty title or empty RKS CID", async function () {
      const tenderId = await createTender();

      await expect(veriBid.connect(buyer).updateTenderMetadata(tenderId, "", "Ruang lingkup diperbarui", RKS_CID_V2))
        .to.be.revertedWithCustomError(veriBid, "EmptyTitle");

      await expect(veriBid.connect(buyer).updateTenderMetadata(tenderId, UPDATED_TITLE, "Ruang lingkup diperbarui", ""))
        .to.be.revertedWithCustomError(veriBid, "EmptyRksCid");
    });
  });

  // ---------------------------------------------------------------------
  // CRUD end-to-end + lifecycle preservation
  // ---------------------------------------------------------------------
  describe("CRUD end-to-end and lifecycle preservation", function () {
    it("Create -> Read -> Update -> Cancel -> Refund keeps the record (soft delete)", async function () {
      // CREATE
      const tenderId = await createTender();

      // READ
      expect((await veriBid.getTender(tenderId)).title).to.equal(TITLE);

      // UPDATE (still zero bids)
      await (
        await veriBid.connect(buyer).updateTenderMetadata(tenderId, UPDATED_TITLE, "Ruang lingkup diperbarui", RKS_CID_V2)
      ).wait();
      expect((await veriBid.getTender(tenderId)).title).to.equal(UPDATED_TITLE);

      // A vendor commits against the updated metadata
      const salt = ethers.id("salt-crud");
      const bidAmount = ethers.parseEther("88");
      const commit = await makeCommitment(tenderId, bidAmount, salt, vendorA.address);
      await (
        await veriBid.connect(vendorA).commitBid(tenderId, commit, PROPOSAL_CID, { value: BID_BOND })
      ).wait();

      // Soft DELETE (cancel) — still allowed in the Commit phase even with bids present
      await expect(veriBid.connect(buyer).cancelTender(tenderId, "Paket ditunda ke triwulan berikutnya"))
        .to.emit(veriBid, "TenderCancelled");

      const cancelled = await veriBid.getTender(tenderId);
      expect(cancelled.cancelled).to.equal(true);
      expect(Number(cancelled.currentPhase)).to.equal(Phase.Cancelled);
      expect(cancelled.title).to.equal(UPDATED_TITLE); // record retained → auditable
      expect(cancelled.totalCommits).to.equal(1); // bid history intact

      // Bidder is made whole immediately after cancellation (pull-over-push refund)
      const contractAddress = await veriBid.getAddress();
      await expect(veriBid.connect(vendorA).withdrawRefund(tenderId))
        .to.changeEtherBalances([vendorA, contractAddress], [BID_BOND, -BID_BOND]);
      expect(await ethers.provider.getBalance(contractAddress)).to.equal(0n);
    });

    it("commit-reveal still works after a metadata update", async function () {
      const tenderId = await createTender();
      await (
        await veriBid.connect(buyer).updateTenderMetadata(tenderId, UPDATED_TITLE, "Ruang lingkup diperbarui", RKS_CID_V2)
      ).wait();

      const salt = ethers.id("salt-reveal");
      const bidAmount = ethers.parseEther("77.7");
      const commit = await makeCommitment(tenderId, bidAmount, salt, vendorA.address);
      await (
        await veriBid.connect(vendorA).commitBid(tenderId, commit, PROPOSAL_CID, { value: BID_BOND })
      ).wait();

      await time.increase(COMMIT_DURATION + 10);
      await expect(veriBid.connect(vendorA).revealBid(tenderId, bidAmount, salt))
        .to.emit(veriBid, "BidRevealed")
        .withArgs(tenderId, vendorA.address, bidAmount, true, (ts) => ts > 0n);

      const tender = await veriBid.getTender(tenderId);
      expect(tender.revealedCount).to.equal(1);
      expect(tender.winningVendor).to.equal(vendorA.address);
      expect(tender.title).to.equal(UPDATED_TITLE);
    });

    it("update does not leak or alter any commitment hash", async function () {
      const tenderId = await createTender();
      const salt = ethers.id("salt-leak");
      const bidAmount = ethers.parseEther("66");
      const commit = await makeCommitment(tenderId, bidAmount, salt, vendorA.address);
      await (
        await veriBid.connect(vendorA).commitBid(tenderId, commit, PROPOSAL_CID, { value: BID_BOND })
      ).wait();

      const bidBefore = await veriBid.getBid(tenderId, vendorA.address);
      // Update must already be rejected at this point (bid exists) …
      await expect(
        veriBid.connect(buyer).updateTenderMetadata(tenderId, UPDATED_TITLE, "Ruang lingkup diperbarui", RKS_CID_V2)
      ).to.be.revertedWithCustomError(veriBid, "TenderHasBids");

      // … and regardless, the sealed bid is byte-for-byte identical.
      const bidAfter = await veriBid.getBid(tenderId, vendorA.address);
      expect(bidAfter.commitmentHash).to.equal(bidBefore.commitmentHash);
      expect(bidAfter.revealed).to.equal(false);
      expect(bidAfter.revealedAmount).to.equal(0n);
      expect(bidAfter.bondDeposited).to.equal(BID_BOND);
    });
  });
});
