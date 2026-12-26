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

3. **Jaminan Penawaran & Penyelesaian (*Bid Bond, Slashing & Pull-over-Push Refund*)**
   - Setiap vendor wajib mengunci dana jaminan (*Bid Bond*) tepat sesuai ketentuan saat mengirimkan komitmen penawaran.
   - Vendor dapat menarik jaminan melalui `withdrawRefund` setelah reveal yang valid dan tenggat Reveal lewat, atau segera setelah tender dibatalkan. Setelah tenggat Reveal, buyer pemilik tender atau admin dapat menyita jaminan vendor yang mangkir melalui transaksi `slashNonRevealer` atau `slashAllNonRevealers`. Jaminan tetap di escrow sampai transaksi penyelesaian berhasil.

4. **Integrasi Dokumen Terdesentralisasi (IPFS) & Jejak Audit Langsung**
   - Kontrak menyimpan referensi CID dokumen RKS dan proposal. Frontend mendukung unggah via Pinata dan simulasi CID SHA-256 lokal. **Audit Trail** memeriksa blok baru setiap 12 detik saat tab publik terlihat. Pengujian deployment kampus dan unggah Pinata masih tertunda.

---

## Ringkasan Eksekutif (Elevator Pitch)

> *"Kami membangun **VeriBid Procurement**, sebuah DApp pengadaan barang dan jasa berbasis blockchain EVM. Penawar memakai **Commit-Reveal** untuk merahasiakan harga sampai fase pembukaan. **KYB Registrar** memverifikasi vendor, CID menautkan dokumen, dan **Bid Bond** disimpan dalam escrow. Vendor menarik refund sendiri, sementara buyer atau admin mengirim transaksi slashing untuk vendor yang mangkir."*

---

## Spesifikasi Teknis (Tech Stack)

| Komponen | Teknologi |
| :--- | :--- |
| **Smart Contract** | Solidity `^0.8.20` (OpenZeppelin `AccessControl`, `ReentrancyGuard`, EVM target `paris`) |
| **Development & Testing** | Hardhat, Ethers.js v6, Mocha/Chai (65 pengujian lokal) |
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
│   └── VeriBidProcurement.test.js   # Suite lifecycle, keamanan dan peran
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

## Menjalankan demo lokal

Siapkan Node.js LTS dan npm. MetaMask diperlukan untuk transaksi dari browser. Frontend juga dapat membaca dasbor tanpa wallet. Tailwind, font dan Ethers browser dimuat melalui CDN.

1. **Instal dan uji.**

   ```powershell
   npm install
   npm run compile
   npm test
   ```

2. **Jalankan RPC loopback di terminal terpisah.** Gunakan CointMU CLI, atau jalankan Hardhat lokal dengan `$env:COINTMU_CHAIN_ID = '31337'` dan `npx hardhat node --hostname 127.0.0.1 --port 8585`. Untuk CointMU CLI:

   ```powershell
   cmu node start --host 127.0.0.1 --port 8585
   ```

   Periksa chain ID dari RPC. Simulator CointMU CLI yang diuji mengembalikan `0x7a69` (31337).

   ```powershell
   (Invoke-RestMethod http://127.0.0.1:8585 -Method Post -ContentType 'application/json' -Body '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}').result
   ```

3. **Konfigurasi dan deploy lokal.** Jika `.env` belum ada, salin `.env.example` ke `.env`. Isi `COINTMU_RPC_URL=http://127.0.0.1:8585`, atur `COINTMU_CHAIN_ID` sesuai hasil RPC, dan isi `DEPLOYER_PRIVATE_KEY` dengan akun dev lokal yang didanai. `KYB_REGISTRAR_ADDRESS` opsional. Mode Offline CID dapat dipakai tanpa Pinata.

   ```powershell
   npm run deploy
   npx hardhat run scripts/seed-analytics-demo.js --network cointmu
   ```

   Deploy lokal menghasilkan `frontend/abi/VeriBidProcurement.local.json` dari build terkini. Seeder hanya untuk deployment loopback yang kosong. Simpan `.env`, artefak lokal, dan cadangan di luar commit. Artefak ABI deployment grup yang dilacak tetap merujuk ke kontrak sebelumnya. Editor metadata tersedia setelah aplikasi terhubung ke deployment yang mendukung `updateTenderMetadata`.

4. **Jalankan frontend.**

   ```powershell
   npm run frontend
   ```

   Buka [aplikasi](http://localhost:3000) atau [dasbor Analytics](http://localhost:3000/#analytics). Untuk demo transaksi, atur RPC, Chain ID, dan akun MetaMask sesuai node lokal. Mulai ulang node in-memory akan menghapus data chain.

CointMU Devnet resmi memakai chain ID 1912 dan memerlukan jaringan kampus. Panduan ini memakai localhost. Lihat [dokumentasi Analytics dan CRUD](./ANALYTICS_DOCUMENTATION.md), [panduan presentasi](./PRESENTATION_GUIDE.md), dan [handover integrasi](./HANDOVER.md).
