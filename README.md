# Rasa

Rasa adalah pencatat suasana hati untuk refleksi diri. Satu check-in cukup dua ketukan: pilih mood, lalu Simpan. Energi, kata emosi, aktivitas, dan catatan boleh ditambahkan kalau kamu mau.

Rasa **bukan alat medis**. Rasa tidak mendiagnosis, memantau, atau mengobati kondisi apa pun, dan bukan pengganti tenaga profesional. Layar "Butuh bantuan sekarang?" menautkan ke Healing119 (telepon 119 ext. 8), nomor darurat 112, dan findahelpline.com.

Dokumen ini untuk orang yang ingin menjalankan Rasa di komputernya, lalu men-deploy-nya ke akun Vercel dan Supabase miliknya sendiri.

| Kamu ingin | Baca |
|---|---|
| Menjalankan Rasa lokal | [Jalankan lokal](#jalankan-lokal) di bawah |
| Men-deploy ke produksi | [docs/DEPLOY.md](docs/DEPLOY.md) |
| Memahami data apa yang disimpan dan siapa yang bertanggung jawab | [docs/PRIVACY.md](docs/PRIVACY.md) |

## Fitur

- Check-in mood (1 sampai 5) dan energi (rendah, sedang, tinggi), dengan kata emosi beserta artinya, aktivitas (tag), dan catatan bebas.
- Check-in untuk waktu yang sudah lewat. Waktu di masa depan ditolak.
- Riwayat dan Wawasan: rata-rata 7 dan 30 hari, tren, mood per hari dalam seminggu, aktivitas yang berasosiasi dengan hari yang lebih baik atau lebih berat, kata emosi terbanyak, dan kalender bulanan yang menandai mood tiap hari. Wawasan menunjukkan keterkaitan dalam datamu sendiri, bukan sebab-akibat.
- Saran strategi setelah check-in yang berat, dan kartu dukungan bila dalam 14 hari terakhir ada minimal 5 check-in di 4 hari berbeda dengan rata-rata mood 2 atau lebih rendah (`src/stats.ts`, `lowStretch`). Keduanya dihitung di perangkat dan tidak dikirim ke server.
- Ringkasan yang bisa dicetak (Cetak), dan Laporan PDF untuk psikiater, psikolog, atau konselor (D32): berkas A4 yang dibuat sepenuhnya di perangkat, dengan penafian "catatan mandiri, bukan diagnosis", angka ringkas (termasuk sebaran antarhari dan perubahan dari hari ke hari), grafik suasana hati dan energi harian dengan hari kosong yang dibiarkan kosong, sebaran perasaan, aktivitas, pola per hari dan per jam, rentang yang perlu dicatat menurut aturan tetap yang ikut tercetak, dan catatan harian. Catatan hanya ikut bila dicentang. Nama dan "Untuk" boleh diisi, hanya dicetak di halaman 1, tidak disimpan, tidak masuk nama berkas atau metadata. Di ponsel dan tablet berkas dibuka lewat lembar Bagikan, di tempat lain diunduh sebagai `rasa-laporan-{dari}_{sampai}.pdf`. Paling panjang 366 hari; di atas 92 hari grafiknya satu panel per bulan.
- Pengingat lewat notifikasi push pada jam yang kamu pilih, dengan opsi melewatkan pengingat mulai pukul 12.00 bila kamu sudah check-in hari itu. Isi notifikasi selalu teks umum, tidak pernah menyebut mood atau catatan.
- Ajakan "Tambahkan Rasa ke Layar Utama" juga muncul di layar masuk (D35), karena perangkat baru selalu mulai dari sana. Di iPhone ada catatan untuk masuk dari Rasa di Layar Utama, sebab aplikasi di Layar Utama punya penyimpanan sendiri dan tidak membawa login dari Safari.
- Notifikasi yang terasa seperti aplikasi (D31): ikon Rasa, badge monokrom, jam kirim, dan bahasa Indonesia. Di Chrome dan Edge notifikasinya punya tombol "Check-in sekarang" dan "Nanti saja". Saat Rasa sedang terbuka di layar, pengingat muncul sebagai banner di atas aplikasi, tanpa notifikasi sistem (di Chrome dan Edge) atau dengan notifikasi senyap yang langsung ditutup lagi (Safari, Firefox). Di Android, notifikasi hanya muncul di atas layar (heads-up) kalau "Muncul di layar" atau "Pop-up" menyala untuk Rasa di Setelan HP; web app tidak bisa mengatur itu sendiri, jadi Pengaturan Rasa menjelaskannya. Banner hilang sendiri setelah 8 detik, berhenti selama disentuh, ditunjuk atau difokus, bisa diusap ke atas atau ditutup, dan ketukan membuka check-in. Menyimpan check-in menutup pengingat yang masih ada di baki notifikasi dan menghapus badge.
- Check-in langsung dari banner (D33): pengingat check-in membawa lima pilihan mood. Setelah satu dipilih, langkah berikutnya muncul di banner itu juga (energi, perasaan, aktivitas, catatan), satu per satu, semuanya opsional, dengan tombol Simpan di tiap langkah. Selama diisi, banner tidak hilang sendiri dan tidak tertutup oleh Escape atau usapan. Notifikasi sistem tidak bisa memuat ini (Chrome hanya dua tombol, iOS tidak ada), jadi hanya banner di dalam aplikasi yang bisa.
- Mengetuk notifikasi pengingat, atau tombol "Check-in sekarang", membuka Rasa dengan banner lima mood itu langsung tampil (D34), dan banner tetap ada sampai dijawab atau ditutup. Di iPhone inilah satu-satunya cara, karena iOS tidak menampilkan tombol di notifikasi web app; di Android dan Chrome desktop notifikasinya tetap punya dua tombol.
- Antarmuka berbahasa Indonesia, tema terang, gelap, atau otomatis.
- Ekspor JSON dan CSV, impor JSON.
- Aplikasi web yang bisa dipasang (PWA) dan tetap bisa dipakai tanpa internet setelah kunjungan pertama. Selama belum terpasang, panel kecil di atas bilah tab menawarkan pemasangan (di iPhone dan iPad berupa dua langkah lewat Safari); "Nanti saja" menundanya 14 hari.
- Wajib masuk (D30): dengan Google, atau email dan kata sandi yang disimpan Rasa sendiri (D29). Siapa pun yang belum masuk hanya melihat layar masuk, panel bantuan, dan pemberitahuan privasi. Sesudah masuk tetap ada dua cara pakai: **hanya di perangkat** (data di IndexedDB, tidak dikirim) atau **dengan sinkron** (setuju dulu, lalu check-in disimpan dan disinkronkan ke server).

Laporan PDF dibuat di perangkat (D32). Kode PDF (`src/report/`) adalah potongan terpisah yang baru dimuat saat "Unduh PDF" pertama kali diketuk: `buildReport()` menyusun isi laporan dari helper yang sama dengan layar (`src/stats.ts`), lalu penulis PDF kecil menggambar halaman A4 dengan font yang disematkan (Type0/CIDFontType2, Identity-H, ToUnicode, sehingga teksnya bisa disalin dan dicari) dan memadatkannya dengan `CompressionStream`. Tidak ada yang dikirim ke server, dan lima berkas font `.woff` (Atkinson 400 dan 700 beserta subset latin-ext-nya, dan Young Serif) ikut di-precache service worker agar laporan bisa dibuat saat offline. Browser tanpa Compression Streams (iOS di bawah 16.4) mendapat pesan, dan Cetak tetap tersedia.

Pengingat tidak butuh akun (D26). Saat dinyalakan, perangkat mendaftarkan langganan push-nya beserta jam pengingat, zona waktu, dan opsi lewati ke `/api/push/subscribe`, dan memperbaruinya sendiri saat pengaturan atau check-in berubah (`startPushDeviceSync` di `src/lib/push.ts`). Server menyimpannya di tabel `push_devices` tanpa akun; perangkat membuktikan kepemilikannya dengan kunci `auth` dari langganan itu. Perangkat baru langsung menerima satu notifikasi "Pengingat aktif".

Banner di dalam aplikasi (D31): sebelum menampilkan notifikasi, service worker menanyai jendela Rasa yang sedang terlihat dan fokus lewat `MessageChannel` (pesan `rasa:push` v1, `InAppPushMessage` di `shared/api-contract.ts`) dan menunggu paling lama 1 detik. Hanya jawaban `{ shown: true }` yang tepat waktu menghitung banner sebagai pemberitahuannya. Di Chromium (Chrome, Edge, Chrome Android) worker lalu tidak memanggil `showNotification` sama sekali, selama masih ada tab Rasa yang terlihat, karena Chromium tidak mewajibkannya. Di tempat lain (Safari, Firefox) worker tetap memanggil `showNotification` tepat satu kali dengan notifikasi senyap yang langsung ditutup, karena Safari mencabut langganan push yang tidak menampilkan apa pun. Tanpa jawaban (halaman lama, layar masuk, dialog terbuka, tab tersembunyi) notifikasi tampil seperti biasa. Server menambahkan `sentAt` (waktu kirim) ke setiap push. Tidak ada perubahan database.

## Cara kerja

Aplikasi berjalan di browser dan menyimpan check-in di IndexedDB lebih dulu. Bila kamu masuk dan setuju, perubahan dikirim ke Supabase (Postgres di Singapura) dan ditarik kembali di perangkat lain. Penulisan ke tabel `entries` hanya lewat fungsi database `sync_entries`, dan row level security membatasi setiap akun pada barisnya sendiri. Satu fungsi Vercel (`api/index.ts`, Hono) mengurus hal yang tidak boleh dilakukan browser: perangkat push (tanpa akun), hapus akun, dan pengingat. Pengingat dijadwalkan oleh `pg_cron` di Supabase, yang tiap menit memanggil `/api/cron/reminders` lewat `pg_net`.

```
Browser (PWA, React)
  IndexedDB  <-- sumber utama, bekerja offline
  Service worker: cache aplikasi, menerima push
      |                                   |
      | supabase-js (RLS)                 | fetch /api/*
      v                                   v
Supabase                              Vercel Function  api/index.ts
  Auth (kode/tautan email)              /api/push/key|subscribe|unsubscribe|test  (tanpa akun)
  Postgres: entries, user_settings,     /api/account/delete  (Bearer token Supabase)
    consents, push_devices,             /api/cron/reminders  (hanya dengan CRON_SECRET)
    device_reminder_log
  pg_cron (tiap menit) --pg_net POST-->  --> web-push --> layanan push browser
```

Diagram ini ringkasan. Kontrak antarmodul dan keputusan arsitektur ada di `artifacts/ARCHITECTURE.md` milik misi pembuatnya, bukan di repo ini.

## Batasan

- Bukan alat medis (lihat atas).
- **Push di iPhone dan iPad** hanya untuk web app yang dipasang ke Home Screen, dan butuh iOS atau iPadOS 16.4 atau lebih baru. Di Safari biasa tidak ada push. Izin notifikasi hanya bisa diminta lewat ketukan pengguna. Rasa menampilkan petunjuk ini di Pengaturan. Sumber: dokumentasi Apple, [Sending web push notifications in web apps and browsers](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers).
- Di iOS, Safari dan web app Home Screen tidak berbagi penyimpanan. Karena itu masuk dengan **kode** yang diketik di aplikasi terpasang, bukan dengan tautan dari aplikasi Mail (tautan terbuka di Safari, bukan di aplikasi terpasang).
- Safari menghapus data situs setelah 7 hari pemakaian Safari tanpa interaksi dengan situs itu, kecuali untuk web app Home Screen. Tanpa akun, data bisa hilang bila browser membersihkannya. Ekspor secara berkala, atau pakai akun.
- Check-in yang dihapus meninggalkan penanda kosong selama 30 hari agar penghapusan tersinkron. Perangkat yang offline lebih lama dari itu bisa menghidupkan lagi check-in yang sudah dihapus saat tersambung.
- Satu akun dibatasi 20.000 check-in dan 20 MiB isi. Kalau batas tercapai, check-in baru ditolak, tetapi mengedit dan menghapus tetap bisa.
- Laporan PDF belum ber-tag (tidak punya pohon struktur), jadi pembaca layar membacanya sebagai satu aliran teks. Huruf Latin, termasuk Ł, ş, ğ, dan Đ, tercetak; emoji dihilangkan, dan aksara lain (Arab, Tionghoa, Kiril, huruf bertanda nada Vietnam) ditandai "[…]". Keduanya ada di daftar pekerjaan berikutnya.
- Rasa belum diuji di perangkat iOS atau Android fisik. Lihat daftar uji manual di [docs/DEPLOY.md](docs/DEPLOY.md#7-verifikasi-setelah-deploy).

## Jalankan lokal

### Prasyarat

- Node.js. `package.json` menulis `>=22.18`, karena `npm run dev` menjalankan file TypeScript langsung dengan `node`, dan itu baru aktif tanpa flag sejak Node 22.18 ([dokumentasi Node: Modules: TypeScript](https://nodejs.org/docs/latest-v22.x/api/typescript.html)). Pakai **Node 22.18 atau lebih baru**. Dicoba di Node 22.22.0 dan 25.1.0.
- npm (ikut Node).
- Untuk mode dengan akun: sebuah proyek Supabase **khusus pengembangan**, dan [Supabase CLI](https://supabase.com/docs/guides/cli).

### Mode tanpa akun (paling cepat)

```sh
npm install
npm run dev
```

Buka http://localhost:5173. Tanpa berkas `.env.local`, aplikasi berjalan tanpa akun dan tanpa sinkron, semua data di IndexedDB browser. Kewajiban masuk (D30) hanya berlaku bila Supabase terkonfigurasi: build tanpa backend tidak bisa memasukkan siapa pun, jadi layar masuk dilewati. API lokal di http://127.0.0.1:8787 menjawab `GET /api/health` dengan `{"ok":true}`, dan menjawab 500 `server_misconfigured` untuk rute yang butuh Supabase.

Hasil yang diharapkan di terminal: baris `rasa api on http://127.0.0.1:8787` dan `Local: http://localhost:5173/` dari Vite.

`npm run dev` menjalankan dua proses: API lokal dan Vite (yang meneruskan `/api` ke API itu). Hanya terbuka di komputermu. Untuk mencoba dari ponsel di jaringan yang sama, jalankan `npm run dev -- --lan` (Vite terbuka di jaringan, API tetap hanya di 127.0.0.1, jadi login dan pengingat tidak akan jalan dari ponsel).

### Mode dengan akun (Supabase dev)

Pakai proyek Supabase yang **bukan** produksi. Tes integrasi membuat dan menghapus akun di proyek itu.

1. Salin contoh env dan isi: `cp .env.example .env.local`. Setiap variabel dijelaskan di `.env.example` (mana yang rahasia, mana yang publik). `.env.local` tidak ikut git.
2. Terapkan skema ke proyek dev: ikuti [bagian Supabase di docs/DEPLOY.md](docs/DEPLOY.md#2-supabase) (`supabase link`, lalu `supabase db push`).
3. Jalankan `npm run dev`. `.env.local` dibaca oleh Vite (`VITE_*`) dan oleh API lokal (`SUPABASE_*`, `VAPID_*`, `CRON_SECRET`).

`supabase/config.toml` mengizinkan pengalihan login ke `http://localhost:5173/` dan `http://localhost:4173/`. Kalau kamu mengubah port, ubah juga daftar itu (dan lihat peringatan soal `config push` di DEPLOY.md).

## Skrip npm

| Perintah | Fungsi |
|---|---|
| `npm run dev` | API lokal (`scripts/dev-api.ts`, port 8787) dan Vite (port 5173) sekaligus. `-- --lan` membuka Vite di jaringan |
| `npm run dev:web` | Hanya Vite |
| `npm run dev:api` | Hanya API lokal, memuat ulang saat file berubah |
| `npm run build` | `tsc -p .` lalu `vite build` ke `dist/`. Plugin `rasa-precache` mengisi daftar aset dan versi ke `dist/sw.js` |
| `npm run typecheck` | Pemeriksaan tipe TypeScript |
| `npm test` | Tes unit, DST, server, dan kontrak (Vitest). Tidak butuh jaringan atau `.env.local` |
| `npm run test:watch` | Vitest mode pantau |
| `npm run test:it` | Tes integrasi ke proyek Supabase dev. Lihat peringatan di bawah |
| `npm run check:csp` | Pemeriksaan pra-deploy pada `vercel.json` dan `dist/` (jalankan setelah `npm run build`) |
| `npm run check:release` | Gerbang rilis: gagal selama masih ada placeholder `[NAMA_BESAR]` di pemberitahuan atau dokumen operator (lihat [docs/DEPLOY.md 6.5](docs/DEPLOY.md#65-gerbang-rilis-checkrelease)) |
| `npm run icons` | Membuat ulang ikon PNG dari `public/icons/icon.svg` (memakai `sharp`) |

### `npm run check:csp`

Memeriksa bahwa CSP di `vercel.json` memuat host Supabase dari `VITE_SUPABASE_URL`, bahwa bundel `dist/` tidak berisi rahasia (kunci `sb_secret_`, JWT `service_role`, nilai `SUPABASE_SECRET_KEY`, `VAPID_PRIVATE_KEY`, `CRON_SECRET`), dan bahwa tidak ada pelacak atau host Google. Tanpa `VITE_SUPABASE_URL` di lingkungan atau `.env.local`, pemeriksaan host dilewati dengan peringatan (`check-csp: ok` tetap muncul). Jalankan dengan variabel itu terisi:

```sh
npm run build && VITE_SUPABASE_URL=https://<project-ref>.supabase.co npm run check:csp
```

## Tes

```sh
npm run typecheck
npm test
npm run build
```

Pada commit ini ketiganya lolos: `npm test` menjalankan 58 berkas dan 1215 tes. Jumlahnya akan berubah seiring kode.

### Tes integrasi (`npm run test:it`): hanya ke proyek dev

Tes ini terhubung ke proyek Supabase sungguhan (`SUPABASE_URL` di `.env.local`). Tes ini membuat user uji `*@rasa.test` lewat Admin API, menghapus akun, dan menggeser jam retensi ke masa depan. Karena itu:

- Jalankan hanya dengan target eksplisit: `RASA_IT_TARGET=dev npm run test:it`. Tanpa itu tes menolak jalan (`Refusing to run: set RASA_IT_TARGET=dev on the command line`).
- Tes menolak jalan juga bila proyek punya user yang alamatnya tidak berakhiran `@rasa.test`.
- **Jangan pernah** menjalankannya ke proyek produksi, sebelum maupun sesudah peluncuran.
- Satu putaran penuh memakan waktu sekitar 11 menit (hasil pengukuran pembuat tes), dan menunggu sendiri bila Auth membatasi laju. Beri timeout lebih dari 10 menit bila lewat shell yang membatasinya.
- Pembersihan sisa: `node tests/integration/cleanup.ts` menghapus semua user `*@rasa.test` dan mencetak jumlah baris. Perintah ini butuh `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, dan `VITE_SUPABASE_PUBLISHABLE_KEY` di `.env.local`.

### Tes e2e (`tests/e2e`): hanya ke proyek dev

Sembilan skenario berjalan di Chrome sungguhan terhadap build `dist/`, API lokal, dan proyek Supabase dev: mode lokal, offline, masuk dan consent, jeda sinkron, tarik consent, hapus akun, data v1, pengingat (Web Push nyata), dan PWA. Tidak ada skrip npm untuk ini. Jalankan:

```sh
npm run build
E2E_OUT=/tmp/rasa-e2e node tests/e2e/run.mjs          # semua skenario
E2E_OUT=/tmp/rasa-e2e node tests/e2e/run.mjs 04 08    # sebagian, menurut awalan nama berkas
E2E_HEADED=1 E2E_OUT=/tmp/rasa-e2e node tests/e2e/run.mjs   # jendela Chrome terlihat
```

- Butuh Google Chrome. Jalurnya bawaan `/Applications/Google Chrome.app/...` (macOS), bisa diganti dengan `CHROME_PATH`.
- Butuh `.env.local` dengan `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, dan `CRON_SECRET` (skenario pengingat memanggil cron lokal).
- Skenario pengingat menghubungi `fcm.googleapis.com` untuk langganan dan kiriman push yang nyata. Email tidak dikirim: permintaan OTP dijawab secara lokal.
- Skrip menolak jalan bila `SUPABASE_URL` bukan proyek `ahwjgotjsmiiegetmpsy` (`ALLOWED_PROJECT_REF` di `tests/e2e/lib/env.mjs`). Bila proyek dev-mu lain, ubah konstanta itu dulu.
- Skrip membuat user `e2e-...@rasa.test` dan menghapus semuanya di akhir, juga bila ada skenario yang gagal. Jumlah sisanya dicetak. User yang alamatnya tidak berakhiran `@rasa.test` tidak disentuh.
- **Jangan pernah** menjalankannya ke proyek produksi setelah peluncuran, sama seperti `test:it`.
- Batas tes ini: tampilan "terpasang" (`display-mode: standalone`) dan aturan iOS disimulasikan di Chrome desktop, dan klik notifikasi oleh sistem operasi tidak diuji. Semua yang butuh ponsel ada di [docs/DEPLOY.md bagian 7](docs/DEPLOY.md#7-verifikasi-setelah-deploy).

## Struktur folder

```
api/index.ts            Fungsi Vercel tunggal (Hono): push, hapus akun, cron pengingat
shared/api-contract.ts  Tipe permintaan/jawaban API, dipakai klien dan API (import type saja)
src/                    Aplikasi React
  lib/                  Lapisan data: auth, sync, db (IndexedDB), push, prefs, supabase
  views/                Layar dan dialog; views/privacy/ berisi pemberitahuan privasi dalam aplikasi
  report/               Laporan PDF (D32): model laporan, penulis PDF (pdf/), pengiriman (bagikan atau unduh)
  App.tsx, i18n.ts, store.ts, stats.ts, moods.ts, styles.css
public/                 manifest.webmanifest, sw.js (service worker), ikon, lisensi font
scripts/                dev.mjs, dev-api.ts, check-csp.mjs, check-release.mjs, icons.mjs
supabase/
  config.toml           Konfigurasi Auth dan API untuk `supabase config push`
  migrations/           Skema, RLS, fungsi, cron, kuota (20261203000100 sampai 20261203000506)
  rollback/down.sql     Membongkar semua objek Rasa. Merusak data
  templates/            Email masuk dan ganti email (kode + tautan)
tests/                  unit/, server/, contract/, integration/, e2e/, fixtures/
vercel.json             Region, rewrite /api, header keamanan dan CSP
docs/                   DEPLOY.md, PRIVACY.md
```

## Lisensi

Repo ini belum punya berkas `LICENSE`, dan `package.json` menandainya `private`. Tanpa lisensi, semua hak ada pada pemiliknya. Pemilik perlu memilih lisensi sebelum orang lain memakai atau menyalin kodenya.

Komponen pihak ketiga yang ikut dikirim: font Young Serif dan Atkinson Hyperlegible Next (SIL OFL 1.1, berkasnya ada di `public/fonts/`; versi variabel untuk layar dari `@fontsource-variable/atkinson-hyperlegible-next`, versi statis 400 dan 700 dari `@fontsource/atkinson-hyperlegible-next` yang disematkan utuh ke dalam Laporan PDF, D32), dan `web-push` (MPL-2.0, dipakai tanpa modifikasi). Penulis PDF-nya ditulis sendiri (`src/report/pdf/`), tanpa pustaka PDF.
