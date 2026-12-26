# Product Requirements Document (PRD)
## VeriBid v2.0 — Enterprise Sealed-Bid B2B Procurement Portal

| Metadata | Detail |
| :--- | :--- |
| **Nama Produk** | VeriBid — Enterprise Sealed-Bid B2B Procurement DApp |
| **Versi Dokumen** | `v2.0` (Pengembangan Portal Enterprise di atas Smart Contract `v1.0`) |
| **Tanggal** | 15 Desember 2026 |
| **Status** | Draft — Siap Review & Eksekusi |
| **Tech Stack Utama** | Solidity `^0.8.20` (OpenZeppelin), Hardhat, IPFS (Pinata REST API & Offline SHA-256), HTML5, Tailwind CSS, Vanilla JS (ES6+), `ethers.js` v6 |
| **Target Jaringan** | CointMU Devnet (`Chain ID: 1912`) & Hardhat Localhost (`Chain ID: 31337`) |
| **Referensi Kode Inti** | `contracts/VeriBidProcurement.sol`, `frontend/index.html`, `frontend/app.js` |

---

## 1. Ringkasan Eksekutif (Executive Summary)

### 1.1 Pernyataan Masalah
Proses pengadaan barang dan jasa antar-perusahaan (*B2B E-Procurement*) konvensional yang bergantung pada basis data terpusat rentan terhadap tiga risiko integritas utama: **(1) kebocoran harga penawaran (*bid leakage*)** kepada kompetitor sebelum penutupan tender, **(2) kolusi revisi dokumen teknis atau harga pasca-tenggat waktu**, serta **(3) manipulasi penetapan pemenang** secara sepihak oleh panitia pengadaan.

Meskipun fondasi *smart contract* `contracts/VeriBidProcurement.sol` telah mengimplementasikan kriptografi *Commit-Reveal*, *escrow Bid Bond*, *slashing*, dan *Role-Based Access Control (RBAC)* dengan sangat solid (28 *unit test* lulus), antarmuka web saat ini (`frontend/index.html`) masih berupa konsol prototipe satu halaman yang menumpuk seluruh fungsi, menyembunyikan beberapa kapabilitas penting kontrak, dan belum menyediakan alat pembuktian visual yang utuh bagi pengguna maupun pengawas (*auditor*).

### 1.2 Solusi yang Diusulkan
**VeriBid v2.0** mentransformasi antarmuka web menjadi **Portal E-Procurement B2B Kelas Enterprise** berbasis *Single-Page Application (SPA)* multi-menu yang tetap ringan (**HTML5 + Tailwind CSS + Vanilla JS + Ethers.js v6**) dan **100% kompatibel dengan smart contract saat ini**. Pembaruan ini menghadirkan pemisahan ruang kerja (*workspace*) berbasis peran secara tegas, **Verifikator Anti-Revisi Dokumen PDF**, fitur cadangan **Tiket Rahasia Penawaran (*Sealed-Bid Keycard `.json`*)**, **Direktori & Batch Onboarding KYB Vendor**, **Grafik Efisiensi HPS & Berita Acara Pemenang Digital**, serta pelengkap **12 Event Audit Trail** beserta simulator waktu untuk pengujian lokal.

### 1.3 Target Metrik Keberhasilan (Success Metrics)

| Metrik | Target Keberhasilan | Metode Pengukuran |
| :--- | :--- | :--- |
| **Paritas Fitur Smart Contract** | `100%` fungsi & *event* publik kontrak terekspos di UI | Audit pemetaan fungsi `VeriBidProcurement.sol` terhadap UI |
| **Zero Data-Loss Secret Commit** | `0` kasus gagal *Reveal* akibat kehilangan `localStorage` | Tersedianya fitur ekspor & impor *Keycard* `.json` tervalidasi |
| **Verifikasi Anti-Tamper Dokumen** | `< 2 detik` untuk memvalidasi keaslian PDF RKS/Proposal di sisi klien | Uji hash SHA-256 lokal vs CID *on-chain* pada modal verifikator |
| **Stabilitas Regresi Kontrak** | `28 / 28` *unit test* tetap lulus (`100% pass`) | Eksekusi `npm test` pada Hardhat |
| **Kelancaran Demo End-to-End** | `< 5 menit` simulasi penuh 4-fase dari KYB hingga Finalisasi/Slashing | Uji skenario sidang di Hardhat Localhost (`31337`) & CointMU (`1912`) |

