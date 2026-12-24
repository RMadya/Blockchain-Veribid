# VeriBid Procurement — Enterprise Sealed-Bid B2B Procurement DApp

**VeriBid Procurement** adalah aplikasi terdesentralisasi (*Decentralized Application / DApp*) berbasis blockchain EVM untuk sistem pengadaan barang dan jasa (*e-procurement*) dengan mekanisme penawaran tersegel (*Sealed-Bid Auction*). Aplikasi ini memanfaatkan skema kriptografi **Commit-Reveal dengan *domain separation***, kontrol akses berbasis peran (**RBAC**), penyimpanan dokumen terdesentralisasi melalui **IPFS**, serta jaminan penawaran (**Bid Bond**) berbasis *smart contract* untuk mencegah kebocoran harga penawaran, manipulasi tender, maupun *wash-bidding* sebelum tenggat pembukaan harga tiba.

---

## Latar Belakang & Mekanisme Pengamanan Utama

Pada sistem pengadaan tradisional maupun lelang berbasis blockchain konvensional, transparansi mutlak pada buku besar publik justru menimbulkan celah kerahasiaan: peserta tender dapat mengintip nominal penawaran kompetitor sebelum batas waktu berakhir (*front-running* / *bid sniping*), sementara sistem terpusat rentan terhadap manipulasi data oleh pihak internal.

**VeriBid Procurement** menyelesaikan dilema antara kerahasiaan penawaran dan transparansi audit publik melalui arsitektur *smart contract* Solidity (`^0.8.20`) yang dilengkapi empat mekanisme pengamanan utama:

1. **Mekanisme Penawaran Tersegel (*Domain-Separated Commit-Reveal Scheme*)**
   - Pada fase **Commit**, vendor mengirimkan hash kriptografi (`keccak256`) yang mengikat versi protokol, `chainId`, alamat kontrak (`address(this)`), `tenderId`, alamat wallet vendor, nominal penawaran, dan *secret salt* 32-byte tanpa memublikasikan harga asli ke jaringan:
     ```solidity
     COMMITMENT_TYPEHASH = keccak256(
       "VeriBidCommitment(uint256 version,uint256 chainId,address contractAddress,uint256 tenderId,address vendor,uint256 amount,bytes32 salt)"
     );
     ```
   - Pada fase **Reveal**, *smart contract* memverifikasi kecocokan hash tersebut secara otomatis dan menolak setiap upaya perubahan harga maupun penyalinan hash kompetitor (`CommitmentMismatch`).

2. **Pemisahan Peran & Kontrol Akses Ketat (*Role-Based Access Control*)**
   - Sistem memisahkan otoritas menjadi **Admin** (`DEFAULT_ADMIN_ROLE`), **KYB Registrar** (`VENDOR_REGISTRAR_ROLE` — petugas verifikasi legalitas & *whitelisting* vendor), **Enterprise Buyer** (`BUYER_ROLE` — pembuat paket tender dan pengesah pemenang), **Registered Vendor** (`VENDOR_ROLE` — peserta lelang), serta **Public Auditor** (pengamat independen yang dapat memverifikasi keaslian hash dan riwayat transaksi secara terbuka).
   - Kontrak menegakkan proteksi *anti-wash-bidding* (`ConflictingRoles` & `BuyerCannotBid`) sehingga pembuat tender tidak dapat merangkap sebagai vendor atau menawar pada paket tender.

3. **Jaminan Penawaran & Penalti Otomatis (*Bid Bond, Slashing & Pull-over-Push Refund*)**
   - Setiap vendor wajib mengunci dana jaminan (*Bid Bond*) tepat sesuai ketentuan saat mengirimkan komitmen penawaran.
   - Vendor yang jujur membuka segel penawarannya berhak menarik kembali 100% dana jaminan secara mandiri dengan pola *Pull-over-Push* (`withdrawRefund`), sedangkan vendor yang mangkir akan dikenai penyitaan jaminan (`slashNonRevealer` / `slashAllNonRevealers`).

