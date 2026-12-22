# VeriBid Procurement — Decentralized B2B Sealed-Bid Protocol (CointMU Devnet)

**VeriBid Procurement** adalah protokol pengadaan barang/jasa antar-perusahaan (B2B) terdesentralisasi berbasis EVM yang dirancang khusus untuk jaringan **CointMU Devnet (`Chain ID: 1912`)** dan terintegrasi penuh dengan **MetaMask**.

Protokol ini mencegah **kebocoran harga penawaran (*bid leakage*)**, **revisi dokumen pasca-tenggat waktu**, serta **manipulasi penetapan pemenang** menggunakan skema kriptografi *Commit-Reveal*, manajemen jaminan *Bid Bond* (*Slashing* & *Pull-over-Push Refund*), *Role-Based Access Control (RBAC)* OpenZeppelin, dan penguncian dokumen RKS pada IPFS.

---

## Arsitektur 4 Role & 5 Tahap Lelang

### Hak Akses On-Chain (`AccessControl`)
1. `DEFAULT_ADMIN_ROLE` (**Platform Admin**) — otomatis diberikan ke Wallet Dev deployer; mengelola `grantRole` dan `revokeRole`.
2. `VENDOR_REGISTRAR_ROLE` (**KYB Registrar**) — mendaftarkan (`registerVendor`) dan mencabut (`revokeVendor`) perusahaan peserta tender.
3. `BUYER_ROLE` (**Enterprise Buyer**) — otomatis diberikan ke deployer saat konstruktor dan dapat diberikan ke wallet lain; menerbitkan tender, memfinalisasi pemenang, serta men-*slash* vendor mangkir.
4. `VENDOR_ROLE` (**Registered Vendor**) — mengirim penawaran tersegel (`commitBid`), membuka harga asli (`revealBid`), dan menarik pengembalian jaminan (`withdrawRefund`).
5. **Public Auditor (Read-Only)** — menginspeksi daftar tender, mengunduh/menguji keaslian PDF RKS IPFS, memverifikasi hash `keccak256`, dan memantau *Live On-Chain Audit Trail*.

### 5 Tahap Alur Lelang
1. **Tahap 1 — Setup Role:** Admin mengatur otorisasi role (`grantRole` / `revokeRole`) dan KYB Registrar memverifikasi vendor (`registerVendor`).
2. **Tahap 2 — Pembuatan Tender (`createTender`):** Buyer memublikasikan judul, deskripsi, HPS, Bid Bond, durasi *Commit* & *Reveal*, serta CID dokumen RKS IPFS.
3. **Tahap 3 — Fase Commit (`commitBid`):** Vendor menyetor *Bid Bond* dan menyimpan `keccak256(abi.encodePacked(tenderId, vendor, bidAmount, secretSalt))` tanpa membocorkan harga asli, disertai unduhan otomatis bukti JSON.
4. **Tahap 4 — Fase Reveal (`revealBid`):** Setelah batas waktu *Commit* berakhir, vendor membuka harga asli & *Secret Salt* untuk diverifikasi oleh smart contract.
5. **Tahap 5 — Finalisasi (`finalizeTender`, `slashNonRevealer`, `withdrawRefund`):** Penetapan pemenang harga valid terendah, penyitaan *Bid Bond* vendor yang gagal *Reveal*, dan penarikan kembali 100% *Bid Bond* secara mandiri (*Pull-over-Push*) bagi vendor yang jujur melakukan *Reveal*.

---

## Struktur Proyek

```text
.
├── contracts/
│   └── VeriBidProcurement.sol       # Smart contract utama (RBAC, Commit-Reveal, Escrow, Events)
├── scripts/
│   └── deploy.js                    # Script deploy CointMU Devnet & ekspor otomatis ABI ke frontend
├── test/
│   └── VeriBidProcurement.test.js   # Unit test lengkap 5 tahap lelang & keamanan kriptografi
├── frontend/
│   ├── abi/
│   │   └── VeriBidProcurement.json  # Artifact ABI & alamat kontrak hasil deploy.js
│   ├── index.html                   # Antarmuka SPA multi-role responsif
│   ├── style.css                    # Styling komponen korporat, timeline, & badge fase
│   └── app.js                       # Integrasi MetaMask, Ethers.js v6, getCode guard, & IPFS
├── hardhat.config.js                # Konfigurasi jaringan CointMU (Chain ID 1912, EVM Paris)
├── .env.example                     # Template variabel lingkungan kosong yang aman
└── package.json                     # Dependensi proyek & skrip NPM
```

---

## Panduan Konfigurasi & Menjalankan

1. **Instalasi & Pengujian Kontrak**
   ```powershell
   npm install
   npm run compile
   npm test
   ```
2. **Konfigurasi `.env`**
   ```powershell
   Copy-Item .env.example .env
   ```
   Isi `COINTMU_RPC_URL` dan `DEPLOYER_PRIVATE_KEY` (serta opsional `KYB_REGISTRAR_ADDRESS` dan `PINATA_JWT`) pada file `.env`.
3. **Deploy ke CointMU Devnet**
   ```powershell
   npm run deploy
   ```
4. **Menjalankan Frontend**
   ```powershell
   npm run frontend
   ```
   Buka `http://localhost:3000` di browser yang terpasang MetaMask pada jaringan **CointMU Devnet (`Chain ID: 1912`)**.