---

## 2. Analisis Masalah & Kesenjangan MVP Saat Ini (Gap Analysis)

| Area | Kondisi MVP Saat Ini (`v1.0`) | Kebutuhan Portal Enterprise (`v2.0`) |
| :--- | :--- | :--- |
| **Struktur Navigasi** | Seluruh komponen ditumpuk dalam 1 layar; saat wallet belum punya role, 70% layar tampak kosong. | Navigasi 5-Tab terstruktur (*Overview*, *Bursa Tender*, *Workspace Peran*, *Pusat Audit*, *Audit Trail*). |
| **Pemisahan Wewenang KYB** | Form `registerVendor` digabung di dalam `#panel-buyer`, membingungkan prinsip independensi KYB. | **KYB Registrar & Admin Governance Console** dipisah ke ruang kerja khusus beserta tabel Direktori Vendor. |
| **Fungsi Kontrak Tersembunyi** | `batchRegisterVendors`, `revokeVendor`, `grantBuyerRole`, `revokeBuyerRole`, `rotateVendorRegistrar` belum ada di UI. | Seluruh fungsi manajemen KYB dan tata kelola *multi-buyer* tersedia sesuai *role* wallet aktif. |
| **Keamanan Penyimpanan Salt** | *Secret salt* & harga hanya disimpan di `localStorage` browser; rawan hilang & menyebabkan vendor terkena *slash*. | Fitur **Unduh & Impor *Sealed-Bid Keycard* (`.json`)** saat fase *Commit* dan *Reveal*. |
| **Penanganan Dokumen IPFS** | Mode *Offline CID* (`bafybeidemo...`) tetap diarahkan ke URL gateway Pinata sehingga menghasilkan `404`. | **Modal Preview & Verifikator Dokumen PDF**: preview langsung untuk CID IPFS asli, kartu bukti SHA-256 untuk *Offline CID*, dan fitur *drop PDF* untuk uji anti-revisi. |
| **Kalkulator Public Auditor** | Hanya menampilkan string hash mentah tanpa pembanding; teks formula di UI belum mencerminkan *domain separation* kontrak. | Dropdown pilih Tender & Vendor untuk **membandingkan otomatis** hash hasil hitung vs `commitmentHash` *on-chain* (`COCOK` / `TIDAK COCOK`) + tampilan parameter *domain-separated* lengkap. |
| **Cakupan Event Audit Trail** | Hanya membaca 8 *event*; melewatkan `VendorRevoked`, `VendorRegistrarUpdated`, `BuyerAuthorized`, `BuyerRevoked`. | Membaca **seluruh 12 *event*** kontrak, lengkap dengan modal detail transaksi, pencarian teks, dan **Ekspor CSV**. |
| **UX Pembatalan & Hasil Tender** | Pembatalan memakai `window.prompt()` kaku; hasil akhir hanya teks banner singkat. | Modal konfirmasi alasan pembatalan resmi, **Grafik Perbandingan Harga vs Pagu**, dan **Cetak Berita Acara Pemenang**. |

---

## 3. Persona Pengguna & Matriks RBAC On-Chain

Sistem menegakkan *Separation of Duties* secara kriptografis melalui OpenZeppelin `AccessControl`: satu alamat wallet **tidak boleh** merangkap peran yang berkonflik (misalnya *Buyer* sekaligus *Vendor*, atau *Buyer* sekaligus *KYB Registrar*).

