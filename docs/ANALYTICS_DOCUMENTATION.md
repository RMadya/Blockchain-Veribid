# Blockchain Analytics dan CRUD Tender

Tab **Blockchain Analytics** menggunakan `tenderCount`, `getTenders` dengan paginasi, dan `eth_getLogs`. Pembacaan tender memakai blok snapshot yang sama dengan batas atas pemindaian log. Log dideduplikasi dengan hash transaksi dan indeks log, lalu timestamp diambil dari blok apabila event tidak menyediakannya. Riwayat dibatasi agar ukuran query RPC terkendali. Nilai dana memakai `BigInt` dalam wei.

## Pemetaan ABI

| Kebutuhan | ABI resmi |
|---|---|
| Fase, komitmen, reveal, dan escrow | `currentPhase`, `totalCommits`, `revealedCount`, `escrowedBonds` |
| Setoran Bid Bond | `BidCommitted.bondDeposited` |
| Refund Bid Bond | `RefundWithdrawn.refundedAmount` |
| Slashing | `NonRevealerSlashed.slashedAmount` |
| Pembaruan metadata | `TenderMetadataUpdated` |

Dasbor menampilkan 11 KPI dan empat grafik. Grafik Bid Bond membagi total escrow menjadi dana yang dapat diklaim, dana yang memenuhi syarat slashing, dan dana escrow lainnya. Refund dan slashing yang sudah dibayar ditampilkan terpisah. Status menggunakan timestamp blok snapshot. Pembatalan membuka klaim seluruh escrow tender. Setelah tenggat Reveal, hanya bid yang sudah reveal dapat diklaim, sementara non-revealer memenuhi syarat slashing oleh buyer atau admin. Riwayat event parsial menampilkan `N/A` untuk jumlah wallet penawar unik, deposito, kelayakan, refund, dan slashing. Total escrow tetap memakai state kontrak.

## Perubahan metadata dan deployment

`updateTenderMetadata` menerima ID, judul, deskripsi, dan CID RKS. Kontrak memeriksa identitas pemilik, `BUYER_ROLE`, fase Commit, dan bahwa jumlah komitmen masih nol. Pembatalan dan refund mengikuti metode resmi yang sudah tersedia.

Deployment ke URL loopback menghasilkan `frontend/abi/VeriBidProcurement.local.json`, yang diabaikan Git. Frontend hanya memuat artefak tersebut jika halaman dan endpoint RPC berada pada loopback. Sebelum mengaktifkan kontrak, aplikasi mencocokkan chain ID RPC dan memeriksa bytecode. Deployment non-lokal tetap menggunakan artefak resmi `frontend/abi/VeriBidProcurement.json`.

## Verifikasi

`npm test` menjalankan 22 tes analytics, 15 tes CRUD, dan 28 tes lifecycle resmi. Seeder `npx hardhat run scripts/seed-analytics-demo.js --network cointmu` berjalan pada deployment loopback yang masih kosong dan menghasilkan enam tender dalam berbagai fase, dengan transaksi komitmen, reveal, finalisasi, refund, slashing, dan pembatalan.

Lihat [petunjuk demo lokal](../README.md#menjalankan-demo-lokal) untuk penyiapan dan [laporan kepatuhan](./REQUIREMENTS_COMPLIANCE_REPORT.md#5-analytics-verification) untuk angka pembanding.
