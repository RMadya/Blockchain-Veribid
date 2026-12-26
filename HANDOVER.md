# VeriBid submission handover

## Branches and integration

The submission branch is `feature/arya-analytics-crud`, based on `origin/main` at `dc9383e`. It contains Analytics, secure tender metadata CRUD, the Bid Bond breakdown, and Audit Trail polling. The frontend redesign is [PR #1](https://github.com/RMadya/Blockchain-Veribid/pull/1) from `ui/redesign-frontend` at `ffb1bbc`. At submission review, PR #1 was open and GitHub reported conflicts.

The approved combined candidate was tested in a separate workspace using the redesign resolution. It applies the group's keyboard navigation, status strip, IBM Plex typography, shared panel headers, blue palette, and accessible controls to the current workspace. It preserves the current element IDs, role flows, analytics rendering, metadata editor, and audit query logic.

| Conflict | Resolution |
|---|---|
| `frontend/app.js` | Adapt Enter/Space activation, focus restoration, and row spacing to the current catalog and audit renderers. |
| `frontend/index.html` | Apply the group's layout and accessibility markup around the current roles, forms, and Analytics. |
| `frontend/style.css` | Use the group's control and accessibility styles with the current widget selectors and chart styles. |

After the contribution PR is reviewed and merged, the owner of PR #1 can update their branch from the new `main`. Resolve the three frontend files using the tested resolution included in the contribution PR. Review any intervening upstream changes, run `npm test` and the [local demo](./README.md#menjalankan-demo-lokal), then update PR #1 for review. This retains independent attribution and leaves the final merge with the group.

## Verification

- The combined candidate passed all **65 Hardhat tests** on chain ID 31337. The suite covers RBAC/KYB, tender lifecycle and CRUD, commit–reveal, settlement, analytics and accounting.
- The actual CointMU CLI loopback simulator returned chain ID **31337**. Deployment and seeding produced six tenders and 15 CMU in escrow. The exported ABI and live runtime bytecode matched the Solidity 0.8.20 Paris build. The ABI retained all 79 previous entries and added three entries for metadata editing.
- Chrome verified the original app and the approved combined preview, including keyboard selection and focus, eleven KPIs, four charts, bond totals, Audit Trail idle polling, CRUD visibility guards, and the mobile layout. On the isolated CointMU CLI node, Chrome also exercised Admin role grant, KYB registration, offline CID creation, create/edit/cancel, two bid commits, reveal, finalization, non-owner Admin batch slashing, Vendor refund, and external Audit Trail delivery. A local test wallet provider signed the fixture transactions. Earlier MetaMask evidence is recorded in the [compliance report](./REQUIREMENTS_COMPLIANCE_REPORT.md).

## Demo and limitations

Follow the [README](./README.md#menjalankan-demo-lokal) and [presentation guide](./PRESENTATION_GUIDE.md). Local deployment artifacts, dev credentials and backups remain local. Buyer/Admin slashing and vendor refund each require a transaction. Shared CointMU Devnet access and live Pinata upload remain outside the verified scope, alongside the [remaining PRD items](./REQUIREMENTS_COMPLIANCE_REPORT.md#9-remaining-limitations-and-repository-prd-deltas).