| Persona | Role On-Chain | Tanggung Jawab Utama | Pembatasan Akses (Security Guard) |
| :--- | :--- | :--- | :--- |
| **Platform Admin** | `DEFAULT_ADMIN_ROLE` | Mengotorisasi/mencabut *Enterprise Buyer* tambahan dan merotasi pejabat *KYB Registrar*. | Tidak dapat mendaftarkan vendor secara langsung (`UseVendorRegistryFunctions`). |
| **KYB Vendor Registrar** | `VENDOR_REGISTRAR_ROLE` | Memverifikasi legalitas perusahaan dan mendaftarkan/mencabut `VENDOR_ROLE` (tunggal maupun *batch*). | Wajib independen (berbeda dari *Buyer* & *Vendor*); pencabutan vendor tidak membatalkan bid yang sudah terlanjur *commit* (anti-sensor). |
| **Enterprise Buyer** | `BUYER_ROLE` | Membuat paket tender + RKS IPFS, membatalkan tender (khusus fase *Commit*), menetapkan pemenang (*finalize*), dan men-*slash* vendor mangkir. | Dilarang keras ikut menawar di tender sendiri maupun tender *Buyer* lain (`notBuyer`). |
| **Registered Vendor** | `VENDOR_ROLE` | Mengunggah proposal teknis tanpa harga, menyetor *Bid Bond* + *Sealed Commit*, membuka harga di fase *Reveal*, dan menarik kembali *Bid Bond* (*Pull-over-Push*). | Hanya dapat menawar bila memiliki `VENDOR_ROLE` aktif; harga > Pagu ditolak saat *Reveal*. |
| **Public Auditor** | *Permissionless (Read-Only)* | Menginspeksi seluruh paket tender, memverifikasi kecocokan *commitment hash* matematis, menguji keaslian PDF terhadap CID, dan mengaudit log transaksi. | Tanpa hak tulis (*write*) ke *smart contract*. |

---

## 4. Ruang Lingkup Produk (Scope & MoSCoW Prioritization)

### 4.1 In-Scope (Dalam Ruang Lingkup `v2.0`)
- **Must Have (`P0` — Inti Produk & Paritas Penuh Smart Contract):**
  - Arsitektur SPA 5-Tab responsif dengan indikator jaringan, *auto-switch* MetaMask (`1912` & `31337`), dan deteksi *role* dinamis.
  - Ruang kerja terpisah untuk **Enterprise Buyer**, **Registered Vendor**, dan **KYB Registrar / Admin Governance**.
  - Implementasi penuh UI `batchRegisterVendors`, `revokeVendor`, `grantBuyerRole`, `revokeBuyerRole`, dan `rotateVendorRegistrar`.
  - Fitur **Ekspor & Impor *Sealed-Bid Keycard* (`.json`)** terintegrasi di form *Commit* dan *Reveal*.
  - Pembaruan **Public Auditor Hash Verifier** dengan pencocokan otomatis terhadap `commitmentHash` *on-chain* serta visualisasi parameter *domain-separation*.
  - Pembacaan lengkap **12 Smart Contract Events** di *Live Audit Trail* + modal pembatalan tender menggantikan `window.prompt()`.
- **Should Have (`P1` — Pembuktian Integritas & Visualisasi Eksekutif):**
  - **Verifikator Anti-Revisi Dokumen PDF** (hitung SHA-256 di browser untuk membuktikan keaslian file terhadap *Offline CID* / metadata dokumen) & Modal Preview PDF untuk CID Pinata.
  - **Dashboard Analitik Pengadaan**: kartu KPI efisiensi anggaran (% penghematan dari Pagu HPS), rasio kepatuhan vendor, dan **Grafik Batang Perbandingan Bid vs Pagu** pada tender yang telah dibuka.
  - Generator **Berita Acara Penetapan Pemenang (*Digital Award Certificate*)** siap cetak (`window.print()` / tampilan dokumen resmi berisi TxHash, Blok, Pemenang, Nilai Kontrak, dan CID).
  - Fitur **Ekspor CSV / JSON** untuk tabel *Audit Trail*.