4. **Integrasi Dokumen Terdesentralisasi (IPFS) & Jejak Audit Langsung**
   - Dokumen Rencana Kerja dan Syarat-syarat (**RKS**) maupun proposal teknis vendor disimpan di IPFS (**Pinata API**, dilengkapi mode **Offline CID SHA-256** untuk simulasi lokal) dan ditautkan melalui *Content Identifier* (CID) ke dalam *smart contract*, lengkap dengan dashboard **Live On-Chain Audit Trail** untuk penelusuran setiap *event* transaksi secara *real-time*.

---

## Ringkasan Eksekutif (Elevator Pitch)

> *"Kami membangun **VeriBid Procurement**, sebuah DApp pengadaan barang dan jasa berbasis blockchain EVM. Masalah utama tender di blockchain adalah semua transaksi terbuka sehingga harga penawaran bisa diintip lawan. Di VeriBid, kami menerapkan skema **Commit-Reveal**—ibarat memasukkan penawaran ke amplop tersegel berbasis hash kriptografi—yang dipadukan dengan verifikasi legalitas vendor terpisah (**KYB Registrar**), penyimpanan dokumen RKS di **IPFS**, serta sistem uang jaminan (**Bid Bond**) otomatis yang menyita jaminan vendor mangkir dan mengembalikannya secara penuh kepada peserta yang jujur."*

---

## Spesifikasi Teknis (Tech Stack)

| Komponen | Teknologi |
| :--- | :--- |
| **Smart Contract** | Solidity `^0.8.20` (OpenZeppelin `AccessControl`, `ReentrancyGuard`, EVM target `paris`) |
| **Development & Testing** | Hardhat, Ethers.js v6, Mocha/Chai (**28 unit tests terverifikasi**) |
| **Jaringan Target** | EVM Compatible / **CointMU Devnet (`Chain ID: 1912`)** |
| **Storage Terdesentralisasi** | IPFS (Pinata REST API dengan dukungan mode **Offline CID SHA-256** untuk simulasi) |
| **Frontend DApp** | HTML5, Tailwind CSS, Vanilla JavaScript (ES6+), integrasi **MetaMask** |

---

## Struktur Direktori

```text
.
├── contracts/
│   └── VeriBidProcurement.sol       # Smart contract utama (Domain-Separated Commit-Reveal, RBAC, Escrow)
├── scripts/
│   └── deploy.js                    # Script deploy CointMU Devnet & ekspor otomatis ABI ke frontend
├── test/
│   └── VeriBidProcurement.test.js   # Suite pengujian lengkap (28 unit tests terverifikasi)
├── frontend/
│   ├── abi/
│   │   └── VeriBidProcurement.json  # Artifact ABI & metadata kontrak hasil deploy
│   ├── index.html                   # Antarmuka SPA multi-role responsif
│   ├── style.css                    # Styling korporat, timeline 4-tahap, & indikator fase
│   └── app.js                       # Integrasi MetaMask, Ethers.js v6, getCode guard, & IPFS
├── hardhat.config.js                # Konfigurasi jaringan CointMU Devnet (Chain ID 1912, EVM Paris)
├── .env.example                     # Template aman variabel lingkungan
└── package.json                     # Dependensi proyek & skrip NPM
```

---

## Cara Menjalankan Proyek

1. **Instalasi, Kompilasi & Verifikasi 28 Unit Tests**
   ```powershell
   npm install
   npm run compile
   npm test
   ```

2. **Konfigurasi Lingkungan (`.env`)**
   ```powershell
   Copy-Item .env.example .env
   ```
   Isi `COINTMU_RPC_URL` dan `DEPLOYER_PRIVATE_KEY` (serta opsional `KYB_REGISTRAR_ADDRESS` dan `PINATA_JWT`) pada file `.env`.

3. **Deploy ke CointMU Devnet (`Chain ID: 1912`)**
   *(Jika menjalankan node lokal CointMU, nyalakan `cmu node start --allow-cors` di terminal terpisah terlebih dahulu)*
   ```powershell
   npm run deploy
   ```

4. **Menjalankan Server Frontend**
   ```powershell
   npm run frontend
   ```
   Buka `http://localhost:3000` di browser yang terpasang ekstensi **MetaMask** pada jaringan **CointMU Devnet (`Chain ID: 1912`)**.
