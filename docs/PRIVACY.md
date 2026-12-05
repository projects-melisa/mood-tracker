# Privasi Rasa / Rasa privacy

Halaman ini memuat tiga hal: pemberitahuan privasi dalam **Bahasa Indonesia**, pemberitahuan yang sama dalam **English**, dan **bagian operator** (Bahasa Indonesia) untuk orang yang menjalankan Rasa. This page has the privacy notice in Indonesian, the same notice in English, and an operator section (in Indonesian) for the person who runs Rasa.

| Status | Keterangan |
|---|---|
| **Draf, belum siap rilis publik** | Pemberitahuan masih berisi placeholder (`[CONTROLLER]`, `[CONTROLLER_ADDRESS]`, `[PRIVACY_EMAIL]`, `[EMAIL_PROVIDER]`, `[EMAIL_PROVIDER_COUNTRY]`, `[EFFECTIVE_DATE]`) yang hanya bisa kamu isi. Lihat [bagian operator](#bagian-operator). |
| Bukan nasihat hukum | Teks ini analisis kepatuhan dan draf. Minta pengacara privasi meninjaunya sebelum rilis publik. |
| Sumber kebenaran | `src/views/privacy/privacy-notice.{en,id}.md`. Dua salinan di bawah diambil dari berkas itu pada commit ini, dengan tingkat judul digeser. |

Ringkasan untuk pembaca yang terburu-buru: Rasa wajib masuk sejak D30 (Google, atau email dengan kata sandi). Tanpa persetujuan sinkron, check-in hanya di perangkat. Dengan persetujuan eksplisit, check-in (data kesehatan) disimpan di Supabase Singapura dan disinkronkan. Tanpa iklan, analitik, atau pelacak. Pengguna bisa mengekspor, menarik persetujuan, atau menghapus akun sendiri di Pengaturan. Akun yang tidak aktif 24 bulan dihapus otomatis tanpa email peringatan.

## Isi

- [Pemberitahuan privasi (Bahasa Indonesia)](#pemberitahuan-privasi-bahasa-indonesia)
- [Privacy notice (English)](#privacy-notice-english)
- [Bagian operator](#bagian-operator)

---

## Pemberitahuan privasi (Bahasa Indonesia)

### Pemberitahuan privasi Rasa

Berlaku sejak [EFFECTIVE_DATE]. Versi 2026-12-05.

Rasa adalah pencatat suasana hati untuk refleksi diri. Apa yang kamu catat tentang mood bisa menggambarkan kesehatan mentalmu. Karena itu kami memperlakukannya sebagai **data kesehatan** dan hanya mengumpulkan seperlunya.

**Versi singkat**

- Rasa perlu akun: kamu masuk dengan Google, atau dengan email dan kata sandi. Selama kamu tidak menyetujui sinkron, check-in-mu hanya tersimpan di perangkatmu.
- Kalau kamu setuju, kami menyimpan check-in di server agar tersinkron di semua perangkatmu.
- Pengingat milik perangkat. Untuk itu server kami menyimpan langganan push perangkatmu dan jam pengingatnya, tanpa mood atau catatan.
- Tanpa iklan, tanpa analitik, tanpa pelacak. Kami tidak pernah menjual atau membagikan datamu untuk pemasaran.
- Kamu bisa mengekspor semua data atau menghapus akun kapan saja, langsung di Pengaturan.
- Rasa bukan alat medis dan tidak mendiagnosis atau mengobati apa pun.

#### Siapa kami

[CONTROLLER], [CONTROLLER_ADDRESS], bertanggung jawab atas datamu (Pengendali Data Pribadi). Kontak untuk urusan privasi: **[PRIVACY_EMAIL]**.

#### Dua cara memakai Rasa

Kamu perlu masuk untuk memakai Rasa, dengan akun Google atau dengan alamat email dan kata sandi yang kamu buat di Rasa. Rasa tidak mengirim email ke alamat itu. Setelah masuk, kamu memilih salah satu dari dua cara ini.

**Hanya di perangkat ini (akun tanpa sinkron).** Check-in tersimpan di penyimpanan browser di perangkat ini. Kami tidak pernah menerimanya. Kalau data browser dihapus atau perangkat hilang, check-in ikut hilang kecuali sudah kamu ekspor.

**Dengan sinkron.** Setelah kamu setuju di layar persetujuan, check-in disimpan di server kami dan tersinkron ke perangkatmu yang lain.

#### Data yang kami simpan dan alasannya

| Data | Untuk apa | Dasar hukum |
|---|---|---|
| Alamat email dan catatan masuk (sesi, waktu masuk). Bila kamu masuk dengan Google: nama dan foto profil yang dikirim Google. Bila kamu memakai kata sandi: hash kata sandi, tidak pernah kata sandinya | Memasukkanmu ke akun dan menjaga keamanannya | Menjalankan layanan yang kamu minta (UU PDP Pasal 20 ayat (2) huruf b; GDPR Pasal 6(1)(b)) |
| Check-in: mood, energi, kata emosi, aktivitas/tag, catatan, dan waktunya. Tag buatanmu | Menyimpan dan menyinkronkan jurnalmu | **Persetujuan eksplisit darimu** (UU PDP Pasal 20 ayat (2) huruf a; GDPR Pasal 6(1)(a) dan 9(2)(a)) |
| Pengaturan pengingat tiap perangkat: jam, zona waktu, "lewati kalau sudah check-in", dan, hanya selama opsi itu aktif, tanggal check-in terakhir (tanpa mood atau isinya) | Mengirim pengingat pada waktu yang tepat | Menjalankan layanan yang kamu minta saat menyalakan pengingat (UU PDP Pasal 20 ayat (2) huruf b) |
| Langganan push untuk tiap perangkat yang pengingatnya kamu aktifkan (alamat web dan kunci dari browser) | Mengantar pengingat | Menjalankan layanan, plus izin notifikasi browsermu |
| Catatan persetujuan (versi yang kamu setujui dan waktunya) | Membuktikan persetujuanmu, sesuai kewajiban hukum | Kewajiban hukum (UU PDP Pasal 24; GDPR Pasal 7(1)) |
| Log teknis di penyedia hosting (alamat IP, path halaman atau API, jenis browser, waktu) | Keamanan dan memperbaiki galat | Kepentingan yang sah untuk menjaga keamanan layanan (UU PDP Pasal 20 ayat (2) huruf f; GDPR Pasal 6(1)(f)) |

Kami **tidak** mengumpulkan nama, kontak, lokasi, atau pengenal perangkatmu, dan tidak membuat profil tentangmu. Insight dan kartu dukungan saat mood sedang rendah dihitung **di perangkatmu** dan tidak dikirim ke kami.

#### Pengingat

Notifikasi pengingat selalu memakai teks umum seperti "Lagi merasa apa?". Notifikasi tidak pernah menampilkan mood atau catatanmu, karena bisa muncul di layar kunci. Pengingat diantar oleh layanan push browsermu (Google, Apple, Mozilla, atau Microsoft, tergantung browser). Layanan itu melihat alamat perangkat dan waktu pengiriman, tetapi isi pesannya terenkripsi.

Pengingat milik perangkat, bukan akun. Saat kamu menyalakannya, perangkat ini mengirim langganan push dan pengaturan pengingatnya ke server kami. Data itu milik perangkat, tidak terhubung ke akun, nama, atau email. Menarik persetujuan sinkron atau keluar dari akun tidak mematikan pengingat; matikan lewat Pengaturan. Menghapus akun, atau keluar sambil menghapus data di perangkat, ikut mematikan pengingat di perangkat itu.

#### Pihak yang memproses data untuk kami

| Penyedia | Tugasnya | Lokasi |
|---|---|---|
| Supabase | Database, login, backup | Database di **Singapura**. Log disimpan di Uni Eropa. Dukungan dari Amerika Serikat |
| Vercel | Hosting aplikasi dan layanan pengingat | Berkas aplikasi dari jaringan global Vercel; fungsi pengingat dan akun berjalan di Singapura. Vercel, Inc. berkedudukan di Amerika Serikat |
| Google | Masuk dengan Google, bila kamu memilihnya: Google memastikan siapa kamu lalu mengirim alamat email, nama, dan foto profilmu | Amerika Serikat |

Setiap penyedia hanya boleh memakai datamu untuk menjalankan Rasa atas nama kami, berdasarkan perjanjian pemrosesan data. Sebagian negara tersebut belum ditetapkan memiliki pelindungan data yang setara dengan Indonesia atau Uni Eropa. Untuk transfer itu kami memakai pelindungan kontraktual yang mengikat (UU PDP Pasal 56 ayat (3); Klausul Kontrak Standar UE, GDPR Pasal 46). Dengan menyetujui layar persetujuan, kamu juga menyetujui transfer ini (UU PDP Pasal 56 ayat (4)).

#### Berapa lama kami menyimpannya

- **Check-in dan tag:** sampai kamu menghapusnya, menarik persetujuan, atau menghapus akun. Saat kamu menghapus check-in, isinya langsung terhapus. Penanda penghapusan kecil (tanpa isi) yang dipakai untuk sinkron dihapus dalam 30 hari.
- **Akun tidak aktif:** kalau akunmu tidak dipakai masuk atau sinkron selama 24 bulan, kami menghapusnya otomatis beserta semua datanya. Sekali masuk atau sinkron sudah cukup untuk mengulang hitungannya.
- **Hitungan percobaan masuk yang gagal:** paling lama 1 hari.
- **Langganan dan pengaturan pengingat:** sampai kamu mematikan pengingat, menghapus data di perangkat itu, browser melaporkan langganannya kedaluwarsa, pengiriman gagal 5 kali berturut-turut, atau 90 hari tanpa pengiriman berhasil dan tanpa aplikasi dibuka. Catatan pengiriman disimpan 7 hari.
- **Log hosting:** Supabase paling lama 1 hari, Vercel paling lama 1 jam.
- **Backup:** data yang sudah dihapus bisa tersisa di backup database paling lama 7 hari, lalu hilang.
- **Catatan persetujuan:** disimpan selama akunmu ada, termasuk setelah kamu menarik persetujuan, agar kami bisa menunjukkan apa yang kamu setujui dan kapan. Ikut terhapus bersama akunmu.

#### Hak-hakmu

Kapan saja kamu bisa:

- **Melihat dan mengunduh datamu.** Pengaturan → Ekspor (JSON atau CSV). Termasuk check-in, pengaturan, dan riwayat persetujuan.
- **Memperbaikinya.** Ubah check-in mana pun. Akun dengan kata sandi bisa mengganti kata sandinya di Pengaturan. Untuk mengganti alamat email, hubungi kami.
- **Menarik persetujuan.** Pengaturan → "Berhenti sinkron dan hapus data mood saya dari server". Rasa tetap jalan di perangkatmu.
- **Menghapus akun.** Pengaturan → Hapus akun. Akun dan semua data terkait dihapus dari server kami, dan data Rasa di perangkat ini dibersihkan.
- **Menghubungi kami** untuk membatasi pemrosesan, menanyakan isi pemberitahuan ini, atau permintaan yang tidak bisa dilakukan di aplikasi. Kirim email ke [PRIVACY_EMAIL]. Permintaan akses, perbaikan, pembatasan, atau penghentian pemrosesan kami jalankan paling lambat **3 x 24 jam** (tenggat UU PDP), dan permintaan lain kami jawab paling lambat satu bulan.
- **Mengadu** ke otoritas pelindungan data: di Indonesia, lembaga pelindungan data pribadi setelah terbentuk; di Uni Eropa, otoritas di negara tempat tinggalmu.

#### Usia

Kamu harus berusia minimal 18 tahun untuk memakai Rasa, karena Rasa perlu akun. Selama kamu tidak menyetujui sinkron, check-in-mu tidak pernah sampai ke kami. Yang sampai hanya data akunmu (lihat tabel di atas), log teknis singkat di penyedia hosting (lihat di atas) saat aplikasi dimuat, dan, kalau kamu menyalakan pengingat, langganan push serta pengaturan pengingat perangkatmu.

#### Keamanan

Data dikirim terenkripsi (HTTPS). Aturan akses database membuat setiap akun hanya bisa menjangkau barisnya sendiri. Kunci rahasia hanya ada di server. Akses tim kami dibatasi dan dilindungi login dua langkah. Bila terjadi kegagalan pelindungan yang mengenai datamu, kami memberitahumu dan lembaga PDP secara tertulis paling lambat 3 x 24 jam (UU PDP Pasal 46), serta otoritas di Uni Eropa dalam 72 jam bila diwajibkan (GDPR Pasal 33).

#### Bukan alat medis

Rasa adalah alat refleksi diri. Rasa tidak mendiagnosis, memantau, atau mengobati kondisi apa pun dan bukan pengganti tenaga profesional. Kalau kamu sedang kesulitan atau dalam bahaya, hubungi layanan darurat setempat atau cari layanan bantuan di findahelpline.com.

#### Perubahan

Kalau kami mengubah data yang dikumpulkan atau tujuannya, kami memberitahumu di aplikasi **sebelum** perubahan berlaku, dan meminta persetujuan ulang bila perlu.

---

## Privacy notice (English)

### Rasa privacy notice

Effective [EFFECTIVE_DATE]. Version 2026-12-02.

Rasa is a mood tracker for self-reflection. What you log about your mood can say a lot about your mental health, so we treat it as **health data** and keep what we collect to a minimum.

**Short version**

- Rasa needs an account: you sign in with Google, or with an email and a password. Until you agree to sync, your check-ins stay only on your device.
- If you agree, we store your check-ins on our server so they sync across your devices.
- No ads, no analytics, no trackers, and we never sell or share your data for marketing.
- You can export everything or delete your account at any time, right in Settings.
- Rasa is not a medical device and does not diagnose or treat anything.

#### Who we are

[CONTROLLER], [CONTROLLER_ADDRESS], is responsible for your data (the "controller"). Contact for anything about privacy: **[PRIVACY_EMAIL]**.

#### Two ways to use Rasa

You need to sign in to use Rasa, with your Google account or with an email address and a password you create in Rasa. Rasa sends no email to that address. Once signed in, you choose one of these two ways.

**On this device only (account without sync).** Your check-ins live in your browser's storage on this device. We never receive them. If you clear your browser data or lose the device, they are gone unless you exported them.

**With sync.** After you agree on the consent page, your check-ins are stored on our server and synced to your other devices.

#### What we store and why

| What | Why | Legal basis |
|---|---|---|
| Your email address and sign-in records (sessions, sign-in times). If you sign in with Google: the name and profile photo Google sends. If you use a password: a hash of it, never the password itself | To sign you in and keep your account secure | Providing the service you asked for (GDPR Art. 6(1)(b); UU PDP Art. 20(2)(b)) |
| Your check-ins: mood, energy, emotion words, activities/tags, notes, and when you logged them. Your custom tags | To keep and sync your journal | **Your explicit consent** (GDPR Art. 6(1)(a) and 9(2)(a); UU PDP Art. 20(2)(a)) |
| Reminder settings: times, time zone, language, "skip if I already checked in", and the date of your last check-in | To send reminders at the right time | Providing the service (Art. 6(1)(b); UU PDP Art. 20(2)(b)) |
| Push subscription for each device where you turn on reminders (a web address and keys from your browser) | To deliver reminders | Providing the service, and your browser's notification permission |
| Your consent record (which version you agreed to, and when) | To prove that you agreed, as the law requires | Legal obligation (GDPR Art. 7(1); UU PDP Art. 24) |
| Technical logs kept by our hosting providers (IP address, page or API path, browser type, time) | Security and fixing errors | Legitimate interest in keeping the service secure (GDPR Art. 6(1)(f); UU PDP Art. 20(2)(f)) |

We do **not** collect your name, contacts, location, or device identifiers, and we do not build a profile of you. Insights and the low-mood support card are calculated **on your device**. They are not sent to us.

#### Reminders

Reminder notifications always use generic text such as "How are you feeling?". They never show your moods or notes, because notifications can be seen while your phone is locked. Your browser's push service (Google, Apple, Mozilla or Microsoft, depending on your browser) delivers them. That service sees the device address and the time of delivery, but the message content is encrypted.

Reminders need sync to be on, because your reminder times are stored with your account. If you withdraw consent, your reminder settings are deleted and reminders stop until you agree again.

#### Who processes your data for us

| Provider | What they do | Where |
|---|---|---|
| Supabase | Database, sign-in, backups | Database in **Singapore**. Logs are stored in the EU. Support from the US |
| Vercel | Hosts the app and the reminder service | App files from Vercel's global network; the reminder and account functions run in Singapore. Vercel, Inc. is in the United States |
| Google | Sign-in with Google, if you choose it: Google confirms who you are and sends your email address, name and profile photo | United States |

Each provider may only use your data to run Rasa for us, under a data processing agreement. Some of these countries do not have data protection law that the EU or Indonesia has recognised as equivalent. For those transfers we rely on contractual safeguards, the EU Standard Contractual Clauses (GDPR Art. 46; UU PDP Art. 56(3)). By agreeing on the consent page you also accept these transfers (UU PDP Art. 56(4)).

#### How long we keep it

- **Check-ins and tags:** until you delete them, withdraw consent, or delete your account. When you delete a check-in, its content is erased immediately, and a small deletion marker (no content) used for syncing is removed within 30 days.
- **Inactive accounts:** if there has been no sign-in or sync on your account for 24 months, we delete it automatically, with all its data. Signing in or syncing once resets the clock.
- **Failed sign-in counts:** up to 1 day.
- **Push subscriptions:** until you turn reminders off, sign out on that device, or the browser reports the subscription as expired.
- **Hosting logs:** Supabase up to 1 day, Vercel up to 1 hour.
- **Backups:** deleted data can remain in database backups for up to 7 days, then disappears.
- **Consent record:** kept while your account exists, including after you withdraw consent, so we can show what you agreed to and when. It is deleted with your account.

#### Your rights

You can, at any time:

- **See and download your data.** Settings → Export (JSON or CSV). This includes check-ins, settings and your consent history.
- **Correct it.** Edit any check-in. An account with a password can change it in Settings. To change your email address, contact us.
- **Withdraw consent.** Settings → "Stop syncing and delete my mood data from the server". Rasa keeps working on your device.
- **Delete your account.** Settings → Delete account. This erases your account and everything linked to it from our server and clears Rasa from this device.
- **Ask us** to restrict processing, explain anything in this notice, or handle a request the app can't. Write to [PRIVACY_EMAIL]. We act on requests to access, correct, restrict or stop processing within **3 x 24 hours** (the Indonesian legal deadline), and answer any other request within one month at the latest.
- **Complain** to a data protection authority: in the EU, the authority where you live; in Indonesia, the personal data protection authority (lembaga PDP) once it is established.

#### Age

You must be at least 18 to use Rasa, because Rasa needs an account. Until you agree to sync, none of your check-ins or settings reach us; only your account details (see the table above) and our hosting provider's short-lived technical logs (see above) are created.

#### Security

Data travels encrypted (HTTPS). Database access rules allow each account to reach only its own rows. Secret keys stay on the server. Access by our team is limited and protected with two-factor sign-in. If a breach affects your data, we will tell you and the Indonesian data protection authority in writing within 3 x 24 hours (UU PDP Art. 46), and the EU authority within 72 hours where required (GDPR Art. 33).

#### Not a medical device

Rasa is a self-reflection tool. It does not diagnose, monitor, or treat any condition and is no substitute for a professional. If you are struggling or in danger, contact local emergency services or find a helpline at findahelpline.com.

#### Changes

If we change what we collect or why, we'll tell you in the app **before** the change takes effect and ask for your consent again where needed.

---

## Bagian operator

Bagian ini untuk kamu, orang yang menjalankan Rasa, bukan untuk pengguna. Isinya: apa yang masih harus kamu isi, siapa memproses data, berapa lama data disimpan menurut kode, cara menangani permintaan pengguna, dan daftar tanggung jawab non-teknis saat peluncuran. Setiap angka retensi di bawah dicek terhadap migrasi SQL dan `api/index.ts` pada commit ini.

*(English summary: the operator section below is in Indonesian. It lists the placeholders you must fill, who processes the data, the retention that the code really applies, how to handle data subject requests, and the launch duties that are not code.)*

> Ini ringkasan teknis dan panduan operasional, bukan nasihat hukum. Butir bertanda ⚖️ sebaiknya kamu putuskan bersama pengacara privasi sebelum rilis publik, terutama karena mood, energi, kata emosi, aktivitas, dan catatan diperlakukan sebagai **data kesehatan** (GDPR Pasal 9; UU PDP Pasal 4 ayat (2) huruf a).

### Placeholder yang harus kamu isi

Di kedua berkas `src/views/privacy/privacy-notice.en.md` dan `privacy-notice.id.md`. Salinan di halaman ini ikut diperbarui setelahnya (lihat [Menyunting pemberitahuan](#menyunting-pemberitahuan)).

| Placeholder | Arti | Keputusan | Status |
|---|---|---|---|
| `[CONTROLLER]` | Nama pribadi atau badan hukum pengendali data | K-01 ⚖️ | **Terbuka** |
| `[CONTROLLER_ADDRESS]` | Alamat atau negara pengendali | K-01 ⚖️ | **Terbuka** |
| `[PRIVACY_EMAIL]` | Email khusus permintaan privasi, misalnya `privacy@<domain>` | K-02 | **Terbuka** |
| `[EMAIL_PROVIDER]` | Nama penyedia SMTP untuk email masuk | K-05 | **Terbuka**, menunggu SMTP kustom |
| `[EMAIL_PROVIDER_COUNTRY]` | Negara penyedia SMTP | K-05 | **Terbuka** |
| `[EFFECTIVE_DATE]` | Tanggal berlaku pemberitahuan | | **Terbuka** |

Aplikasi tidak boleh dirilis publik selama salah satunya masih ada: `npm run check:release` gagal sampai semuanya terisi (cara kerjanya ada di [DEPLOY.md, langkah 3.4](DEPLOY.md#34-periksa-build-dan-gerbang-rilis-sebelum-deploy)). Keputusan lain yang masih terbuka menurut audit privasi: paket Vercel (K-04), pasar UE dan wakil UE (K-08, K-09 ⚖️), registrasi PSE di Indonesia (K-11 ⚖️), dan pejabat PDP atau DPO (K-02, PR-41 ⚖️).

### Peran

- **Pengendali data:** kamu (atau badan hukummu), setelah mengisi `[CONTROLLER]`.
- **Prosesor:** Supabase, Vercel, dan Google (hanya untuk orang yang memilih masuk dengan Google). Sejak D29 Rasa tidak mengirim email, jadi tidak ada penyedia SMTP. Layanan push (Google, Apple, Mozilla, Microsoft) dipilih oleh browser pengguna, bukan oleh Rasa. Mereka hanya menerima alamat langganan dan muatan terenkripsi ([RFC 8291](https://www.rfc-editor.org/rfc/rfc8291)).

### Data yang diproses dan retensinya

Peta ini juga berfungsi sebagai catatan aktivitas pemrosesan (GDPR Pasal 30). Jaga tetap mutakhir bila skema berubah (tes `schema.test.ts` memeriksa kolom tabel `public`).

| Data | Kategori | Disimpan di | Tujuan | Berapa lama (menurut kode) |
|---|---|---|---|---|
| Alamat email, metadata Auth (id, waktu daftar dan masuk, sesi). Akun Google: nama dan foto profil dari Google (di `auth.identities` dan `raw_user_meta_data`). Akun kata sandi (D29): alamat `pw-<uuid>@users.rasa.invalid` sebagai pengganti di `auth.users`, alamat asli di `user_metadata.login_email` | Umum | Supabase Auth, Singapura | Masuk dan keamanan sesi | Sampai akun dihapus |
| `private.password_accounts` (D29): alamat email untuk masuk dan hash scrypt kata sandi | Umum | Supabase, hanya dibaca fungsi Vercel (`service_role`) | Masuk dengan email dan kata sandi | Sampai akun dihapus (cascade dari `auth.users`) |
| `private.login_throttle` (D29): jumlah percobaan masuk yang gagal per HMAC alamat email, per HMAC alamat IP, dan pendaftaran per HMAC alamat IP. Kunci HMAC adalah `CRON_SECRET` | Teknis | Supabase | Mencegah tebak kata sandi | Jendela 15 menit; baris dihapus setelah 1 hari (`private.purge_login_throttle_at`, job `rasa-purge-throttle` 03:41 UTC) |
| `entries`: waktu, mood, energi, kata emosi, tag, catatan | **Kesehatan** | Supabase Postgres, Singapura, dan backup | Menyimpan dan menyinkronkan check-in | Sampai pengguna menghapus, menarik persetujuan, atau menghapus akun. Check-in yang dihapus dikosongkan isinya saat itu juga; penanda kosongnya dihapus setelah 30 hari |
| `user_settings`: tag kustom (bisa sensitif), jam pengingat, zona waktu, bahasa, opsi lewati | Tag: kesehatan. Sisanya umum | Supabase | Sinkron tag dan pengaturan antarperangkat (sejak D26 tidak lagi dipakai untuk mengirim pengingat) | Sampai diubah, persetujuan ditarik, atau akun dihapus |
| `consents`: versi persetujuan, versi pemberitahuan, bahasa, waktu setuju dan tarik | Umum | Supabase | Membuktikan persetujuan | Selama akun ada (juga setelah ditarik). Ikut terhapus bersama akun |
| `push_devices` (D26, tanpa akun): alamat langganan dan kunci dari browser, jam pengingat, zona waktu, opsi lewati, dan tanggal check-in terakhir hanya selama opsi lewati aktif | Teknis (tanggal check-in terakhir menunjukkan bahwa seseorang memakai aplikasi pencatat mood pada hari itu, tanpa isinya) | Supabase, dibaca dan ditulis fungsi Vercel | Mengirim pengingat | Dihapus saat pengingat dimatikan, keluar sambil menghapus data perangkat, hapus akun, jawaban 404 atau 410 dari layanan push, 5 kegagalan berturut-turut, atau 90 hari tanpa pengiriman berhasil dan tanpa pembaruan dari aplikasi (`private.purge_push_devices_at`, job `rasa-purge-devices` 03:29 UTC). Batas proyek 20.000 perangkat |
| `device_reminder_log`: catatan pengingat yang sudah diklaim per perangkat | Teknis | Supabase | Mencegah pengiriman ganda | 7 hari |
| `push_subscriptions`, `reminder_log` (model lama, per akun) | Teknis | Supabase | Tidak dipakai lagi sejak D26; tabel dibiarkan agar fungsi lama tetap utuh | Kosong di produksi saat D26 dirilis |
| Penanda internal (`private.sync_rate`, `private.push_test_state`, `private.entry_quota`) | Teknis | Supabase | Batas laju dan kuota | Laju dan uji push: 1 hari. Kuota: selama akun ada |
| Log audit Auth | Umum, teknis | Supabase | Keamanan | Dibersihkan setelah 30 hari. Tulis ke database sebaiknya dimatikan ([DEPLOY.md 4.6](DEPLOY.md#46-matikan-penulisan-audit-log-ke-database)) |
| Log teknis hosting (IP, path, user agent, waktu) | Umum, teknis | Log Supabase (disimpan di UE), log runtime Vercel | Keamanan dan operasi | Mengikuti paket: Supabase Free 1 hari, Vercel Hobby 1 jam. Lihat catatan di bawah |
| Data di perangkat: IndexedDB, antrean, token sesi, cache service worker | Kesehatan, di perangkat pengguna | Perangkat pengguna | Bekerja offline | Sampai pengguna keluar dan memilih menghapus, atau menghapus akun |
| Surat permintaan hak subjek data | Umum, mungkin kesehatan | Kotak surat operator | Menjawab permintaan | Tentukan sendiri ⚖️ (usulan audit: paling lama 12 bulan sesudah selesai) |

**Retensi otomatis harian.** Job `rasa-purge` memanggil `purge_old()` tiap hari 03:17 UTC. Selain baris di tabel, job ini menghapus **akun yang tidak aktif 24 bulan** (aktivitas = masuk terakhir, penyegaran sesi, atau penulisan data sendiri) dan **pendaftaran yang tidak pernah dikonfirmasi setelah 7 hari**. Kode di `supabase/migrations/20261203000501_push_reminders_purge.sql`, `private.purge_old_at`.

**Peringatan bulan ke-23 tidak ada.** Rencana awal memuat email peringatan sebelum akun tidak aktif dihapus. Itu belum dibangun (butuh SMTP kustom dan kode tambahan). Pemberitahuan di aplikasi karena itu hanya berjanji bahwa akun dihapus otomatis setelah 24 bulan tanpa masuk atau sinkron. **Jangan mengembalikan kalimat "kami mengirim email"** sebelum peringatannya benar-benar bekerja, dan ubah teks pemberitahuan serta tesnya bersamaan.

**Retensi log terikat paket.** Pemberitahuan menyebut Supabase paling lama 1 hari dan Vercel paling lama 1 jam. Itu nilai Supabase Free dan Vercel Hobby. Kalau paketmu naik, ubah teks dan tes sekaligus ([DEPLOY.md, langkah 3.4](DEPLOY.md#34-periksa-build-dan-gerbang-rilis-sebelum-deploy)). Sumber: [Supabase logs](https://supabase.com/docs/guides/telemetry/logs), [Vercel runtime logs](https://vercel.com/docs/logs/runtime).

**Backup.** Pemberitahuan menyebut data yang dihapus bisa tersisa di backup paling lama 7 hari. Itu batas atas: Supabase menyimpan backup harian 7 hari di Pro, dan paket Free tidak punya retensi backup harian yang dinyatakan ([dokumentasi backup](https://supabase.com/docs/guides/platform/backups)). Periksa di dashboard apa yang berlaku untuk paketmu.

### Prosesor, lokasi, dan perjanjian

| Pihak | Peran | Lokasi | Perjanjian (DPA) | Yang harus kamu lakukan |
|---|---|---|---|---|
| Supabase | Database, Auth, backup | Database di Singapura. Log, telemetri, dukungan, dan penagihan bisa diproses di luar region; log disimpan di UE | DPA berlaku dengan menerima ketentuan layanan, dan memuat Klausul Kontrak Standar UE ([Data residency FAQ](https://supabase.com/legal/privacy-resources/data-residency-and-transfers-faq), [DPA](https://supabase.com/legal/customer-resources/data-processing-addendum)) | Unduh dan simpan salinan DPA versi berlaku. Langganan notifikasi perubahan sub-prosesor ([daftar](https://supabase.com/legal/subprocessors)) |
| Vercel | Hosting aplikasi dan fungsi pengingat/akun | Fungsi di Singapura (`regions: ["sin1"]` di `vercel.json`). Berkas aplikasi disajikan dari jaringan global. Vercel, Inc. berkedudukan di AS | DPA Vercel berlaku untuk paket **Pro dan Enterprise** ([DPA](https://vercel.com/legal/dpa)); syarat layanan membatasi Hobby untuk pemakaian pribadi atau non-komersial ([Terms](https://vercel.com/legal/terms)) | Putuskan paket (K-04) dengan memperhatikan itu ⚖️. Jangan aktifkan Web Analytics, Speed Insights, Log Drains, atau Observability Plus tanpa merevisi pemberitahuan |
| Google | Masuk dengan Google (OAuth): memastikan identitas, mengirim email, nama, dan foto profil ke Supabase Auth | Google LLC, AS | Google API Services User Data Policy berlaku untuk klien OAuth; Rasa hanya meminta cakupan `openid email profile` | Buat klien OAuth di Google Cloud dengan layar persetujuan yang menautkan pemberitahuan privasi ⚖️ |
| Layanan push browser | Mengantar notifikasi | Dipilih browser pengguna | Di luar kendalimu | Isi notifikasi selalu teks umum dan terenkripsi |

Data pengguna bisa berpindah ke Singapura (database), UE (log Supabase), dan AS (Vercel, penyedia SMTP, dukungan Supabase, layanan push). Menurut analisis privasi, Singapura tidak punya keputusan kecukupan UE dan lembaga PDP Indonesia belum menetapkan negara "setara", jadi pemberitahuan bersandar pada pelindungan kontraktual (SCC di DPA; UU PDP Pasal 56 ayat (3)) dan persetujuan pengguna (Pasal 56 ayat (4)). ⚖️ Minta pengacara memastikan ini sebelum rilis publik.

Tidak ada analitik, pelacak, atau skrip pihak ketiga di aplikasi. Font di-host sendiri. Peninjauan kode dan `npm run check:csp` menjaga itu.

### Hak pengguna dan cara menanganinya

Target internal: **3 x 24 jam** untuk setiap permintaan akses, perbaikan, pembatasan, atau penghentian pemrosesan (tenggat UU PDP Pasal 30, 32, 40, 41), dan paling lambat satu bulan untuk permintaan lain (GDPR Pasal 12(3)). Pemberitahuan berjanji persis itu.

| Hak | Cara di aplikasi | Bila lewat email ke `[PRIVACY_EMAIL]` |
|---|---|---|
| Melihat dan mengunduh data | Pengaturan, Ekspor JSON atau CSV | Arahkan ke aplikasi. Lihat catatan ekspor di bawah untuk riwayat persetujuan |
| Memperbaiki | Ubah check-in. Akun kata sandi mengganti kata sandinya di Pengaturan. Email tidak bisa diganti di aplikasi sejak D29 | Ganti alamat email secara manual: untuk akun kata sandi ubah `private.password_accounts.email` dan `user_metadata.login_email` sesudah memastikan pemiliknya |
| Menarik persetujuan | Pengaturan, "Berhenti sinkron dan hapus data mood saya dari server": menghapus entri, tag, dan pengaturan dari server saat itu juga. Akun tetap ada. Pengingat milik perangkat (D26), jadi tetap jalan sampai dimatikan di Pengaturan | Arahkan ke aplikasi |
| Menghapus akun | Pengaturan, Hapus akun (ketik kata konfirmasi). Menghapus semua baris, baris log audit Auth, dan user Auth, lalu membersihkan data di perangkat. Aplikasi juga mematikan pengingat perangkat itu (baris `push_devices`-nya dihapus) | Lihat prosedur di bawah |
| Membatasi atau menunda | Jeda sinkron di Pengaturan, dan mode "hanya di perangkat ini" | Tangani manual dan catat |
| Mengadu | Ke otoritas pelindungan data. Di Indonesia, lembaga PDP setelah terbentuk. Di UE, otoritas negara tempat tinggal | |

**Verifikasi identitas.** Usulan analisis privasi: jawab hanya dari dan ke alamat email yang terdaftar pada akun itu.

**Catatan ekspor.** Ekspor JSON dibuat di `exportJson()` (`src/lib/data.ts`). Saat sinkron aktif, tidak dijeda, dan perangkat online, ekspor ditarik dari server dan memuat check-in, pengaturan (termasuk zona waktu `tz`), riwayat persetujuan, metadata perangkat push, dan email akun. Ekspor diambil dari perangkat bila sinkron dijeda di perangkat ini, sinkron mati atau persetujuan ditarik, pertanyaan perangkat belum dijawab, perangkat offline, atau pembacaan server gagal. Bila pengguna masuk, riwayat persetujuannya dibaca dari server hanya bila perangkat online **dan sinkron tidak dijeda**, dengan batas 5 detik. Bila tidak, berkas membawa `consentsUnavailable: true` dan riwayat kosong. Data di perangkat yang milik akun lain diekspor tanpa email akun dan tanpa riwayat persetujuan. Untuk pengguna yang tidak masuk, tidak ada riwayat persetujuan karena tidak ada akun. Jadi bila pengguna meminta riwayat persetujuan lewat email dan penanda itu ada, minta pengguna melanjutkan sinkron (bila dijeda) lalu mengekspor ulang saat online, atau baca baris `public.consents` milik pengguna itu (kolom `consent_version`, `notice_version`, `locale`, `granted_at`, `withdrawn_at`) dan kirimkan. Catat bahwa kamu membuka data itu, dan jangan membuka tabel `entries` kecuali pengguna memintanya. Alur ini dibaca dari kode dan tes unit (`tests/unit/lib/data.test.ts`, termasuk jalur jeda dan batas waktu), belum dicoba di browser.

**Menghapus akun atas permintaan email** (pengguna tidak bisa masuk). Di dashboard Supabase, Authentication, Users, hapus user itu (periksa di dashboard). Semua tabel Rasa mereferensikan `auth.users` dengan `on delete cascade`, jadi baris `entries`, `user_settings`, `consents`, `push_subscriptions`, `reminder_log`, dan penanda internal ikut terhapus. Baris log audit Auth tidak ikut terhapus oleh cascade; job harian membersihkannya setelah 30 hari, dan penulisannya sebaiknya sudah dimatikan. Buktikan hasilnya dengan fungsi khusus operator, di SQL Editor:

```sql
select public.account_footprint('<uuid user>'::uuid, '<email user>');
```

Fungsi ini (migrasi `0506`) mengembalikan jumlah baris per tabel untuk user itu, termasuk baris log audit yang cocok lewat id atau email. **Harus tampak:** semua angka 0. Kalau user sudah terhapus, berikan emailnya lewat argumen kedua supaya baris log audit berdasarkan email tetap terhitung. Prosedur ini ditulis dari membaca kode dan belum dijalankan terhadap proyek sungguhan.

### Insiden kebocoran data

Tenggat: **3 x 24 jam secara tertulis ke pengguna terdampak dan ke lembaga** (UU PDP Pasal 46, tanpa ambang risiko), dan **72 jam ke otoritas UE** bila ada pengguna di UE dan risikonya tidak kecil (GDPR Pasal 33). Pemberitahuan privasi sudah memuat janji ini.

Belum ada `docs/INCIDENT.md` dan belum ada DPIA (`docs/DPIA.md`). Keduanya disyaratkan analisis privasi (PR-38 dan PR-40, ⚖️) dan harus kamu tulis sebelum rilis publik. Isi minimal pemberitahuan menurut Pasal 46 ayat (2): data yang terungkap, kapan dan bagaimana terungkap, dan upaya pemulihan. Siapkan sebelumnya: siapa yang memutuskan, templat email dua bahasa, kontak Supabase, Vercel, dan penyedia SMTP, dan cara mengirim email massal ke semua pengguna. Ingat bahwa lembaga PDP belum terbentuk per Oktober 2026 menurut analisis privasi, jadi tanyakan ke pengacara ke mana pemberitahuan "lembaga" ditujukan ⚖️.

Untuk forensik: log audit Auth hanya 30 hari, log Supabase 1 hari (Free) atau 7 hari (Pro), log Vercel 1 jam (Hobby) atau 1 hari (Pro). Fungsi tidak mencatat isi permintaan, email, token, alamat langganan push, atau id entri (hanya kode status dan nama rute).

### Tanggung jawab orang saat peluncuran

Daftar ini dari audit privasi implementasi (`reviews/privacy.md` §5 milik misi pembuatnya), disesuaikan dengan keadaan kode sekarang. Langkah teknisnya ada di [DEPLOY.md](DEPLOY.md).

- [ ] **Pengendali dan kontak (K-01, K-02).** Isi `[CONTROLLER]`, `[CONTROLLER_ADDRESS]`, `[PRIVACY_EMAIL]` di kedua pemberitahuan.
- [ ] **Tanggal berlaku.** Isi `[EFFECTIVE_DATE]`.
- [ ] **Versi.** Bila isi pemberitahuan berubah setelah ada pengguna sungguhan, naikkan `NOTICE_VERSION` (`src/lib/auth.ts`). Bila yang berubah adalah tujuan atau jenis data, naikkan juga `CONSENT_VERSION` di kode dan di SQL (`private.min_consent_version()`) supaya pengguna diminta setuju lagi.
- [ ] **Cek rilis.** `npm run check:release` lulus (skrip ini memeriksa keenam placeholder dan setiap kata huruf besar dalam kurung siku di pemberitahuan).
- [ ] **DPA Supabase.** Simpan salinan. Langganan notifikasi sub-prosesor.
- [ ] **Vercel (K-04).** Pilih paket dengan memperhatikan DPA-nya. Pastikan region fungsi tetap `sin1`. Jangan aktifkan Web Analytics, Speed Insights, Log Drains, Observability Plus.
- [ ] **SMTP (K-05).** Siapkan SMTP kustom dengan DPA dan template netral (tier Free menolak template kustom). Catat nama dan negaranya di pemberitahuan.
- [ ] **Retensi log.** Angka di pemberitahuan sesuai paketmu. Ubah teks dan tes bersamaan bila paket naik.
- [ ] **Dashboard Supabase.** "Write audit logs to the database" mati. MFA aktif di akun Supabase, Vercel, penyedia git, dan penyedia email. **CAPTCHA Auth tidak diaktifkan saat peluncuran** (keputusan D28): kode tidak mengirim `captchaToken`, CSP memblokir widget, dan penyedia CAPTCHA adalah prosesor baru yang harus masuk pemberitahuan ini. Mengaktifkannya kelak butuh keputusanmu soal penyedia plus perubahan klien, CSP, dan pemberitahuan ([DEPLOY.md 4.5](DEPLOY.md#45-captcha)). Audit privasi menulis CAPTCHA aktif sebagai tanggung jawabmu; keputusan itu mengoreksinya.
- [ ] **`VAPID_SUBJECT`.** Alamat operasional atau privasi, bukan email pribadi (dikirim ke layanan push).
- [ ] **Vault.** `rasa_app_url` dan `rasa_cron_secret` terisi ([DEPLOY.md langkah 5](DEPLOY.md#5-pengingat-pg_cron-ke-vercel)).
- [ ] **Nomor krisis (K-10).** Verifikasi ulang Healing119 (119 ext. 8), healing119.id, dan 112 sebelum rilis dan berkala.
- [ ] **Dokumen akuntabilitas ⚖️.** DPIA (wajib untuk data spesifik menurut UU PDP Pasal 34 ayat (2) huruf b), runbook insiden, prosedur permintaan subjek data lewat email (bagian di atas bisa jadi dasar).
- [ ] **Keputusan hukum ⚖️.** Pasar UE dan AS, wakil di UE (GDPR Pasal 27), registrasi PSE (K-11), dan teks resmi PP 33/2026 (berlaku 16 Januari 2027, menurut sumber sekunder dalam analisis privasi).
- [ ] **Setelah peluncuran.** Jangan pernah menjalankan `npm run test:it` ke proyek produksi, dan buktikan 0 user `@rasa.test` sebelum rilis ([DEPLOY.md 6.1](DEPLOY.md#61-tidak-ada-akun-uji-di-proyek-produksi)).

### Menyunting pemberitahuan

Sumber kebenaran teks pemberitahuan adalah `src/views/privacy/privacy-notice.en.md` dan `privacy-notice.id.md` (itu yang ikut ke bundel dan tampil di aplikasi). Dua bagian di atas halaman ini adalah salinan dari berkas itu pada commit ini, dengan tingkat judul digeser dua level. Kalau kamu mengubah berkas sumber, perbarui salinan di sini, dan jalankan `npm test`: `tests/unit/ui/privacyNotice.test.ts` mengunci frasa penting (retensi akun tidak aktif, angka log dan backup, pengingat butuh sinkron, tenggat jawaban, tenggat insiden, tujuh butir retensi) dan akan gagal bila teks dan kode tidak lagi sejalan.

### Analisis yang menjadi dasar

Peta data dan persyaratan (PR-01 sampai PR-44, K-01 sampai K-11) berasal dari analisis privasi pembuat Rasa pada 2026-12-02 dan audit implementasinya pada 2026-12-03. Hasil audit: tidak ada temuan kritis atau tinggi yang terbuka; yang tersisa adalah gerbang rilis (placeholder) dan temuan rendah. Dokumen asli ada di folder misi (`artifacts/privacy-requirements.md`, `reviews/privacy.md`), bukan di repo ini. Dasar hukum yang dikutip: [GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj) dan [UU PDP No. 27/2022 (JDIH Komdigi)](https://jdih.komdigi.go.id/produk_hukum/view/id/832/t/crc32/).