- **Could Have (`P2` — Akselerator Simulasi & Sidang Demo):**
  - **Devnet Simulation Drawer** (aktif otomatis hanya pada `Chain ID 31337`): tombol *Fast-Forward Waktu Blockchain* (`evm_increaseTime` + `evm_mine`) untuk melompati batas waktu *Commit*/*Reveal* secara instan saat pengujian/presentasi, serta daftar salin cepat alamat akun demo.

### 4.2 Out-of-Scope (Di Luar Ruang Lingkup `v2.0`)
- Perubahan *breaking* pada struktur penyimpanan (*storage layout*) atau tanda tangan fungsi `VeriBidProcurement.sol` yang merusak kompatibilitas 28 *unit test* eksisting.
- Server *backend* atau *database* relasional terpusat (seluruh state tetap murni *on-chain* + IPFS + penyimpanan lokal sisi klien).
- Pembayaran nilai kontrak proyek penuh (*milestone project escrow*) di luar jaminan *Bid Bond* tender.
- Integrasi *Zero-Knowledge Proof* (ZK-SNARKs) pengganti skema *Commit-Reveal*.

---

## 5. Arsitektur Informasi & Desain Pengalaman Pengguna (IA & UX)

```mermaid
flowchart TD
    TopBar["Header Global (Brand, Network Switcher 1912/31337, Role Badge, Settings, MetaMask)"]
    NavTabs["Navigasi Utama SPA (5 Menu + Context Indicator)"]

    TopBar --> NavTabs
    NavTabs --> Tab1["1. Ringkasan & Alur Protokol"]
    NavTabs --> Tab2["2. Bursa & Inspektor Tender"]
    NavTabs --> Tab3["3. Workspace Peran (RBAC)"]
    NavTabs --> Tab4["4. Verifikator Kriptografi & PDF"]
    NavTabs --> Tab5["5. Live Audit Trail (12 Events)"]

    Tab1 --> T1A["KPI Eksekutif & Rasio Efisiensi HPS"]
    Tab1 --> T1B["Panduan Visual Interaktif 4-Fase Commit-Reveal"]

    Tab2 --> T2A["Katalog Tender (Search, Filter Fase, Sortir)"]
    Tab2 --> T2B["Detail Inspector (Timeline, Leaderboard Grafik Bid, Aksi Kontekstual)"]
    T2B --> ModalPDF["Modal Preview PDF / Bukti SHA-256"]
    T2B --> ModalAward["Modal Cetak Berita Acara Pemenang"]

    Tab3 --> WBuyer["Buyer Console (Buat Tender, Preset Waktu, Tender Saya)"]
    Tab3 --> WVendor["Vendor Workspace (Status Ikut Serta, Commit + Keycard JSON, Reveal + Uji Curang, Refund)"]
    Tab3 --> WReg["KYB & Admin Console (Direktori Vendor, Batch Register, Revoke, Multi-Buyer)"]

    Tab4 --> T4A["On-Chain Commitment Hash Matcher"]
    Tab4 --> T4B["Drag-and-Drop PDF Anti-Tampering Checker"]

    Tab5 --> T5A["Filter Event, Tender ID, & Pencarian Aktor"]
    Tab5 --> T5B["Modal Detail Transaksi & Export CSV"]
```

### Rincian Tampilan Tiap Menu
1. **Tab 1 — Ringkasan & Alur Protokol (*Executive Overview*)**:
   - **Baris KPI Utama**: Total Paket Tender, Total *Bid Bond* Terkunci di *Escrow*, **Total Penghematan Anggaran (HPS vs Pemenang)**, dan **Tingkat Kejujuran Reveal (%)**.
   - **Diagram Alur 4-Fase Interaktif**: Kartu edukatif yang menjelaskan bagaimana VeriBid mencegah kebocoran harga di Fase 2, mengunci dokumen di IPFS, memverifikasi hash di Fase 3, dan mengeksekusi *Refund/Slashing* di Fase 4.
   - **Daftar Tender Terbaru & Aktivitas Terakhir**: Cuplikan cepat untuk langsung melompat ke tender aktif.
2. **Tab 2 — Bursa & Inspektor Paket Tender (*Tender Marketplace*)**:
   - **Toolbar Eksplorasi**: Input pencarian judul/ID tender, *filter pills* status fase (`Semua`, `Commit`, `Reveal`, `Menunggu Finalisasi`, `Finalized`, `Cancelled`), dan pengurutan (*Terbaru*, *Pagu Tertinggi*, *Segera Berakhir*).
   - **Panel Inspektor Mendalam**:
     - *Visual Progress Countdown* tersinkronisasi dengan `block.timestamp`.
     - **Grafik Perbandingan Penawaran vs Pagu HPS**: Bar visual persentase harga tiap vendor yang sudah *reveal* terhadap `maxBudget`, disertai lencana `Urutan Commit #1, #2` (penentu *tie-breaker*) dan lencana `★ Kandidat/Pemenang Terendah`.
     - Tombol **Lihat / Uji Dokumen RKS & Proposal** serta tombol **Cetak Berita Acara Pemenang** (saat `finalized == true`).
3. **Tab 3 — Workspace Peran (*Role-Adaptive Console*)**:
   - **Buyer Console**: Form pembuatan tender dengan tombol *preset* durasi (`Demo Cepat 60d`, `Standar Demo 90d`, `5 Menit`, `1 Jam`), validasi rasio *Bid Bond* terhadap Pagu, dan ringkasan tender milik Buyer aktif.
   - **Vendor Workspace**: Kartu *"Partisipasi Tender Saya"* (menampilkan tender mana yang sudah di-*commit* oleh wallet ini dan mengingatkan jika sudah masuk waktunya *Reveal* atau *Withdraw Bond*), kalkulator *Sealed Commit*, tombol **Unduh Keycard `.json`**, tombol **Impor Keycard `.json`** saat *Reveal*, serta panel *Simulasi Uji Kecurangan* (`CommitmentMismatch`).
   - **KYB & Admin Governance Console**: Tabel **Direktori Vendor Terdaftar** (direkonstruksi dari event `VendorRegistered` & `VendorRevoked` serta status live `hasRole`), form registrasi tunggal, form **Batch Register (multi-baris `alamat, nama PT`)**, tombol **Cabut Izin (`revokeVendor`)**, serta kartu Admin untuk **Otorisasi/Cabut Buyer** & **Rotasi KYB Registrar**.
4. **Tab 4 — Pusat Audit Publik (*Cryptographic & Document Verifier*)**:
   - **Verifikator Hash Komitmen On-Chain**: Pilih Tender & Vendor terdaftar -> sistem memuat `commitmentHash` langsung dari blockchain -> masukkan klaim harga & *salt* -> tampilkan lencana status hijau **`TERVERIFIKASI IDENTIK DENGAN ON-CHAIN`** atau merah **`HASH TIDAK COCOK`** beserta rincian 7 parameter *domain-separated*.
   - **Verifikator Keaslian File PDF (Anti-Revisi)**: Unggah file PDF lokal -> hitung SHA-256 secara *client-side* -> cocokkan dengan *Offline CID* (`bafybeidemo<sha256_prefix>`) atau tampilkan sidik jari SHA-256 penuh untuk pencocokan dokumen tender.
5. **Tab 5 — Live On-Chain Audit Trail**:
   - Tabel *immutable logs* untuk seluruh **12 event kontrak**, dilengkapi filter jenis *event*, nomor Tender, pencarian alamat/teks, salin *Tx Hash*, modal rincian blok/gas, dan tombol **Unduh CSV Audit**.

---

## 6. User Stories & Kriteria Penerimaan (Acceptance Criteria)

| ID | User Story | Kriteria Penerimaan (Acceptance Criteria) |
| :--- | :--- | :--- |
| **US-01** | Sebagai **KYB Registrar**, saya ingin mendaftarkan banyak vendor sekaligus dan melihat direktori vendor aktif agar proses *onboarding* pra-tender cepat dan teraudit. | - Tersedia tabel vendor beserta nama PT dan status `Aktif` / `Dicabut`.<br>- Input *batch* (`address, Nama PT` per baris) memanggil `batchRegisterVendors` dalam 1 transaksi.<br>- Tombol `Cabut Akses` memanggil `revokeVendor` dan memperbarui status tabel. |
| **US-02** | Sebagai **Platform Admin**, saya ingin menambah akun *Enterprise Buyer* unit bisnis lain dan merotasi akun *KYB Registrar* jika diperlukan. | - Form khusus `DEFAULT_ADMIN_ROLE` dapat memanggil `grantBuyerRole`, `revokeBuyerRole`, dan `rotateVendorRegistrar`.<br>- Error `ConflictingRoles` diterjemahkan ke bahasa Indonesia yang jelas bila alamat target sudah memegang role lain. |
| **US-03** | Sebagai **Enterprise Buyer**, saya ingin menerbitkan tender dengan dokumen RKS PDF dan memantau seluruh penawaran masuk hingga penetapan pemenang. | - Mendukung upload PDF ke Pinata maupun mode *Offline CID* SHA-256.<br>- Tersedia *preset* durasi fase *Commit* dan *Reveal*.<br>- Pembatalan tender menggunakan modal input alasan resmi (`cancelTender`).<br>- Setelah *finalize*, tersedia tampilan **Berita Acara Pemenang** siap cetak. |
| **US-04** | Sebagai **Registered Vendor**, saya ingin menyetor *Bid Bond* dan mengirim harga tersegel sekaligus mengunduh file cadangan rahasia agar saya tidak kehilangan akses *Reveal*. | - Harga asli dihitung lokal menjadi *domain-separated hash* tanpa dikirim ke blockchain.<br>- Tersedia tombol **Unduh Keycard (`.json`)** berisi `chainId`, `contractAddress`, `tenderId`, `vendor`, `bidAmountEther`, `secretSaltBytes32`, dan `commitmentHash`. |
| **US-05** | Sebagai **Registered Vendor**, saya ingin melihat notifikasi tender mana yang wajib segera saya *Reveal* dan dapat mengimpor file *Keycard* `.json` untuk membuka penawaran atau menarik kembali *Bid Bond*. | - Daftar *"Partisipasi Saya"* menandai tender berstatus `Wajib Reveal Sekarang` atau `Siap Klaim Refund`.<br>- Fitur *Impor Keycard* mengisi otomatis harga & *salt* secara akurat untuk `revealBid`.<br>- Mode *Simulasi Curang* tetap tersedia untuk mendemonstrasikan penolakan `CommitmentMismatch`. |
| **US-06** | Sebagai **Enterprise Buyer**, saya ingin menyita (*slash*) *Bid Bond* vendor yang tidak melakukan *Reveal* hingga tenggat berakhir sebagai kompensasi wanprestasi. | - Tombol `Slash` per vendor (`slashBidBond`) maupun `Slash Semua Vendor Mangkir` (`slashAllNonRevealed`) hanya muncul setelah `revealDeadline` terlewati pada vendor dengan `revealed == false`. |
| **US-07** | Sebagai **Public Auditor**, saya ingin memverifikasi secara independen bahwa harga pemenang memang sesuai komitmen awal dan dokumen PDF RKS/Proposal belum direvisi. | - Pemilih Tender + Vendor menampilkan `commitmentHash` dari kontrak dan memvalidasi kecocokan hasil hitung lokal secara instan.<br>- Alat uji PDF menghitung SHA-256 lokal di browser dan memvalidasi kecocokannya terhadap *Offline CID* yang tercatat di tender/bid. |
| **US-08** | Sebagai **Presenter / Penguji Lokal**, saya ingin mempercepat waktu blok pada Hardhat Localhost agar tidak perlu menunggu hitung mundur saat menguji transisi fase. | - Panel *DevLab* hanya muncul jika `chainId === 31337`.<br>- Tombol `+30 Detik`, `+90 Detik`, dan `Majukan Lewati Deadline Aktif` memanggil RPC `evm_increaseTime` + `evm_mine` lalu me-*refresh* state UI otomatis. |

---

## 7. Spesifikasi Kebutuhan Fungsional & Pemetaan Kontrak

| ID | Kebutuhan Fungsional | Prioritas | Pemetaan Kontrak / Teknis |
| :--- | :--- | :---: | :--- |
| **FR-01** | Koneksi MetaMask, deteksi `chainId`, dan tombol pindah/tambah jaringan otomatis (`1912` & `31337`). | `P0` | `eth_requestAccounts`, `wallet_switchEthereumChain`, `wallet_addEthereumChain` |
| **FR-02** | Deteksi otomatis 4 status hak akses (*Admin*, *Buyer*, *Vendor*, *KYB Registrar*, atau *Public Auditor*). | `P0` | `getRoleStatus(addr)`, `hasRole(VENDOR_REGISTRAR_ROLE, addr)`, `vendorCompanyNames(addr)` |
| **FR-03** | Pembuatan tender beserta pencatatan CID RKS, pagu, *Bid Bond*, dan durasi fase. | `P0` | `createTender(title, rksCid, maxBudget, bidBond, commitDur, revealDur)` |
| **FR-04** | Pembatalan tender dengan modal alasan yang diaudit (hanya selama fase *Commit*). | `P0` | `cancelTender(tenderId, reason)` |
| **FR-05** | Registrasi vendor KYB tunggal, *batch*, pencabutan vendor, dan rekonstruksi direktori vendor. | `P0` | `registerVendor`, `batchRegisterVendors`, `revokeVendor` + events `VendorRegistered` / `VendorRevoked` |
| **FR-06** | Manajemen tata kelola *multi-buyer* dan rotasi pejabat *KYB Registrar*. | `P0` | `grantBuyerRole`, `revokeBuyerRole`, `rotateVendorRegistrar`, `vendorRegistrar()` |
| **FR-07** | Kalkulasi *Sealed Commit* sisi klien, penyetoran *Bid Bond*, penyimpanan `localStorage`, & ekspor *Keycard `.json`*. | `P0` | `commitBid(tenderId, commitmentHash, proposalCid)` (`payable`) |
| **FR-08** | Pembukaan penawaran (*Reveal*) via `localStorage`, impor *Keycard `.json`*, atau mode simulasi uji curang. | `P0` | `revealBid(tenderId, bidAmountWei, secretSaltBytes32)` |
| **FR-09** | Penetapan pemenang resmi dan pencetakan **Berita Acara Pemenang Digital**. | `P0` | `finalizeTender(tenderId)` + data event `TenderFinalized` |
| **FR-10** | Penarikan mandiri *Bid Bond* (*Pull-over-Push*) bagi vendor jujur atau pada tender batal. | `P0` | `withdrawBidBond(tenderId)` |
| **FR-11** | Penyitaan *Bid Bond* (*Slashing*) tunggal maupun massal atas vendor mangkir. | `P0` | `slashBidBond(tenderId, vendor)`, `slashAllNonRevealed(tenderId)` |
| **FR-12** | Katalog tender dengan pencarian teks, filter 5 fase, *sorting*, dan grafik perbandingan harga vs Pagu HPS. | `P1` | `tenderCount()`, `getTenders(offset, limit)`, `getTenderBidders(id)`, `getBid(id, vendor)` |
| **FR-13** | Modal preview dokumen IPFS Pinata & alat verifikasi keaslian SHA-256 PDF lokal. | `P1` | Web Crypto API `crypto.subtle.digest("SHA-256")` + Pinata REST API / Gateway |
| **FR-14** | Verifikator kriptografi publik dengan pencocokan langsung ke `commitmentHash` *on-chain*. | `P0` | `getBid(id, vendor)` / `computeCommitmentHash(...)` |
| **FR-15** | Explorer *Live Audit Trail* 12 event dengan filter, modal detail blok/gas, dan ekspor CSV. | `P1` | `contract.queryFilter(...)` pada 12 event Solidity |
| **FR-16** | Panel simulator waktu blockchain (*Time-Travel*) khusus jaringan pengembangan `31337`. | `P2` | JSON-RPC `evm_increaseTime` & `evm_mine` via `JsonRpcProvider` lokal |

---

## 8. Spesifikasi Teknis, Kriptografi & Alur State

### 8.1 Skema Kriptografi Domain-Separated Commitment
Untuk mencegah serangan *front-running* (menyalin hash kompetitor), *cross-tender replay*, maupun *cross-chain/cross-deployment replay*, nilai komitmen dihitung secara identik di browser (`ethers.AbiCoder`) dan di kontrak `VeriBidProcurement.sol` menggunakan:

```text
COMMITMENT_TYPEHASH = keccak256("VeriBidCommitment(uint256 version,uint256 chainId,address contractAddress,uint256 tenderId,address vendor,uint256 amount,bytes32 salt)")

commitmentHash = keccak256(abi.encode(
    COMMITMENT_TYPEHASH,
    1,
    chainId,
    contractAddress,
    tenderId,
    vendorAddress,
    bidAmountWei,
    secretSaltBytes32
))
```

### 8.2 State Machine Siklus Hidup Tender & Jaminan Bid Bond

```mermaid
stateDiagram-v2
    [*] --> Commit: createTender()
    Commit --> Cancelled: cancelTender(reason) [onlyBuyer]
    Commit --> Reveal: block.timestamp > commitDeadline
    Reveal --> AwaitingFinalization: block.timestamp > revealDeadline
    AwaitingFinalization --> Finalized: finalizeTender() [onlyBuyer]

    state "Penyelesaian Bid Bond (Setelah Reveal / Cancelled)" as Settlement {
        Escrowed --> Refunded: withdrawBidBond() [Vendor Jujur / Tender Batal]
        Escrowed --> Slashed: slashBidBond() / slashAllNonRevealed() [Vendor Mangkir]
    }
```

### 8.3 Format File *Sealed-Bid Keycard* (`.json`)
Saat vendor menekan tombol **Unduh Keycard**, browser menghasilkan berkas `veribid-tender-<id>-<shortAddr>.json` secara lokal:
```json
{
  "schema": "veribid-keycard-v1",
  "chainId": 31337,
  "contractAddress": "0x5FbDB2315678afecb367f032d93F642f64180aa3",
  "tenderId": 1,
  "tenderTitle": "Pengadaan 50 Unit Server Rack Enterprise",
  "vendorAddress": "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
  "bidAmountEther": "84.5",
  "bidAmountWei": "84500000000000000000",
  "secretSaltBytes32": "0x9c22ff5f21f0b81b113e63f7db6da94fedef11b2119b4088b89664fb9a3cb658",
  "commitmentHash": "0x...",
  "proposalCid": "bafybei...",
  "exportedAt": "2026-12-15T03:00:00.000Z"
}
```

---

## 9. Kebutuhan Non-Fungsional & Keamanan (NFR)

1. **Keamanan Sisi Klien & Sanitasi DOM**: Seluruh string dari input pengguna maupun *smart contract* wajib melewati `escapeHtml()` dan `sanitizeCid()` untuk mencegah *DOM XSS*. Pinata JWT tidak pernah diekspos ke dalam *Keycard `.json`*.
2. **Dekode Error Kontrak Lengkap**: Seluruh 33 *custom error* pada `VeriBidProcurement.sol` diterjemahkan menjadi pesan bahasa Indonesia yang spesifik dan mudah ditindaklanjuti.
3. **Zero Build-Step Deployment**: Tetap berjalan langsung dengan server statis (`npx serve frontend -l 3000`) untuk kemudahan penggunaan di CointMU Devnet maupun Hardhat Localhost.
4. **Responsivitas**: Optimal pada layar proyektor desktop (`1280px–1920px`) hingga perangkat mobile (`>= 360px`).

---

## 10. Risiko & Strategi Mitigasi

| Risiko | Dampak | Probabilitas | Strategi Mitigasi |
| :--- | :---: | :---: | :--- |
| Vendor kehilangan `localStorage` sebelum fase *Reveal*. | Tinggi | Sedang | Fitur **Unduh & Impor Keycard `.json`** terintegrasi pada alur *Commit* dan *Reveal*. |
| Koneksi internet terputus saat demo upload PDF ke Pinata. | Tinggi | Sedang | Mode **Offline CID (SHA-256)** + **Verifikator PDF Lokal** tanpa koneksi internet. |
| Wallet terhubung ke chain atau akun yang keliru. | Sedang | Tinggi | *1-Click Network Switcher* + indikator hak akses jelas di tiap tab *Workspace*. |
| Alamat kontrak lama tertinggal di `localStorage` setelah *re-deploy*. | Sedang | Tinggi | Sinkronisasi otomatis atau tombol **Muat Ulang dari Artifact Deployment** di Pengaturan. |

---

## 11. Tahapan Implementasi (Delivery Milestones)

| Tahap | Fokus Pengembangan | Deliverable Utama | Kriteria Selesai |
| :--- | :--- | :--- | :--- |
| **Milestone 1** | **Fondasi UI Enterprise & Navigasi 5-Tab** | Pembaruan `frontend/index.html` & `frontend/style.css`: layout multi-tab, KPI eksekutif, diagram interaktif 4-fase, modal sistem, & sinkronisasi artifact kontrak. | Navigasi antar-tab mulus, responsif, tanpa error DOM. |
| **Milestone 2** | **Paritas Penuh RBAC, KYB Directory & Keycard Backup** | Pembaruan `frontend/app.js`: konsol terpisah KYB & Admin (`batchRegisterVendors`, `revokeVendor`, `grantBuyerRole`, `rotateVendorRegistrar`), pelacak *"Partisipasi Vendor"*, dan ekspor/impor *Keycard `.json`*. | Seluruh fungsi kontrak dapat dieksekusi dari UI sesuai role. |
| **Milestone 3** | **Verifikator Anti-Revisi PDF, Hash Matcher, Berita Acara & Audit 12-Event** | Pencocokan otomatis `commitmentHash` on-chain, *drop-zone* verifikasi SHA-256 PDF, grafik perbandingan harga vs HPS, cetak Berita Acara Pemenang, ekspor CSV 12 *event*, dan *DevLab Time-Travel* (`31337`). | Seluruh skenario uji & `npm test` (28 test) berjalan `100%` lulus. |
