# Panduan Presentasi VeriBid Procurement

## Status audit

**NO-GO untuk klaim kepatuhan penuh.** Demo lokal sudah diverifikasi. Penyitaan jaminan memerlukan transaksi buyer atau admin setelah tenggat. Deployment pada CointMU resmi dan unggah Pinata belum diuji. Lihat [laporan kepatuhan](./REQUIREMENTS_COMPLIANCE_REPORT.md).

## Persiapan demo lokal

| Pengaturan | Nilai demo |
|---|---|
| Frontend | `http://localhost:3000` |
| Dasbor | `http://localhost:3000/#analytics` |
| Nama jaringan di MetaMask | `CointMU Local` |
| RPC | `http://127.0.0.1:8585` |
| Chain ID | `31337` (`0x7a69` menurut RPC pada instalasi ini) |
| Simbol | `CMU` |

CointMU CLI v1.3.2 dapat menampilkan `1912` saat startup meskipun RPC lokal mengembalikan `31337`. Cocokkan jaringan dengan `eth_chainId` sebelum deploy. Konfigurasi bawaan CointMU Devnet resmi memakai `1912`. Simpan akun dan kredensial demo di lingkungan lokal.

Saat MetaMask meminta izin akun setelah berpindah jaringan, setujui izin situs `http://localhost:3000` untuk akun demo pada CointMU Local. Tab Buyer, Vendor, Registrar, dan Admin mengikuti peran akun yang tercatat pada kontrak.

Ikuti [instalasi dan deployment loopback](./README.md#menjalankan-demo-lokal). Jalankan RPC dan frontend di terminal terpisah. Gunakan tab publik untuk menunjukkan navigasi keyboard dan Audit Trail.

Gunakan deployment demo baru untuk seeder. Seeder menggunakan akun dev dan memajukan waktu pada node lokal untuk menghasilkan contoh berbagai fase. Periksa alamat deployment dan chain ID pada dasbor sebelum memulai presentasi.

## Alur presentasi tujuh menit

1. **Pembuka, 45 detik.** Jelaskan tujuan VeriBid untuk pengadaan B2B. Buyer menerbitkan tender, registrar memverifikasi vendor, vendor mengirim penawaran tersegel, dan auditor meninjau aktivitas on-chain.
2. **Arsitektur, 60 detik.** Perkenalkan RBAC, referensi RKS melalui CID IPFS, fase Commit dan Reveal, Bid Bond, refund, serta slashing. Jelaskan bahwa wallet yang berperan sebagai buyer tidak boleh menawar, sementara hubungan antarpemilik wallet dan kolusi berada di luar pemeriksaan kontrak.
3. **CRUD, 90 detik.** Dengan akun buyer, buat tender lalu buka detail. Ubah judul, deskripsi, dan CID RKS saat fase Commit sebelum bid pertama. Cocokkan `TenderMetadataUpdated` dengan Audit Trail. Batalkan tender latihan dan periksa bahwa tender tetap tercatat dengan status Dibatalkan.
4. **Commit–reveal, 75 detik.** Tunjukkan tender yang sudah menerima komitmen dan jelaskan mengapa editor terkunci. Harga baru ditampilkan setelah reveal yang berhasil. Blockchain sudah mencatat hash, wallet, CID proposal, dan jaminan saat Commit. Vendor menarik refund sendiri. Untuk vendor yang mangkir, buyer atau admin memanggil `slashNonRevealer` atau `slashAllNonRevealers` setelah tenggat Reveal.
5. **Analytics, 90 detik.** Tunjukkan total escrow, dana yang memenuhi syarat refund atau slashing, serta transaksi refund dan slashing yang sudah selesai. Filter `TenderMetadataUpdated` dan cocokkan hash transaksi dengan Audit Trail. Audit Trail memeriksa transaksi eksternal setiap 12 detik saat tab publik terlihat. Gunakan **Sinkronkan Ledger** untuk mengambil snapshot Analytics terbaru.
6. **Bukti pengujian, 60 detik.** Sampaikan bahwa 65 pengujian lulus pada kandidat gabungan di Hardhat chain ID 31337. Chrome juga menjalankan alur Admin, KYB, Buyer dan Vendor pada CointMU CLI loopback dengan penyedia wallet pengujian. Tunjukkan dasbor tanpa wallet lalu gunakan akun demo untuk aksi Buyer dan Vendor. Bukti transaksi MetaMask terdahulu dicatat dalam laporan kepatuhan.

## Angka acuan seed

Sebelum transaksi tambahan, ada enam tender, 12 komitmen, lima reveal, dan 35 event yang diindeks. Rekonsiliasi Bid Bond adalah **22,5 CMU deposito − 5,5 CMU refund − 2 CMU slashing = 15 CMU escrow**. Jumlah tender dan event bertambah ketika demo CRUD dijalankan. Fase aktif dapat berubah seiring waktu.

Pada seed awal, 4 CMU dari total escrow memenuhi syarat refund, 2 CMU memenuhi syarat slashing, dan 9 CMU berada dalam kategori escrow lainnya. Jumlah dibayar baru bertambah setelah transaksi refund atau slashing berhasil.

## Tanya jawab

- **Siapa yang boleh memperbarui tender?** Buyer pemilik yang masih memegang `BUYER_ROLE`, selama tender pada fase Commit dan belum menerima komitmen bid. HPS, Bid Bond, dan tenggat ditetapkan saat tender dibuat.
- **Bagaimana fungsi Delete bekerja?** `cancelTender` membatalkan tender dan mempertahankan bukti transaksi serta riwayatnya. Vendor yang memenuhi aturan dapat menarik refund melalui kontrak.
- **Bagaimana analytics menghitung angka?** Analitik menggabungkan state tender pada blok snapshot dan event yang dipindai sampai blok tersebut. Nominal dihitung sebagai bilangan bulat dalam wei. Rasio reveal memakai komitmen yang tenggat reveal-nya sudah berlalu dan mengecualikan tender yang dibatalkan.
- **Bagaimana jika riwayat RPC terpotong?** Jumlah wallet penawar unik, deposito, kelayakan refund dan slashing, serta total pembayaran keduanya menampilkan `N/A`. Saldo escrow tetap berasal dari state kontrak.
- **Apa yang dibuktikan mode Offline CID?** Browser mencocokkan prefix SHA-256 dari file lokal dengan referensi simulasi on-chain. Link gateway dipakai untuk referensi IPFS. Audit lokal memverifikasi pembuatan dan pencocokan referensi simulasi serta link gateway.
