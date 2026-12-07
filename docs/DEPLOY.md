# Men-deploy Rasa ke Vercel dan Supabase

Panduan ini membawa kamu dari repo yang baru di-clone sampai Rasa berjalan di produksi, dengan akun Supabase dan Vercel milikmu sendiri. Ikuti urutannya: beberapa langkah memakai hasil langkah sebelumnya (misalnya alamat produksi dari Vercel dipakai di pengaturan login Supabase dan di Vault).

Cara membaca: kotak `- [ ]` adalah langkah yang kamu centang sendiri. Blok "Harus tampak" menyebut hasil yang menandakan langkah berhasil. Hal yang tidak bisa diperiksa dari kode (tampilan dashboard, harga, batas paket) ditulis "periksa di dashboard" dan diberi tautan dokumentasi resmi, karena menu dashboard bisa berubah.

> **Satu hal sebelum mulai.** Proyek Supabase yang akan jadi produksi tidak boleh dipakai untuk `npm run test:it`. Tes itu membuat dan menghapus akun dan menggeser jam retensi. Siapkan proyek Supabase kedua khusus pengembangan dan tes (lihat [langkah 6](#6-pembersihan-dan-pemeriksaan-sebelum-peluncuran)). Bila proyek produksimu sudah pernah dipakai untuk `test:it` atau tes e2e (seperti proyek pengembangan repo ini, D15), jalankan pembersihan di [6.1](#61-tidak-ada-akun-uji-di-proyek-produksi) sebelum peluncuran dan jangan jalankan `test:it` ke sana lagi.

## Isi

1. [Persiapan](#1-persiapan)
2. [Supabase: database](#2-supabase)
3. [Vercel](#3-vercel)
4. [Supabase: login dan email](#4-supabase-login-dan-email)
5. [Pengingat: pg_cron ke Vercel](#5-pengingat-pg_cron-ke-vercel)
6. [Pembersihan dan pemeriksaan sebelum peluncuran](#6-pembersihan-dan-pemeriksaan-sebelum-peluncuran)
7. [Verifikasi setelah deploy](#7-verifikasi-setelah-deploy)
8. [Operasi rutin](#8-operasi-rutin)
9. [Rollback](#9-rollback)
10. [Pemecahan masalah](#10-pemecahan-masalah)

## 1. Persiapan

### Yang kamu butuhkan

- [ ] Akun Supabase dengan proyek di region **Southeast Asia (Singapore)**. Pemberitahuan privasi menyebut Singapura, jadi region ini bagian dari janji ke pengguna.
- [ ] Akun Vercel dan repo ini di GitHub, GitLab, atau Bitbucket (impor proyek lewat dashboard Vercel).
- [ ] Domain atau subdomain untuk produksi, misalnya `rasa.example.com`. Alamat `*.vercel.app` bawaan juga bisa dipakai, tetapi tulis persis alamat yang dipakai pengguna.
- [ ] Penyedia SMTP untuk email masuk (misalnya penyedia email transaksional). Email bawaan Supabase hanya mengirim ke anggota tim organisasi dan tidak untuk produksi ([dokumentasi SMTP](https://supabase.com/docs/guides/auth/auth-smtp)). Tanpa SMTP kustom, tidak ada pengguna lain yang bisa masuk.
- [ ] Supabase CLI di komputermu. Perintah di panduan ini dicek bentuknya di CLI 2.75.0 (`supabase db push --help`, dan seterusnya). Versi lain bisa punya flag berbeda.
- [ ] Node.js 22.18 atau lebih baru dan `npm install` sudah dijalankan di repo ini (lihat [README](../README.md#jalankan-lokal)).
- [ ] Autentikasi dua langkah (MFA) aktif di akun Supabase, Vercel, penyedia git, dan penyedia email. Pemberitahuan privasi berjanji akses tim dilindungi login dua langkah.
- [ ] Kamu sudah memutuskan identitas pengendali data dan email privasi. Lihat [PRIVACY.md](PRIVACY.md#bagian-operator). Isi placeholder sebelum rilis publik.

### Buat rahasia produksi

Buat nilai baru untuk produksi. Jangan memakai nilai dari `.env.local` pengembangan. Simpan di pengelola kata sandi, bukan di repo.

```sh
npx web-push generate-vapid-keys   # mencetak Public Key dan Private Key (VAPID)
openssl rand -base64 32            # untuk CRON_SECRET, 44 karakter (minimal 32)
```

- [ ] `VAPID_PUBLIC_KEY` dan `VAPID_PRIVATE_KEY` dicatat. Mengganti pasangan ini kelak membuat semua langganan push yang ada tidak berlaku.
- [ ] `CRON_SECRET` dicatat. Nilai yang sama dipakai di Vercel dan di Vault Supabase ([langkah 5](#5-pengingat-pg_cron-ke-vercel)).
- [ ] `VAPID_SUBJECT` dipilih: `mailto:alamat-kamu@example.com` atau URL https yang kamu kendalikan. Pakai alamat operasional atau alamat privasi, **bukan email pribadi**: nilai ini dikirim ke layanan push (Google, Apple, Mozilla, Microsoft).

Dari dashboard Supabase kamu juga butuh (Project Settings, bagian API dan API Keys): URL proyek, **publishable key** (`sb_publishable_...`), dan **secret key** (`sb_secret_...`). Produksi memakai secret key bentuk `sb_secret_`, bukan kunci `service_role` lama (JWT). Kunci lama memberi hak yang sama dan masih bisa dipakai API, tetapi Supabase akan menghentikan kunci `anon` dan `service_role` pada awal 2027. Lihat [dokumentasi API keys](https://supabase.com/docs/guides/api/api-keys).

Daftar lengkap variabel dan mana yang rahasia ada di [`.env.example`](../.env.example).

## 2. Supabase

Di langkah ini kamu menerapkan skema database. Pengaturan login (URL, SMTP, template email) menyusul di [langkah 4](#4-supabase-login-dan-email), karena butuh alamat produksi.

### 2.1 Tautkan CLI ke proyek yang benar

```sh
supabase login
supabase link --project-ref <project-ref>
```

`<project-ref>` adalah bagian depan URL proyek (`https://<project-ref>.supabase.co`). `supabase link` meminta password database proyek.

- [ ] Kamu menautkan ke proyek **produksi**, dan bukan ke proyek lain yang kamu punya. Periksa lagi `<project-ref>`.

### 2.2 Terapkan migrasi

Migrasi ada di `supabase/migrations/` dan dijalankan berurutan menurut nama berkas: `20261203000100` sampai `20261203000700`.

| Berkas | Isi |
|---|---|
| `0100_schema` | Ekstensi `pg_net`, `pg_cron`, `supabase_vault`. Tabel `entries`, `user_settings`, `consents`, `push_subscriptions`, `reminder_log` |
| `0200_rls` | Row level security dan hak akses per kolom |
| `0300_functions` | Fungsi awal (consent, hapus akun, pengingat, retensi) |
| `0400_cron` | Dua job cron dan fungsi `private.invoke_reminders()` |
| `0500` sampai `0502` | Tulis atomik lewat `sync_entries`, consent satu sumber, klaim pengingat, retensi, hook token yang menolak login password |
| `0503` | Kuota byte per akun dan penjaga `purge_old(p_now)` |
| `0504` | Batas global (tripwire) 300 MiB |
| `0505` | Mengembalikan batas global ke bawaan selalu diizinkan |
| `0506` | `account_footprint` menghitung baris log audit lewat email juga (alat bukti hapus akun) |
| `0600` | Pengingat tanpa akun (D26): tabel `push_devices` dan `device_reminder_log`, fungsi `register_push_device`, `claim_push_device_test`, `claim_due_device_reminders`, job `rasa-purge-devices` |
| `0700` | Masuk dengan email dan kata sandi (D29): tabel `private.password_accounts` (hash scrypt) dan `private.login_throttle` (hitungan gagal per hash alamat), fungsi `password_account_*` dan `login_attempt_*` (hanya `service_role`), job `rasa-purge-throttle`, `account_footprint` ikut menghitung akun kata sandi |

```sh
supabase migration list     # kolom Local dan Remote
supabase db push --dry-run  # mencetak migrasi yang akan diterapkan, tanpa menerapkan
supabase db push
```

- [ ] `supabase db push --dry-run` kamu baca dan daftarnya sesuai harapan.
- [ ] `supabase db push` selesai tanpa galat. Pesan `does not exist, skipping` untuk `drop ... if exists` normal (migrasinya idempoten).
- [ ] `supabase migration list` menunjukkan setiap versi `20261203000100` sampai `20261203000700` ada di **Local dan Remote**.

Bila `db push` gagal pada ekstensi, aktifkan `pg_cron`, `pg_net`, dan `supabase_vault` di dashboard (Database, Extensions) lalu ulangi. Periksa di dashboard: lokasi menu bisa berubah.

**Waktu menerapkan.** Kalau proyekmu sudah punya pengguna sungguhan dan kamu menerapkan migrasi baru, lakukan saat sepi. `0503` menghitung ulang `private.entry_quota` dan mengunci tabel itu, sehingga panggilan `sync_entries` menunggu sampai migrasi selesai. Tidak ada data hilang, hanya tertunda. `0504` hanya menambah objek baru dan cepat. Jangan sunting migrasi yang sudah diterapkan. Perubahan baru selalu lewat berkas migrasi baru.

### 2.3 Kunci tanda tangan JWT harus asimetris

API Rasa memverifikasi token pengguna secara lokal terhadap `JWKS` proyek dan **hanya menerima `ES256` dan `RS256`**. Token `HS256` (rahasia bersama, sistem JWT lama) sengaja ditolak (`api/index.ts`, `JWT_ALGS`). Bila proyekmu masih memakai sistem lama, semua rute `/api/push/*` dan `/api/account/delete` menjawab 401 atau 503.

- [ ] Periksa di dashboard: Authentication, **JWT Signing Keys**. Proyek harus memakai kunci tanda tangan asimetris yang aktif. Dokumentasi: [JWT Signing Keys](https://supabase.com/docs/guides/auth/signing-keys).
- [ ] Alamat publik berikut harus memuat minimal satu kunci dengan `"alg":"ES256"` (alamat ini hanya-baca dan publik; edge Supabase menyimpannya sampai 10 menit):

  ```sh
  curl https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json
  ```

  Pada pengembangan, tes integrasi dengan token sungguhan lolos dengan kunci `ES256`. Pembuat dokumen ini tidak menjalankan perintah `curl` ini ke proyekmu, jadi hasilnya perlu kamu lihat sendiri.

## 3. Vercel

### 3.1 Impor proyek

- [ ] Di dashboard Vercel: Add New, Project, impor repo ini. `vercel.json` sudah menetapkan `framework: vite`, `buildCommand: npm run build`, `outputDirectory: dist`, region `sin1` (Singapura), batas fungsi `maxDuration: 60`, dan rewrite `/api/:path*` ke fungsi `api/index.ts`. Tidak perlu mengubah apa pun di pengaturan build.
- [ ] Jangan deploy dulu sebelum variabel lingkungan di bawah terisi: variabel `VITE_*` ditanam ke bundel saat **build**.

### 3.2 Variabel lingkungan

Project Settings, Environment Variables ([dokumentasi](https://vercel.com/docs/environment-variables)). **Pilih lingkungan Production saja** untuk semua variabel di tabel ini. Build Preview dari cabang lain tidak boleh memegang kunci produksi.

| Nama | Nilai | Rahasia? | Dibaca oleh |
|---|---|---|---|
| `VITE_SUPABASE_URL` | `https://<project-ref>.supabase.co` | Tidak (ikut bundel) | `src/lib/supabase.ts`, saat build |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_...` | Tidak (ikut bundel) | `src/lib/supabase.ts`, saat build |
| `SUPABASE_URL` | URL yang sama | Tidak | `api/index.ts` (klien Supabase dan pengambilan JWKS) |
| `SUPABASE_SECRET_KEY` | `sb_secret_...` | **Ya**, melewati RLS | `api/index.ts` |
| `VAPID_PUBLIC_KEY` | dari langkah 1 | Tidak | `api/index.ts`, `GET /api/push/key` |
| `VAPID_PRIVATE_KEY` | dari langkah 1 | **Ya** | `api/index.ts` |
| `VAPID_SUBJECT` | `mailto:...` atau URL https | Tidak | `api/index.ts` |
| `CRON_SECRET` | dari langkah 1, minimal 32 karakter | **Ya** | `api/index.ts`, `POST /api/cron/reminders` |

- [ ] Delapan variabel terisi, scope **Production** saja.
- [ ] Tidak ada variabel rahasia yang berawalan `VITE_`.

Akibat dari memasang hanya di Production: Preview deployment tidak punya `VITE_*`, jadi berjalan dalam mode tanpa akun (tanpa login dan tanpa sinkron). Ini disengaja. Bila kamu butuh Preview dengan login, buat proyek Supabase terpisah untuk Preview dan beri variabelnya scope Preview. **Jangan** memberi Preview kunci produksi, dan jangan menambah pola wildcard (`*.vercel.app`) ke daftar redirect proyek produksi (lihat [langkah 4.3](#43-url-situs-dan-redirect)).

### 3.3 CSP menyebut host Supabase secara tetap

`vercel.json` menulis `connect-src 'self' https://ahwjgotjsmiiegetmpsy.supabase.co`. Kalau `<project-ref>` produksimu **bukan** `ahwjgotjsmiiegetmpsy`, ubah host itu di `vercel.json` ke `https://<project-ref>.supabase.co` sebelum deploy. Kalau tidak, browser memblokir semua permintaan ke Supabase dan login tidak jalan. `npm run check:csp` mendeteksi ketidakcocokan ini (langkah di bawah).

- [ ] `connect-src` di `vercel.json` memuat host proyek produksimu.

Header lain di `vercel.json` (HSTS, `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy`, `Permissions-Policy`) tidak perlu diubah. `script-src` hanya `'self'`, jadi skrip dari domain lain, termasuk widget CAPTCHA, diblokir (lihat [4.5](#45-captcha)).

### 3.4 Periksa build dan gerbang rilis sebelum deploy

Di komputermu, dengan nilai produksi untuk `VITE_SUPABASE_URL` (tanpa menulisnya ke berkas):

```sh
npm run typecheck && npm test
npm run build
VITE_SUPABASE_URL=https://<project-ref>.supabase.co npm run check:csp
npm run check:release
```

**`npm run check:csp` harus mencetak `check-csp: ok`.** Jika `VITE_SUPABASE_URL` tidak diisi, skrip hanya memberi peringatan `skipped the connect-src host check` dan tetap menulis `ok`, jadi isi variabelnya. Pesan seperti `connect-src does not contain https://...` berarti langkah 3.3 belum benar.

**`npm run check:release` wajib lulus sebelum peluncuran.** Skrip ini memindai `dist/` dan `src/views/privacy/*.md` mencari placeholder pemberitahuan privasi yang belum diisi, dan harus mencetak `check-release: ok`. Pada kode saat ini ia **gagal** dengan daftar seperti ini, karena placeholder memang hanya bisa diisi oleh kamu:

```
check-release: 18 problem(s)
- dist/assets/index-<hash>.js still contains the placeholder [CONTROLLER]; fill it in before launch
- src/views/privacy/privacy-notice.en.md still contains the placeholder [PRIVACY_EMAIL]; fill it in before launch
- ...
```

Cara mengisinya (di **kedua** berkas, `src/views/privacy/privacy-notice.en.md` dan `privacy-notice.id.md`):

| Placeholder | Isi dengan | Keputusan |
|---|---|---|
| `[CONTROLLER]` | Nama pribadi atau badan hukum pengendali data | K-01 |
| `[CONTROLLER_ADDRESS]` | Alamat atau negara pengendali | K-01 |
| `[PRIVACY_EMAIL]` | Email khusus untuk permintaan privasi | K-02 |
| `[EMAIL_PROVIDER]` | Nama penyedia SMTP dari langkah 4.1 | K-05 |
| `[EMAIL_PROVIDER_COUNTRY]` | Negara penyedia SMTP itu | K-05 |
| `[EFFECTIVE_DATE]` | Tanggal berlaku, format ISO (misalnya `2027-01-15`) | |

Tiga hal yang perlu kamu tahu saat mengisinya:

1. **`check:release` menangkap semua placeholder, bukan hanya enam yang bernama.** Selain keenamnya (termasuk `[EMAIL_PROVIDER_COUNTRY]`), di berkas pemberitahuan setiap kata huruf besar dalam kurung siku (misalnya `[NAMA_BARU]`) dianggap placeholder, jadi placeholder yang ditambahkan kelak ikut tertangkap. Di `dist/` yang dihitung hanya token huruf besar yang memakai garis bawah. Akibatnya, jangan menulis kata huruf besar dalam kurung siku di pemberitahuan kecuali memang placeholder.
2. **`npm test` akan gagal setelah kamu mengisi.** Tes `keeps the placeholders only a person can fill in` di `tests/unit/ui/privacyNotice.test.ts` justru mewajibkan placeholder itu ada. Ubah tes itu bersamaan dengan pengisian (hapus placeholder yang sudah terisi dari daftarnya, atau ganti dengan tes yang mewajibkan nilai barunya).
3. **Versi pemberitahuan.** Pemberitahuan yang kamu ubah sebelum ada pengguna sungguhan tidak perlu menaikkan `NOTICE_VERSION` (`src/lib/auth.ts`, sekarang `"2026-12-05"`). Setelah ada pengguna, perubahan isi (apa yang dikumpulkan, tujuannya, penerimanya) harus menaikkan `NOTICE_VERSION` dan, bila yang berubah adalah dasar persetujuan, `CONSENT_VERSION` di kode dan di SQL (`private.min_consent_version()`) bersamaan, supaya pengguna diminta setuju lagi. Perubahan yang hanya mengisi placeholder tidak mengubah isi pemrosesan.

Commit pemberitahuan yang sudah terisi **sebelum** deploy. Vercel membangun dari git, jadi yang tampil ke pengguna adalah apa yang ter-commit.

- [ ] `npm run check:csp` mencetak `check-csp: ok` tanpa peringatan `skipped`.
- [ ] `npm run check:release` mencetak `check-release: ok`.
- [ ] `npm test` lulus setelah tes placeholder diperbarui.

**Angka retensi log terikat ke paket.** Baris "Hosting logs" di pemberitahuan menulis Supabase paling lama 1 hari dan Vercel paling lama 1 jam. Itu nilai Supabase **Free** dan Vercel **Hobby** ([Supabase logs](https://supabase.com/docs/guides/telemetry/logs), [Vercel runtime logs](https://vercel.com/docs/logs/runtime)). Kalau kamu naik ke Pro (Vercel Pro: 1 hari; Supabase Pro: 7 hari; Supabase Team: 28 hari; periksa angka terbaru di dokumentasi itu), ubah teks di **kedua** berkas pemberitahuan **dan** tes `tests/unit/ui/privacyNotice.test.ts` (tes `states the values that are known`, yang mengunci teks "Supabase up to 1 day, Vercel up to 1 hour" dan padanannya dalam bahasa Indonesia) dalam satu perubahan. Kalau hanya teks yang diubah, tes gagal. Kalau hanya tes yang diubah, pemberitahuan menyebut angka yang salah.

### 3.5 Deploy dan domain

- [ ] Deploy Production. Tunggu sampai berhasil.
- [ ] Tambahkan domainmu (Project Settings, Domains) dan tunggu sertifikatnya aktif.
- [ ] Catat **alamat produksi persis** yang dipakai pengguna, misalnya `https://rasa.example.com` (tanpa garis miring di akhir untuk Vault, dengan garis miring di akhir untuk daftar redirect, lihat langkah 4 dan 5).
- [ ] Periksa di dashboard: **Deployment Protection**. Permintaan cron dari Supabase tidak membawa kredensial Vercel. Kalau domain produksi diproteksi (login Vercel atau kata sandi), permintaannya ditolak sebelum sampai ke fungsi dan pengingat tidak pernah terkirim. Dokumentasi Vercel: [Deployment Protection](https://vercel.com/docs/deployment-protection).

### 3.6 Paket Vercel

Pemberitahuan privasi menyebut perjanjian pemrosesan data (DPA) dengan Vercel. DPA Vercel berlaku untuk paket Pro dan Enterprise ([vercel.com/legal/dpa](https://vercel.com/legal/dpa)), dan syarat layanan Vercel membatasi paket Hobby untuk pemakaian pribadi atau non-komersial ([Terms of Service](https://vercel.com/legal/terms)). Untuk rilis publik, putuskan paket dengan memperhatikan itu. Rinciannya di [PRIVACY.md](PRIVACY.md#bagian-operator).

## 4. Supabase: login dan email

Semua langkah di sini memengaruhi proyek produksi, dan sebagian tidak bisa dilakukan lewat CLI.

### 4.1 SMTP kustom

> **Sejak D29 langkah ini opsional.** Layar masuk memakai Google dan email dengan kata sandi (4.7), dan tidak mengirim email. SMTP hanya diperlukan bila kelak masuk dengan kode atau reset kata sandi lewat email dihidupkan.

Template email Rasa (kode 8 digit dan tautan dalam satu email) **ditolak** oleh proyek tier Free yang memakai email bawaan: API menjawab `400 entitlement_required` untuk `auth.email_templates`, dan seluruh patch Auth ikut ditolak (pengalaman pembuat backend saat `supabase config push`). Tanpa template Rasa, email masuk memakai template bawaan Supabase yang hanya berisi tautan dan **tanpa kode**, sehingga pengguna iOS dengan aplikasi terpasang tidak bisa masuk.

**Bila kamu memilih tanpa SMTP kustom** (seperti deploy pertama proyek ini, 2026-12-03): email masuk memakai template bawaan Supabase, yang hanya berisi tautan, tanpa kode. Aplikasi menerima tautan itu (sesi di `#access_token=…`, `completeLinkSignIn` di `src/lib/auth.ts`), jadi masuk lewat tautan berhasil di browser yang membuka tautan. Konsekuensinya:
- aplikasi terpasang di iOS tidak bisa masuk, karena tidak ada kode untuk diketik;
- email hanya terkirim ke alamat anggota tim organisasi Supabase;
- batasnya 2 email per jam.

`supabase config push` dari repo akan ditolak (`entitlement_required`) karena blok template. Push dari salinan `config.toml` tanpa ketiga blok `[auth.email.template.*]`:

```sh
mkdir -p /tmp/sbpush/supabase && cp supabase/config.toml /tmp/sbpush/supabase/   # lalu hapus tiga blok [auth.email.template.*] di salinan itu
supabase config push --project-ref <project-ref> --workdir /tmp/sbpush
```

- [ ] Atur SMTP kustom di dashboard (Authentication, Emails, SMTP Settings). Ikuti [dokumentasi](https://supabase.com/docs/guides/auth/auth-smtp). Periksa di dashboard: lokasi menu dan apakah paketmu mengizinkan template.
- [ ] Setelah SMTP aktif, kirim satu email uji ke alamatmu sendiri dari layar login Rasa (langkah 7).

**Batas kirim email.** Dokumentasi Supabase menyebut batas awal 30 pesan per jam setelah SMTP kustom aktif, dan batas itu diatur di halaman Rate Limits. `supabase/config.toml` di repo memuat `email_sent = 2` (cocok untuk email bawaan dan pengembangan, dan sengaja tidak diubah di repo). Kalau kamu menjalankan `supabase config push` dengan nilai itu, seluruh proyek hanya boleh mengirim **2 email masuk per jam**, dan hampir semua pengguna sungguhan akan gagal masuk. Setelah SMTP kustom terpasang, naikkan angkanya di langkah 4.2, sebelum `config push` ke produksi.

### 4.2 Sunting `supabase/config.toml` untuk produksi

Berkas ini dipush apa adanya ke proyek yang tertaut. Nilai bawaannya untuk pengembangan lokal. Sebelum `config push` ke produksi, ubah:

```toml
[auth]
site_url = "https://rasa.example.com"
additional_redirect_urls = ["https://rasa.example.com/"]

[auth.rate_limit]
email_sent = 30        # pilih angka sendiri; lihat catatan di 4.1 dan 4.5
```

- `site_url`: alamat produksi persis, tanpa garis miring di akhir.
- `additional_redirect_urls`: **persis** `https://<domain>/` (garis miring di akhir). Aplikasi mengirim `emailRedirectTo` sebesar `${location.origin}/` (`src/lib/auth.ts`).
- Tanpa `*` atau `**`. Tanpa `localhost`. Bila daftar mengandung wildcard seperti `https://*.vercel.app/**`, penyerang bisa meminta email masuk atas nama korban dengan `emailRedirectTo` ke deployment miliknya, lalu `token_hash` dari tautan resmi mendarat di domain penyerang dan akun korban terambil alih (temuan F10, appsec). Dokumentasi Supabase sendiri menganjurkan URL redirect persis untuk produksi ([Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)).
- Berkas ini juga membawa ke produksi: `otp_length = 8`, `otp_expiry = 600` (kode 8 digit berlaku 10 menit), hook token akses yang menolak login password, `secure_password_change = true`, `enable_confirmations = true`, `double_confirm_changes = true` (ganti email butuh konfirmasi dari alamat lama dan baru), MFA TOTP dimatikan, dan tiga template email.

- [ ] `site_url` dan `additional_redirect_urls` berisi alamat produksi persis, tanpa wildcard dan tanpa localhost.
- [ ] `email_sent` diubah dari `2` ke angka yang kamu putuskan.
- [ ] Hati-hati menyimpan perubahan ini: setelah itu `config.toml` tidak cocok lagi untuk dipush ke proyek **pengembangan** (alamat dan redirect-nya akan menimpa pengaturan dev). Pakai cabang git atau salinan berkas terpisah untuk dev, dan periksa diff sebelum setiap push.

### 4.3 URL situs dan redirect

(Dikerjakan lewat `config.toml` di 4.2.) Untuk memeriksa hasilnya setelah push: dashboard Authentication, URL Configuration. Periksa di dashboard: nama menu bisa berubah.

### 4.4 Dorong konfigurasi

```sh
supabase config push
```

CLI menampilkan perbedaan antara `config.toml` dan proyek, lalu meminta konfirmasi.

- [ ] Kamu **membaca diff** sebelum setuju. Yang boleh berubah: `site_url`, redirect URL, `otp_length`, `otp_expiry`, `email_sent`, hook, template, setelan MFA dan password seperti yang tertulis di 4.2. Kalau diff menyentuh hal lain yang tidak kamu kenali, batalkan dan periksa.
- [ ] Push selesai tanpa galat. Galat `entitlement_required` berarti SMTP kustom belum aktif atau paketmu tidak mengizinkan template (kembali ke 4.1).
- [ ] Jalankan `supabase config push` sekali lagi. Harus melaporkan bagian Auth sudah sama.

Catatan hook: login password dimatikan oleh fungsi `private.custom_access_token_hook`. Kalau fungsi itu pernah dihapus atau diganti nama, nonaktifkan dulu `[auth.hook.custom_access_token]` di `config.toml` dan push, kalau tidak **tidak ada yang bisa masuk**. Sesi password yang dibuat sebelum hook aktif masih bisa di-refresh. Seharusnya tidak ada sesi semacam itu; periksa daftar pengguna di dashboard saat peluncuran.

### 4.5 CAPTCHA

> **Jangan aktifkan CAPTCHA Auth sekarang.** Temuan appsec menganjurkannya sebagai lapis kedua melawan permintaan kode massal, tetapi kode belum mendukungnya. Dokumentasi Supabase menyatakan frontend harus menampilkan widget CAPTCHA dan mengirim `captchaToken` ([Bot Detection (CAPTCHA)](https://supabase.com/docs/guides/auth/auth-captcha)). `src/lib/auth.ts` memanggil `signInWithOtp` tanpa `captchaToken`, dan CSP `script-src 'self'` memblokir skrip widget. Mengaktifkan toggle sekarang membuat **semua** permintaan kode masuk ditolak. Keputusan proyek (D28): **CAPTCHA tidak diaktifkan saat peluncuran.** Mengaktifkannya kelak butuh keputusan darimu dan pekerjaan terpisah: (1) memilih penyedia (Cloudflare Turnstile atau hCaptcha). Penyedia CAPTCHA menjadi prosesor baru, jadi harus masuk ke tabel penyedia di pemberitahuan privasi (EN dan ID), dan `NOTICE_VERSION` mengikuti aturan di 3.4; (2) widget di layar masuk dan `captchaToken` di `signInWithOtp`; (3) pelonggaran CSP dan pembaruan `scripts/check-csp.mjs` (dan tesnya). Sampai itu selesai, andalkan lapisan lain: kode 8 digit, `email_sent` rendah, spend cap, batas kuota per akun dan global, dan pemantauan di bagian 8.

- [ ] CAPTCHA Auth **tetap mati** di dashboard (Authentication, bagian Bot Detection atau Bot and Abuse Protection; periksa di dashboard).

### 4.6 Matikan penulisan audit log ke database

Tidak ada kunci `config.toml` untuk ini. Janji privasi dan retensi mengandaikan log audit Auth tidak menumpuk di database (dan job `purge_old` menghapus baris yang lebih tua dari 30 hari).

- [ ] Di dashboard proyek produksi, Authentication, bagian Configuration, **Audit Logs**: matikan **Write audit logs to the database** (lokasi menurut [dokumentasi Auth audit logs](https://supabase.com/docs/guides/auth/audit-logs), 2026-12-03; periksa di dashboard). Pada proyek dev, login sungguhan menghasilkan 0 baris di `auth.audit_log_entries`, jadi mungkin sudah mati, tetapi konfirmasi di dashboard.

### 4.7 Masuk dengan Google (D29)

Rasa memakai Google lewat Supabase Auth. Email dan kata sandi dicek oleh fungsi Vercel di tabel Rasa sendiri (migrasi `0700`) dan **tidak mengirim email**, jadi tidak perlu SMTP.

1. Di [Google Cloud Console](https://console.cloud.google.com/apis/credentials), buat **OAuth client ID** jenis *Web application*.
   - Authorized JavaScript origins: alamat produksi, misalnya `https://rasa-mood-tracker.vercel.app`.
   - Authorized redirect URIs: `https://<ref-proyek>.supabase.co/auth/v1/callback`.
   - Layar persetujuan OAuth: cakupan `openid`, `email`, `profile` saja, dengan tautan ke pemberitahuan privasi.
2. Masukkan Client ID dan Client secret di dashboard Supabase (Authentication, Sign In / Providers, Google), atau lewat Management API (`external_google_enabled`, `external_google_client_id`, `external_google_secret`). Jangan tulis keduanya di repo; `config.toml` hanya merujuk `env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)` dan `env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)`.
3. Authentication, URL Configuration: Site URL sama dengan alamat produksi, dan Redirect URLs memuat persis `<alamat>/` dan `<alamat>/?auth=oauth`.

- [ ] Tombol "Masuk dengan Google" membuka halaman Google, lalu kembali ke Rasa dalam keadaan masuk.
- [ ] Selama Google belum aktif, tombol itu menampilkan "Masuk dengan Google belum tersedia" dan masuk dengan email tetap jalan.
- [ ] `CRON_SECRET` di Vercel ada dan minimal 32 karakter: rute `/api/auth/*` memakainya sebagai kunci HMAC hitungan gagal, dan menjawab 500 tanpanya.

#### Wajib masuk (D30)

Sejak D30 siapa pun yang belum masuk hanya melihat layar masuk (`src/views/SignIn.tsx`), panel "Butuh bantuan sekarang?", dan pemberitahuan privasi. Masuk bukan persetujuan sinkron: layar persetujuan tetap muncul sesudahnya, dan "Simpan di perangkat ini saja" tetap bisa dipilih. Check-in yang sudah ada di perangkat tidak disentuh; sesudah masuk orang memilih mengunggahnya atau tidak. Sesi yang tersimpan di perangkat langsung membuka aplikasi tanpa menunggu jaringan, tetapi hanya bila data dan pengaturan di perangkat sudah milik akun yang sama. Build tanpa `VITE_SUPABASE_*` (misalnya Preview, bagian 2) tidak bisa memasukkan siapa pun, jadi berjalan tanpa layar masuk seperti sebelumnya.

## 5. Pengingat: pg_cron ke Vercel

Job `rasa-reminders` (tiap menit) dan `rasa-purge` (tiap hari 03:17 UTC) sudah dibuat oleh migrasi `0400` (jadwal keduanya ada di `cron.job`). Keduanya **tidak melakukan apa-apa** sampai dua rahasia Vault ada: `rasa_app_url` dan `rasa_cron_secret`. Fungsi `private.invoke_reminders()` mengembalikan `null` bila salah satunya tidak ada. Artinya pengingat tidak terkirim, tanpa galat apa pun.

Jalankan di SQL Editor dashboard Supabase (proyek produksi). Nilai pertama adalah alamat produksi **tanpa garis miring di akhir** (kode menambahkan `/api/cron/reminders`). Nilai kedua **sama persis** dengan `CRON_SECRET` di Vercel.

```sql
select vault.create_secret('https://rasa.example.com', 'rasa_app_url');
select vault.create_secret('<nilai CRON_SECRET>', 'rasa_cron_secret');
```

Editor SQL bisa menyimpan kueri sebagai snippet. Hapus snippet yang berisi rahasia setelah selesai (periksa di dashboard). Untuk mengganti nilai kelak, gunakan `vault.update_secret(<uuid>, <nilai baru>)` ([dokumentasi Vault](https://supabase.com/docs/guides/database/vault)).

Periksa bahwa keduanya ada, tanpa menampilkan isinya:

```sql
select name from vault.decrypted_secrets where name in ('rasa_app_url', 'rasa_cron_secret');
select jobname, schedule, active from cron.job where jobname like 'rasa-%';
```

**Harus tampak:** dua baris nama, dan empat job (`rasa-reminders` dengan `* * * * *`, `rasa-purge` dengan `17 3 * * *`, `rasa-purge-devices` dengan `29 3 * * *` dari migrasi `0600`, `rasa-purge-throttle` dengan `41 3 * * *` dari migrasi `0700`), semuanya `active`.

- [ ] Dua rahasia Vault ada.
- [ ] Empat job cron aktif.
- [ ] Setelah satu atau dua menit, `select * from net._http_response order by created desc limit 5;` menunjukkan permintaan dengan `status_code` 200, dan `select * from cron.job_run_details order by start_time desc limit 5;` menunjukkan eksekusi `succeeded`. Nama dan kolom tabel respons bergantung pada versi `pg_net`; lihat [dokumentasi pg_net](https://supabase.com/docs/guides/database/extensions/pg_net). Status 401 berarti rahasia di Vault tidak sama dengan `CRON_SECRET` di Vercel. Status 500 berarti `CRON_SECRET` di Vercel kurang dari 32 karakter atau variabel Supabase belum terisi. Status 401 atau 403 dengan halaman HTML berarti Deployment Protection aktif (langkah 3.5).

**Ganti domain = ganti `rasa_app_url`.** Rahasia ini menyimpan alamat produksi apa adanya. Kalau domain Vercel berubah (misalnya alias baru), alamat lama menjawab 404, `net._http_response` penuh status 404, dan **tidak ada pengingat yang terkirim** tanpa galat apa pun. Perbarui dengan `vault.update_secret` ke domain baru, lalu periksa lagi status 200 di atas. Ini terjadi sekali pada 2026-12-03.

Pengingat tidak butuh akun (D26). Perangkat yang menyalakan pengingat tersimpan di `push_devices` dengan jam, zona waktu, dan opsi lewatinya sendiri, dan cron mengklaimnya lewat `claim_due_device_reminders`. Tabel `push_subscriptions` dan fungsi `claim_due_reminders` dari model lama tidak dipakai lagi.

Pengingat dikirim untuk jam yang jatuh dalam 10 menit terakhir, sekali per slot. Satu putaran mengklaim maksimal 200 pengingat dan sisanya diambil putaran berikutnya. Kalau layanan push lambat, sisa pengiriman dalam putaran itu dibuang, bukan dikirim dobel (paling banyak sekali).

## 6. Pembersihan dan pemeriksaan sebelum peluncuran

Lakukan ini setelah semua tes dan uji coba selesai dan sebelum pengguna pertama masuk.

### 6.1 Tidak ada akun uji di proyek produksi

Tes integrasi membuat user `*@rasa.test`. Mereka harus nol sebelum peluncuran.

- [ ] Jalankan pembersihan dengan variabel sebaris, bukan dengan mengubah `.env.local` (butuh `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `VITE_SUPABASE_PUBLISHABLE_KEY`; variabel yang sudah ada di shell menang atas isi `.env.local`):

  ```sh
  SUPABASE_URL=https://<ref-produksi>.supabase.co SUPABASE_SECRET_KEY=<secret key produksi> VITE_SUPABASE_PUBLISHABLE_KEY=<publishable key produksi> node tests/integration/cleanup.ts
  ```

  Nilai rahasia ini masuk ke riwayat shell. Beri spasi di depan perintah (bila shell-mu memakai `HISTCONTROL=ignorespace`) atau hapus barisnya dari riwayat sesudahnya. Cara ini mencegah `.env.local` tertinggal menunjuk ke produksi, yang membuat `RASA_IT_TARGET=dev npm run test:it` berikutnya menulis ke produksi (penjaga `test:it` hanya memeriksa `RASA_IT_TARGET`, bukan alamat proyeknya).

  Skrip menghapus **hanya** user yang alamatnya berakhiran `@rasa.test`, lalu mencetak jumlah. **Harus tampak:** `"auth.users (*@rasa.test)": 0` dan `"users that failed to delete": 0`. Sebelum peluncuran, semua jumlah tabel (`public.entries`, dan seterusnya) juga 0. Setelah ada pengguna sungguhan, jumlah tabel itu tentu bukan nol.
- [ ] Konfirmasi lewat SQL Editor: `select count(*) from auth.users where email like '%@rasa.test';` memberi 0.
- [ ] Jangan pernah membuat akun asli dengan alamat berakhiran `@rasa.test`.

### 6.2 Jangan menjalankan `test:it` lagi ke proyek ini

Setelah peluncuran, `RASA_IT_TARGET=dev npm run test:it` dan `node tests/e2e/run.mjs` **tidak boleh** dijalankan ke proyek produksi. (Tes e2e ikut membuat user `@rasa.test`, jadi 6.1 membersihkannya juga.) Tes itu membuat dan menghapus akun, dan memanggil `purge_old` dengan jam di masa depan. Gunakan proyek Supabase kedua untuk pengembangan dan tes, dengan `.env.local` yang menunjuk ke sana. `node tests/integration/cleanup.ts` adalah satu-satunya skrip tes yang aman dijalankan di produksi.

Mengenai `public.purge_old(p_now)` (varian dengan jam): sejak `0503`, bila `p_now` lebih dari satu menit di depan jam server dan ada akun yang bukan `@rasa.test`, fungsi menolak dengan `purge_future_refused` dan tidak menghapus apa pun. Hanya pemegang secret key yang bisa memanggilnya. Tidak ada tindakan yang perlu kamu lakukan, tetapi jangan membagikan secret key.

- [ ] `.env.local` di komputermu tidak menunjuk ke proyek produksi lagi, atau kamu tahu persis kapan ia menunjuk ke sana.

### 6.3 Batas global (tripwire) tidak dalam keadaan tes

Tes menurunkan batas global sementara. Sebelum peluncuran, pastikan batasnya bawaan. Di SQL Editor:

```sql
select public.global_quota_usage();
```

**Harus tampak** (JSON): `"limit": 314572800` dan `"override": null`. Angka lain (`used`, `live_rows`, `live_bytes`, `tombstones`) 0 pada proyek yang bersih.

Kalau `override` bukan `null`, kembalikan ke bawaan. Operasi ini selalu diizinkan sejak `0505`:

```sql
select public.set_global_quota_limit(null);
-- cadangan manual bila fungsi itu bermasalah:
delete from private.settings where key = 'global_quota_bytes';
```

- [ ] `limit = 314572800` dan `override = null`.

Kalau migrasi `0505` belum diterapkan, kolom `override` belum ada. Terapkan dulu (langkah 2.2).

### 6.4 Batas biaya dan penggunaan

- [ ] **Spend cap** Supabase aktif bila organisasimu di paket berbayar. Spend cap menentukan apakah organisasi boleh melewati kuota paketnya ([Control your costs](https://supabase.com/docs/guides/platform/cost-control)). Periksa di dashboard: tempat pengaturannya dan apakah paketmu punya.
- [ ] Rencana pemantauan ukuran database ada (lihat 8.2). Pada tier Free, kuota ukuran database 500 MB (kuota penagihan). Mode read-only dipicu oleh disk, bukan kuota itu: disk proyek Free tetap 2 GB, dan saat terpakai 95%, Supabase menjadikan database read-only untuk **semua** pengguna ([Database size](https://supabase.com/docs/guides/platform/database-size)).
- [ ] Batas kirim email (`email_sent`) sudah kamu tetapkan dengan sadar (langkah 4.2).

### 6.5 Gerbang rilis: `check:release`

- [ ] Jalankan ulang pada commit yang sama dengan yang dideploy: `npm run build && npm run check:release` mencetak `check-release: ok` (langkah 3.4 menjelaskan cara mengisi placeholder).

### 6.6 Tanggung jawab yang bukan kode

Sebagian kewajiban privasi hanya bisa dipenuhi oleh orang, bukan oleh kode: identitas pengendali, DPA dengan penyedia, DPIA, runbook insiden, dan keputusan hukum. Daftar lengkapnya ada di [PRIVACY.md, bagian operator](PRIVACY.md#bagian-operator). Yang menyangkut deploy:

- [ ] Kamu mengunduh dan menyimpan salinan DPA Supabase versi berlaku, dan berlangganan pemberitahuan perubahan sub-prosesornya ([supabase.com/legal/subprocessors](https://supabase.com/legal/subprocessors)).
- [ ] Kamu memutuskan paket Vercel dengan memperhatikan DPA-nya (3.6). Web Analytics, Speed Insights, Log Drains, dan Observability Plus **tetap mati**; mengaktifkannya mengubah isi pemberitahuan.
- [ ] Nomor bantuan krisis di layar "Butuh bantuan sekarang?" (Healing119, telepon 119 ext. 8; healing119.id; 112) kamu periksa ulang masih berlaku sebelum rilis, dan berkala sesudahnya.
- [ ] Asisten AI di dashboard Supabase tidak dipakai untuk kueri yang menampilkan isi tabel `entries`.

## 7. Verifikasi setelah deploy

Checklist ini sengaja memisahkan apa yang bisa dicek sendiri dan apa yang butuh perangkat. Pembuat dokumen ini tidak punya iPhone atau Android fisik, dan tidak menjalankan deploy sungguhan. Semua uji perangkat di bawah belum pernah dijalankan oleh pembuatnya.

Sebagian besar alurnya sudah dijalankan otomatis di Chrome desktop 158 terhadap build lokal dan proyek Supabase dev (tes e2e, 9 skenario lulus, 2026-12-03; cara menjalankannya di [README](../README.md#tes-e2e-testse2e-hanya-ke-proyek-dev)). Itu membuktikan kodenya, bukan deploy-mu dan bukan ponselmu. Karena itu 7.1 sampai 7.3 tetap kamu jalankan di produksi, dan 7.4 sampai 7.5 butuh perangkat fisik. Pembagiannya:

| Butir | Sudah dibuktikan di Chrome desktop | Tetap perlu kamu cek |
|---|---|---|
| Manifest dan installability | Nol galat manifest dan installability (CDP), ikon 192/512/maskable, apple-touch-icon 180 dengan ukuran tepat | Prompt pasang sungguhan di Chrome Android; tampilan ikon di layar utama iOS dan Android |
| Offline | Shell dari precache terbuka tanpa server, check-in offline tersinkron saat online | Mode pesawat di ponsel, termasuk aplikasi terpasang di iOS |
| Web Push | Langganan FCM nyata, notifikasi uji dan dari cron tiba dan tampil | Penerimaan saat aplikasi tertutup dan layar mati (hemat daya, Doze); klik notifikasi membuka aplikasi yang tertutup |
| Layar penuh dan iOS | Tampilan "terpasang" dan aturan iOS **disimulasikan** (pesan "tambahkan ke Layar Utama", tanpa tombol pengingat di tab Safari) | Mode layar penuh, notch, warna bilah status; Add to Home Screen sungguhan |
| Tata letak | Tanpa geser horizontal pada lebar 360 dan 390 px | Papan ketik layar, zoom teks sistem, orientasi |
| Zona waktu pengingat | Zona waktu mesin penguji | Zona waktu lain (mis. Asia/Jakarta) dan lintas tengah malam |

### 7.1 Endpoint (tanpa login)

```sh
curl https://rasa.example.com/api/health
curl https://rasa.example.com/api/push/key
curl -i -X POST https://rasa.example.com/api/cron/reminders
```

**Harus tampak:**

| Permintaan | Jawaban |
|---|---|
| `GET /api/health` | `{"ok":true}` |
| `GET /api/push/key` | `{"publicKey":"<VAPID_PUBLIC_KEY>"}` dengan `cache-control: public, max-age=3600` |
| `POST /api/cron/reminders` tanpa header | 401 `{"error":{"code":"unauthorized"}}` |

Jawaban 500 `{"error":{"code":"server_misconfigured"}}` berarti variabel lingkungan belum terisi di lingkungan Production, atau `CRON_SECRET` kurang dari 32 karakter. Pola jawaban ini diperiksa lokal dengan nilai uji (`scripts/dev-api.ts` dengan variabel dummy); jawaban dari Vercel perlu kamu lihat sendiri.

- [ ] Tiga jawaban di atas cocok.
- [ ] Header respons halaman utama memuat `content-security-policy`, `strict-transport-security`, dan `x-frame-options: DENY` (`curl -I https://rasa.example.com/`).

### 7.2 Aplikasi di browser desktop

Gunakan jendela privat dan email milikmu sendiri.

- [ ] Halaman terbuka tanpa galat CSP di konsol browser.
- [ ] Layar masuk: masukkan email. Email datang dengan kode 8 digit **dan** tautan. Subjek tidak menyebut mood.
- [ ] Mengetik kode 8 digit berhasil masuk. Kode yang salah ditolak. Kode yang sudah dipakai ditolak. Kode yang salah dan kode yang kedaluwarsa memunculkan satu pesan yang sama ("Kode itu salah atau sudah kedaluwarsa. Periksa lagi, atau minta kode baru."), karena Supabase memakai `otp_expired` untuk keduanya.
- [ ] Tautan di email, dibuka di browser, juga berhasil masuk.
- [ ] Layar persetujuan muncul **sebelum** apa pun disinkron. Dua kotak harus dicentang untuk menyetujui. "Simpan di perangkat ini saja" tidak mengirim check-in ke server.
- [ ] Setelah setuju, simpan satu check-in. Buka Rasa di browser lain atau perangkat lain, masuk dengan akun yang sama: check-in muncul.
- [ ] Putuskan internet, simpan check-in, sambungkan lagi: check-in tersinkron.
- [ ] Pengaturan, Ekspor JSON dan CSV menghasilkan berkas yang memuat check-in tadi.
- [ ] Ringkasan, "Unduh PDF" (D32): berkas `rasa-laporan-{dari}_{sampai}.pdf` masuk ke Unduhan tanpa permintaan jaringan selain berkas font dari `/assets/` (tab Network). Buka di Chrome dan di Preview: halaman 1 memuat penafian, nomor halaman "Halaman i dari n" benar, dan teksnya bisa dipilih dan dicari. Matikan internet lalu buat lagi: tetap jadi.
- [ ] Tarik persetujuan ("Berhenti sinkron dan hapus data mood saya dari server"): data di server hilang, data di perangkat tetap ada.
- [ ] Hapus akun uji ini dari Pengaturan (ketik kata konfirmasi). Akun hilang dari daftar pengguna Supabase. Pastikan juga `select count(*) from public.entries;` dan tabel lain kembali ke jumlah semula.

### 7.3 Pengingat (desktop Chrome atau Edge)

- [ ] Pengaturan, aktifkan pengingat, izinkan notifikasi. **Kirim uji** menghasilkan notifikasi "Lagi merasa apa?" atau "How are you feeling?".
- [ ] Tambahkan satu jam pengingat dua sampai tiga menit dari sekarang (zona waktu perangkat). Dalam beberapa menit notifikasi datang dari job cron, dan `net._http_response` menunjukkan status 200 ([langkah 5](#5-pengingat-pg_cron-ke-vercel)).
- [ ] Isi notifikasi generik. Tidak pernah memuat mood atau catatan.
- [ ] Mengetuk notifikasi membuka Rasa pada layar check-in (`/?checkin=1`).
- [ ] Dengan Rasa terbuka dan fokus di Pengaturan, **Kirim uji**: banner muncul di kanan atas aplikasi ("Rasa · sekarang"), dan tidak ada notifikasi Rasa yang tertinggal di pusat notifikasi. Banner hilang sendiri setelah sekitar 8 detik, tetap ada selama kursor di atasnya, dan mengekliknya membuka Hari ini dengan check-in.
- [ ] Ulangi tiga kali, dengan Rasa fokus, sambil memperhatikan pojok layar: **tidak ada** banner macOS atau toast Windows yang sempat berkedip sebelum banner di dalam aplikasi. Di Chrome dan Edge worker tidak memanggil `showNotification` sama sekali di jalur ini (Chromium tidak mewajibkannya selama ada tab Rasa yang terlihat). Bila toast tetap berkedip, atau Chrome menampilkan "Situs ini telah diperbarui di latar belakang", catat versinya: deteksi Chromium di `public/sw.js` (`userAgentData`) atau pemeriksaan tab terlihat tidak berlaku di sana.
- [ ] Ulangi di Firefox atau Safari macOS bila tersedia: notifikasi senyap boleh sempat tampil sekejap (jalur WebKit dan Firefox tetap menampilkan satu notifikasi). Catat apa yang terlihat.
- [ ] Badge: biarkan satu pengingat masuk saat Rasa di latar belakang (badge muncul di ikon terpasang), lalu buka Rasa dan **Kirim uji**: pengingat lama di pusat notifikasi tertutup dan badge hilang.
- [ ] Dengan aplikasi lain yang fokus, **Kirim uji**: notifikasi sistem muncul dengan dua tombol, "Check-in sekarang" dan "Nanti saja" (di macOS ada di menu "Options"). "Nanti saja" menutupnya tanpa membuka Rasa; "Check-in sekarang" membuka check-in.
- [ ] Simpan check-in saat masih ada pengingat di pusat notifikasi: pengingat itu tertutup, dan badge di ikon aplikasi terpasang hilang.

### 7.4 iPhone dan iPad (perlu perangkat fisik, belum diuji)

Syarat: iOS atau iPadOS **16.4 atau lebih baru**, dan Rasa dipasang ke Home Screen. Push di tab Safari biasa tidak tersedia ([dokumentasi Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)).

- [ ] Di Safari buka alamat produksi, Share, **Add to Home Screen**, lalu buka Rasa **dari ikon Home Screen**. Ikon dan nama "Rasa" tampil benar, aplikasi terbuka layar penuh tanpa bilah Safari, dan isinya tidak tertutup notch atau indikator home.
- [ ] Di tab Safari biasa (belum dipasang), Pengaturan menampilkan petunjuk "tambahkan ke Layar Utama dulu" dan tidak menampilkan tombol pengingat. (Sudah disimulasikan di desktop. Cek di iPhone sungguhan.)
- [ ] Masuk di dalam aplikasi terpasang dengan **mengetik kode** dari email. Safari dan aplikasi terpasang tidak berbagi penyimpanan, jadi tautan dari aplikasi Mail akan membuka Safari dan tidak masuk ke aplikasi terpasang.
- [ ] Pengaturan, aktifkan pengingat dengan mengetuk tombolnya (izin hanya bisa diminta lewat ketukan). Kirim uji: notifikasi muncul.
- [ ] Kunci layar: notifikasi tampil dengan teks umum. Kirim uji kedua kali dalam satu menit ditolak ("Terlalu sering mencoba…" / "Too many tests…").
- [ ] Dengan aplikasi terpasang terbuka di depan, Kirim uji: banner muncul di bawah notch. **Catat** apakah iOS juga sempat menampilkan banner sistem atau berbunyi: iOS tidak mendokumentasikan `silent` untuk web app. Bila ya, jalan keluarnya di `public/sw.js`: di iOS lewati `silent` dan tetap tutup notifikasinya segera (tetap satu panggilan `showNotification`). Lakukan tiga kali berturut-turut lalu cek bahwa langganan masih aktif (Kirim uji keempat masih sampai), karena Safari mencabut langganan push yang tidak menampilkan apa pun.
- [ ] Banner bisa diusap ke atas, dan ketukan membuka check-in.
- [ ] Pilih mood di banner, lanjutkan sampai Catatan, ketik dengan papan ketik iPhone: banner tetap terbaca di atas papan ketik dan bisa digulir. Simpan: "Tersimpan" muncul, dan check-in ada di Hari ini.
- [ ] Hapus aplikasi dari Home Screen dan pasang lagi: periksa bahwa kamu bisa masuk dan data tersinkron kembali.
- [ ] Penyimpanan Safari dan aplikasi terpasang terpisah: check-in yang kamu simpan di tab Safari tidak muncul di aplikasi terpasang. Pastikan tidak ada teks di aplikasi yang menjanjikan sebaliknya, dan data baru bisa datang lewat masuk atau impor.
- [ ] Airplane mode: buka aplikasi terpasang tanpa jaringan, simpan check-in, sambungkan lagi, dan check-in tersinkron.
- [ ] Ringkasan, "Simpan atau bagikan PDF" (D32): lembar Bagikan iOS terbuka dengan berkas PDF, dan "Simpan ke File" menghasilkan PDF yang terbuka di Quick Look. Bila iOS menolak karena ketukannya sudah terlalu lama (laporan panjang), tombol berubah menjadi "Bagikan PDF" dan satu ketukan lagi membuka lembar Bagikan. Menutup lembar Bagikan tidak memunculkan pesan galat.
- [ ] Safari bisa membersihkan penyimpanan situs yang jarang dipakai. Aplikasi meminta penyimpanan permanen (`navigator.storage.persist()`) setelah check-in pertama, tetapi hasilnya hanya terlihat setelah beberapa minggu. Catat dan pantau di pemakai awal.

### 7.5 Android (perlu perangkat fisik, belum diuji)

- [ ] Chrome Android: buka alamat produksi, masuk, aktifkan pengingat, kirim uji. Apakah push di Chrome Android memerlukan aplikasi terpasang tidak terverifikasi dari dokumentasi resmi dalam riset proyek ini. Uji dua keadaan (di tab biasa dan setelah "Install app").
- [ ] Notifikasi datang dari cron pada jam yang diatur, juga saat aplikasi tertutup dan layar mati. Catat bila hemat daya (Doze) menundanya.
- [ ] Mengetuk notifikasi saat aplikasi tertutup membuka Rasa pada layar check-in (`/?checkin=1`).
- [ ] Notifikasi heads-up menampilkan dua tombol ("Check-in sekarang", "Nanti saja") dan waktu relatif ("5 mnt"). "Nanti saja" menutupnya; mengusapnya pergi menghapus titik badge.
- [ ] Tutup Rasa, Kirim uji, lalu tekan notifikasinya (atau tombol "Check-in sekarang"): Rasa terbuka dengan banner lima mood di atas, dan banner tidak hilang sendiri. Pilih mood, Simpan, dan check-in ada di Hari ini. Lakukan juga di iPhone (di sana notifikasinya memang tanpa tombol).
- [ ] Tutup Rasa, Kirim uji: notifikasi muncul di atas layar (heads-up). Kalau hanya masuk baki, nyalakan "Muncul di layar" atau "Pop-up" di Setelan, Aplikasi, Rasa (atau Chrome), Notifikasi. Web app tidak bisa menyalakannya sendiri; Pengaturan Rasa menjelaskan ini di Android.
- [ ] Dengan Rasa di latar belakang, ketuk "Check-in sekarang": Rasa maju ke depan dengan banner lima mood. Bila jendela lama tidak bisa difokuskan, worker membuka jendela baru.
- [ ] Dengan Rasa terbuka di depan, Kirim uji: hanya banner di dalam aplikasi, tanpa heads-up atau bunyi. Di Chrome Android worker tidak menampilkan notifikasi sistem di jalur ini; catat bila heads-up atau "Situs ini telah diperbarui di latar belakang" tetap muncul.
- [ ] Ikon badge di bilah status tampil sebagai smiley putih, bukan kotak polos. Tes e2e menemukan `public/icons/badge-96.png` dulu tanpa piksel transparan; sekarang berkas itu smiley putih di latar transparan dan ada tes unitnya (`tests/unit/lib/badge-icon.test.ts`). Bentuk di bilah status hanya terlihat di ponsel, jadi tetap lihat sendiri.
- [ ] Tekan lama ikon aplikasi: dua pintasan ("Check in now", "Insights") muncul dan membuka layar yang benar. iOS tidak mendukung pintasan manifest.
- [ ] Ringkasan, "Simpan atau bagikan PDF" (D32): lembar Bagikan Android terbuka dengan berkas PDF, dan berkas yang disimpan terbuka di penampil PDF bawaan.
- [ ] Ganti zona waktu perangkat (mis. ke Asia/Jakarta) dan periksa pengingat tetap datang pada jam setempat yang diatur.

### 7.6 Setelah selesai

- [ ] Hapus semua akun uji yang kamu buat sendiri (Pengaturan, Hapus akun) kecuali yang memang kamu pakai sendiri.
- [ ] Ulangi [6.1](#61-tidak-ada-akun-uji-di-proyek-produksi) bila ada tes otomatis yang menyentuh proyek ini.
- [ ] Isi placeholder privasi ([PRIVACY.md](PRIVACY.md#bagian-operator)) sebelum membuka untuk umum.

## 8. Operasi rutin

### 8.1 Rotasi kunci tanda tangan JWT

Fungsi menyimpan JWKS di memori tiap instance: diambil sekali, diperbarui paling cepat sekali semenit dan hanya bila ada token dengan `kid` yang belum dikenal, plus setelah 10 menit supaya kunci yang dicabut tidak dipercaya terus. Bila Auth tidak terjangkau selama 20 menit, kunci dibuang dan API menjawab 503 sampai JWKS terjangkau lagi.

- **Rotasi lewat kunci standby.** Bila kunci baru sudah terdaftar di JWKS sebagai standby sebelum dipakai, token dengan `kid` baru diterima segera. Kalau tidak, token dengan `kid` baru yang datang kurang dari 60 detik setelah pembaruan terakhir mendapat 401 sampai pembaruan berikutnya. Prosedur rotasi di sisi Supabase: [JWT Signing Keys](https://supabase.com/docs/guides/auth/signing-keys).
- [ ] **Redeploy Vercel setelah mencabut kunci tanda tangan**, supaya setiap instance mulai dengan cache kosong dan berhenti memercayai kunci yang dicabut. Tanpa itu, instance yang hangat masih menerima kunci yang dicabut sampai 10 menit (20 menit bila Auth tak terjangkau).
- Aplikasi klien menganggap 503 dari `/api/*` sebagai "coba lagi nanti", bukan "keluar".

### 8.2 Pemantauan ukuran dan penggunaan

Batas per akun: 20.000 check-in hidup, 20 MiB isi, dan 40.000 penanda penghapusan. Batas global: bila total isi (ditambah 200 byte per penanda) semua akun melewati 300 MiB, **check-in baru** ditolak untuk semua orang (kode 54000, petunjuk `global`), sedangkan mengedit dan menghapus tetap lolos. Angka 300 MiB menyisakan ruang untuk indeks, heap, dan bloat di 500 MB tier Free. Ukuran di disk lebih besar daripada angka tripwire.

Periksa berkala (mingguan di awal), di SQL Editor:

```sql
select public.global_quota_usage();
-- 10 akun terbesar (hanya id dan angka, tanpa isi):
select user_id, n, bytes, d from private.entry_quota order by bytes desc limit 10;
```

- [ ] Beri dirimu peringatan di **70%**: bila `used` ÷ `limit` mencapai 0,7, selidiki. Satu orang dengan catatan panjang bisa mengisi sendiri sampai 20 MiB, jadi sekitar 15 akun penuh sudah mencapai batas global 300 MiB.
- [ ] Pantau juga ukuran database di dashboard (Reports, Database; periksa di dashboard) dan penggunaan email Auth.
- [ ] Untuk peringatan otomatis, tulis sendiri pemeriksaan terjadwal. Pembuat dokumen ini tidak menemukan fitur peringatan ukuran database bawaan Supabase yang bisa dipastikan, jadi tidak ada yang diasumsikan di sini.

### 8.3 Menjalankan migrasi baru

Selalu lewat berkas migrasi baru di `supabase/migrations/`, lalu `supabase db push --dry-run` dan `supabase db push`. Terapkan saat sepi bila migrasi mengunci tabel yang dipakai `sync_entries`. Jangan menyunting migrasi lama.

### 8.4 Retensi otomatis

`purge_old()` jalan tiap hari 03:17 UTC dan menghapus: penanda penghapusan lebih dari 30 hari; `reminder_log` lebih dari 7 hari; langganan push yang selama 90 hari tidak pernah berhasil menerima kiriman; baris `auth.audit_log_entries` lebih dari 30 hari; riwayat `cron.job_run_details` lebih dari 7 hari; pendaftaran yang tidak pernah dikonfirmasi lebih dari 7 hari; dan akun yang tidak aktif 24 bulan. Aktivitas dihitung dari masuk terakhir, penyegaran sesi, atau penulisan data sendiri.

Tiga konsekuensi yang perlu kamu tahu:

- **Perangkat offline lebih dari 30 hari** bisa menghidupkan lagi check-in yang sudah dihapus saat tersambung, karena penanda penghapusannya sudah dibersihkan.
- **Tidak ada email peringatan bulan ke-23.** Kode menghapus akun otomatis pada 24 bulan tanpa email, dan pemberitahuan privasi di aplikasi sudah menulis itu ("kami menghapusnya otomatis"). Kalau kamu ingin memberi peringatan, itu pekerjaan kode tambahan dan butuh SMTP kustom (langkah 4.1). Setelah dibangun, pemberitahuan dan tesnya diubah bersamaan.
- Log audit Auth hanya disimpan 30 hari, jadi untuk forensik insiden kamu bergantung pada log di dashboard Supabase dan Vercel. Periksa retensi log di sana.

### 8.5 Rotasi `CRON_SECRET` atau kunci VAPID

- `CRON_SECRET`: ganti nilainya di Vercel (Production) **dan** di Vault (`vault.update_secret`), lalu redeploy Vercel agar variabel baru berlaku. Selama dua nilai berbeda, cron menerima 401. Satu atau dua putaran pengingat terlewat.
- Kunci VAPID: mengganti pasangan membuat semua langganan push tidak berlaku, dan pengguna harus mengaktifkan pengingat lagi di tiap perangkat.

## 9. Rollback

`supabase/rollback/down.sql` membongkar semua objek Rasa: job cron, fungsi, tabel, dan skema `private`. Ia mengembalikan hak default ke bawaan Supabase dan menghapus catatan versi `20261203000100` sampai `20261203000700` dari `supabase_migrations.schema_migrations`.

**Peringatan:**

- **Merusak data.** Semua tabel Rasa dan isinya dihapus tanpa cara kembali.
- Gunakan **hanya sebelum ada data produksi**. Setelah peluncuran, perbaiki ke depan dengan migrasi baru.
- Tidak menghapus user Auth, rahasia Vault, dan ekstensi (mungkin dipakai hal lain). Hapus rahasia Vault sendiri bila perlu.
- Jalankan manual di SQL Editor. Skrip ini tidak ikut `db push` dan tidak diterapkan oleh CLI.
- Tidak mengembalikan `config.toml`. Pengaturan Auth tetap seperti terakhir dipush, termasuk hook token yang menolak login password. Hook itu menunjuk fungsi yang dihapus `down.sql`, jadi **nonaktifkan hook di `config.toml` dan `supabase config push` sebelum menjalankan `down.sql`**, kalau tidak, tidak ada yang bisa masuk.

Rollback aplikasi di Vercel: deployment sebelumnya bisa dipromosikan kembali dari dashboard ([Instant Rollback](https://vercel.com/docs/deployments/instant-rollback)). Ini tidak mengubah database. Karena skema hanya bertambah, versi aplikasi lama biasanya tetap berjalan di atas skema baru; bila ragu, uji dulu di proyek dev.

## 10. Pemecahan masalah

| Gejala | Penyebab yang paling mungkin | Periksa |
|---|---|---|
| Pengguna lain tidak menerima email masuk | SMTP kustom belum aktif (email bawaan hanya ke anggota tim) | 4.1 |
| Setelah SMTP aktif, hanya 2 email per jam lolos, sisanya ditolak | `email_sent = 2` terbawa ke produksi lewat `config push` | 4.2 |
| Email masuk berisi tautan tanpa kode | Template Rasa belum terpasang | 4.1, 4.4 |
| Setelah mengaktifkan CAPTCHA, semua permintaan kode gagal | Klien tidak mengirim `captchaToken` | 4.5: matikan CAPTCHA |
| Konsol browser: "Refused to connect ... Content Security Policy" ke `*.supabase.co` | `connect-src` di `vercel.json` menunjuk proyek lain | 3.3 |
| Login lewat tautan membawa ke alamat yang salah atau gagal | `site_url` atau redirect URL tidak cocok persis (garis miring di akhir) | 4.2 |
| `/api/push/*` menjawab 401 untuk pengguna yang sudah masuk | Proyek masih memakai kunci tanda tangan `HS256` | 2.3 |
| `/api/*` menjawab 503 | Instance belum bisa mengambil JWKS (Auth tak terjangkau, `SUPABASE_URL` salah) | 2.3, 8.1 |
| `/api/*` menjawab 500 `server_misconfigured` | Variabel lingkungan Production kurang, atau `CRON_SECRET` kurang dari 32 karakter | 3.2 |
| Pengingat tidak pernah datang | Rahasia Vault belum ada, `CRON_SECRET` tidak sama, Deployment Protection aktif, akun belum setuju sinkron, atau iOS tanpa Home Screen | 5, 3.5, 7.4 |
| `Refusing to run: set RASA_IT_TARGET=dev ...` | Perlindungan pada `npm run test:it`. Memang begitu | 6.2 |
| Check-in baru ditolak dengan galat kuota | Batas per akun atau batas global tercapai | 8.2 |
| `supabase db push` gagal pada ekstensi | Ekstensi belum aktif | 2.2 |
