# RESEARCH.md: mood tracker terbaik, bukti ilmiah, fakta platform, dan gap Rasa

Disusun: 2026-12-02 (t01-research). Semua halaman toko aplikasi diambil pada tanggal itu (App Store US, Google Play `hl=en`). Angka toko berubah setiap hari, jadi anggap semuanya sebagai potret sesaat.

**Cara membaca.** Setiap temuan diberi sitasi `[S#]` (daftar di bagian akhir) dan tingkat keyakinan. Grade sumber mengikuti standar misi: **A** = primer/peer-reviewed/dokumentasi resmi, **B** = sekunder tepercaya, **C** = praktisi, vendor, atau ulasan pengguna. Klaim yang tidak bisa saya pastikan ditandai **belum terverifikasi**. Inferensi saya (bukan isi sumber) ditandai *Inferensi*.

---

## Ringkasan

1. Pola yang sama muncul di aplikasi yang paling banyak dipakai. Input inti cepat (Daylio: "two taps" [S1]), lalu ada lapisan opsional: kata emosi (How We Feel, Apple), konteks/aktivitas (semua aplikasi), dan catatan. Rasa sudah mengikuti pola ini.
2. Bukti ilmiahnya mendukung pemberian nama emosi (affect labeling, granularitas) dan pemantauan diri yang ringan. Bukti yang sama juga memberi dua peringatan. **Pelaporan yang lebih sering bisa menurunkan suasana hati pada orang dengan gejala depresi lebih tinggi** [S24]. **Aplikasi kesehatan mental sering salah mencantumkan nomor krisis** [S28].
3. Fakta platform terpenting bagi implementer (di luar daftar P0/P1 karena login sudah pasti dibangun): **magic link email di iOS terbuka di Safari, bukan di web app Home Screen. Storage keduanya terpisah** [S41][S42]. Login di PWA iOS sebaiknya memakai **kode OTP yang diketik di dalam aplikasi** (`{{ .Token }}` di template Supabase [S46]). Kode juga menghindari tautan yang "terpakai" oleh pemindai email [S46].
4. Gap terbesar Rasa: dukungan krisis yang tidak lokal dan hanya muncul pada kondisi tertentu (P0). Gap berikutnya: tidak ada strategi setelah check-in, kata emosi tanpa definisi, tidak bisa mencatat untuk waktu lampau, dan tidak ada ringkasan yang bisa dibagikan (P1). Total P0+P1 = 5. Default pengingat Rasa (1×/hari pukul 20:00) sudah sejalan dengan bukti.

---

## 1. Aplikasi pembanding

### 1.1 Tabel ringkas

| Aplikasi | Model input | Langkah minimal | Pengingat | Insight | Data/privasi | Monetisasi | Bukti popularitas (2026-12-02) |
|---|---|---|---|---|---|---|---|
| **Daylio** | Skala mood bergambar emoji yang bisa diubah/ditambah; aktivitas/tag; catatan, foto, memo suara, template [S1] | "two taps – pick mood and activities" [S1] | Ada ("Set reminders") [S1] | Grafik, korelasi mood–aktivitas, Year in Pixels, tujuan, laporan bulanan/tahunan [S1] | Tanpa akun; data hanya di perangkat; cadangan opsional ke Google Drive/iCloud pribadi [S3] | Gratis + IAP; Play: "Contains ads" [S2][S4] | Play 10M+ unduhan, rating 4,8, ±445–466 rb ulasan (halaman menampilkan dua angka) [S4]; App Store 4,8 dari 63K rating [S2]; klaim pengembang "20M+ users / 8 years" (halaman yang sama juga menulis "EST. 2015") [S1] |
| **How We Feel (HWF)** | Mood Meter: 4 kuadran (energi × kenyamanan), "144 words" [S7]; tag/jurnal faktor [S8] | Tidak diukur | Push opsional [S6] | Pola emosi, data HealthKit (tidur, olahraga) [S5][S7] | Tanpa akun: data lokal, HWF tidak punya akses. Dengan akun: data akun di server; berbagi ke teman dan riset (dianonimkan) bersifat opt-in [S6] | Gratis, nirlaba, didanai donasi [S5] | App Store 4,9 dari 31K rating, Editors' Choice [S5]; Play 500K+, 4,8 [S9]; App Store Award 2022 "Cultural Impact" (menurut Yale) [S8] |
| **Bearable** | Mood, energi, stres, tidur, kecemasan, gejala, obat, faktor yang bisa disesuaikan; bisa beberapa kali sehari [S10] | Tidak diukur | Ada, termasuk obat [S10] | "what makes your symptoms ... better or worse", catatan riwayat untuk dokter ("give your doctor a clear record") dan ekspor data, termasuk .csv [S10] | Data kesehatan disimpan di server **dengan consent eksplisit**, terenkripsi; bisa dihapus dari aplikasi [S11] | Freemium; $34,99/thn atau $6,99/bln; program sponsor [S12] | App Store 4,8 dari 6,8K [S10]; Play 500K+, 4,8 [S13]; klaim "over 2M patients & doctors" [S10] |
| **Apple State of Mind** (Health, iOS 17+) | Valensi "Very Pleasant" s.d. "Very Unpleasant", lalu *associations* (mis. Family) dan kata perasaan (mis. Grateful) [S14]. API HealthKit (iOS 18+): `kind` momentaryEmotion/dailyMood, `valence` kontinu −1..+1, 38 label, 18 asosiasi [S15][S16] | Tidak diukur | **Belum terverifikasi** dari sumber Apple | Membandingkan state of mind dengan tidur, olahraga, cahaya siang [S14] | Di dalam Health ("built with privacy at the core") [S14] | Bawaan sistem | Angka unduhan tidak berlaku (bawaan iOS) |
| **Finch** | Pemeriksaan mood singkat di dalam permainan merawat hewan peliharaan virtual; jurnal, tujuan, latihan napas [S17] | Tidak diukur | **Belum terverifikasi** | "mood trends", insight gabungan [S17] | Play: data terenkripsi saat transit, bisa minta hapus [S18] | Gratis + Finch Plus (mis. $39,99) [S17] | App Store 4,9 dari 782K rating, Editors' Choice [S17]; Play 10M+, 4,9, 646K ulasan [S18] |
| **eMoods** | Naik-turun mood harian, depresi/elevasi, tidur, obat, gejala; fokus bipolar [S19][S20] | Tidak diukur | **Belum terverifikasi** | Grafik; **laporan PDF bulanan untuk dokter** [S19] | "never stores any of your data in the cloud"; Play: "No data collected" [S19][S20] | Gratis + Pro $1,99/bln atau $9,99/thn [S19] | App Store 4,8 dari 4,3K [S19]; Play 500K+, 4,7 [S20] |

Keyakinan: **tinggi** untuk fitur yang dinyatakan di halaman resmi/toko. **Sedang** untuk angka popularitas, karena angkanya berubah, berlaku untuk toko/negara tertentu, dan "20M+"/"2M" adalah klaim pengembang yang tidak bisa dicek. Tidak ada sumber independen yang memberi peringkat "terlaris" lintas aplikasi. Yang tersedia hanya angka unduhan Play (rentang) dan jumlah rating. Berdasarkan angka itu, Daylio dan Finch (10M+) berada satu tingkat di atas HWF, Bearable, dan eMoods (500K+).

### 1.2 Apa yang dipuji dan dikeluhkan pengguna

- **Cepat dan tanpa mengetik.** Ulasan Daylio memuji "short and sweet" dan "click a few buttons" (C, ulasan App Store [S2]). Pengembang menyatakan entri dua ketukan [S1].
- **Menemukan pola.** Pengguna Daylio dan Bearable menulis bahwa korelasi aktivitas–mood membantu mereka mengenali pemicu (C [S2][S10]). Studi wawancara (n = 22) menemukan pengguna menyukai visualisasi tren dan kalender. Celah yang mereka sebut: "lack of app-facilitated recommendations or suggestions for how to interpret their own data or improve their mood" (A [S29]).
- **Membantu menamai perasaan.** Ulasan HWF menyebut "large wall of emotions" membantu menemukan kata yang tepat (C [S5]).
- **Bias pencatatan.** Sebagian pengguna "preferred to document their positive moods" dan enggan mencatat mood negatif (A [S29]).
- **Paywall dan kepercayaan.** Ulasan HWF mengeluhkan aplikasi lain yang "90% of the features were pay to use" (C [S5]). Tinjauan klinis menyebut aplikasi kesehatan mental sering ditinggalkan karena "do not respect privacy, are not seen as trustworthy and are unhelpful in emergencies" (A [S31]).
- **Kehilangan data.** Daylio menyimpan data hanya di perangkat, dengan cadangan opsional [S3]. Keluhan kehilangan data tanpa cadangan: **belum terverifikasi** (FAQ Daylio yang membahasnya tidak bisa saya buka).

Catatan: forum (Reddit) tidak diriset mendalam. Halaman toko hanya menampilkan sebagian kecil ulasan, jadi kutipan di atas belum tentu mewakili semua ulasan.

### 1.3 Pengikatan pengguna (retensi)

Analisis data panel 93 aplikasi kesehatan mental Android (≥10.000 instal): median pengguna aktif harian 4,0%, aplikasi *tracker* median 6,3%. Retensi hari ke-30 aplikasi tracker median 6,1%. Pemakaian memuncak menjelang malam untuk sebagian besar teknik (A [S30]). Keyakinan **tinggi** untuk angkanya. Populasinya pengguna Android dengan data panel, jadi belum tentu sama di iOS atau di Indonesia.

---

## 2. Bukti ilmiah untuk desain check-in

| # | Topik | Temuan (dikutip/diringkas dari abstrak) | Keyakinan dan batas |
|---|---|---|---|
| 1 | **EMA** | EMA = "repeated sampling of subjects' current behaviors and experiences in real time, in subjects' natural environments", untuk mengurangi bias ingatan [S21] | Tinggi (tinjauan Annual Review) |
| 2 | **Kepatuhan EMA** | Meta-analisis 477 artikel (N = 677.536): rata-rata 6 penilaian/hari, 7 hari, kepatuhan 79%. Jumlah penilaian per hari **tidak** memprediksi kepatuhan atau putus studi. Insentif uang menaikkan kepatuhan [S22]. Pada pengguna zat (126 studi): kepatuhan gabungan 75,06%, tidak terkait frekuensi prompt [S23] | Tinggi. Populasinya peserta riset, bukan pengguna aplikasi sukarela (retensi aplikasi jauh lebih rendah, §1.3) |
| 3 | **Panjang kuesioner** | Mahasiswa (n = 163), 30 vs 60 butir, 3/6/9 kali sehari selama 14 hari: kuesioner lebih **panjang** menaikkan beban dan menurunkan kualitas data. Frekuensi lebih tinggi tidak [S25] | Sedang (satu studi, mahasiswa) |
| 4 | **Reaktivitas** | Pelaporan kebahagiaan 1, 3, atau 6 kali/hari selama 2 minggu (n = 162): tidak ada efek rata-rata. Namun "individuals higher in depressive symptoms or neuroticism showed decreased momentary happiness over time with more frequent reporting" [S24] | Sedang (satu studi, dewasa muda). Penting bagi aplikasi mood karena penggunanya sering justru yang sedang kesulitan [S29] |
| 5 | **Pemantauan diri** | RCT pada usia 14–24 tahun dengan gejala depresi ringan atau lebih (114 dianalisis): memantau mood, stres, dan aktivitas menaikkan kesadaran emosional diri, yang lalu menurunkan gejala depresi (efek tidak langsung signifikan, CI −6,366 s.d. −0,029) [S26] | Sedang (satu RCT, analisis sekunder, jangka pendek) |
| 6 | **Affect labeling** | Menamai emosi "diminished the response of the amygdala and other limbic regions to negative emotional images" (fMRI) [S32]. Tinjauan: affect labeling bekerja seperti regulasi emosi implisit pada domain pengalaman, otonom, saraf, dan perilaku [S33] | Tinggi untuk efek laboratorium. Efek di aplikasi harian belum dibuktikan langsung (*Inferensi*) |
| 7 | **Granularitas emosi** | Orang yang membedakan emosinya lebih rinci, saat sangat tertekan, lebih jarang memakai strategi maladaptif dan mengalami kecemasan/depresi yang kurang parah. Intervensi untuk meningkatkan diferensiasi bisa mengurangi masalah [S34]. Pada gangguan depresi mayor, diferensiasi emosi **negatif** lebih rendah (experience sampling 7 hari) [S35] | Sedang–tinggi (tinjauan + studi kasus–kontrol). Korelasional. Belum ada bukti bahwa daftar kata di aplikasi menaikkan granularitas |
| 8 | **Model circumplex** | Russell (1980) memetakan afek pada dua dimensi, kenyamanan (pleasure) dan aktivasi (arousal), yang tersusun melingkar [S36] | Tinggi sebagai model yang mapan. Abstrak asli tidak bisa saya akses lewat API, jadi ringkasan ini dari pengetahuan umum tentang makalah tersebut, **belum terverifikasi dari teksnya** |
| 9 | **Mood Meter / RULER** | RULER adalah pendekatan SEL sistemik berbasis bukti untuk sekolah, dengan teori perubahan dan model implementasinya [S37]. Brackett menyatakan Mood Meter dibangun dari model circumplex dan menjadi "signature tool of RULER" [S7] | Sedang. Bukti RULER ada di konteks sekolah, bukan aplikasi. Sumber Mood Meter adalah blog penulisnya (B/C) |
| 10 | **Keamanan krisis** | Dari 69 aplikasi depresi/pencegahan bunuh diri, hanya 5 (7%) yang memuat keenam strategi berbasis pedoman. 6 aplikasi (9%) mencantumkan nomor krisis yang **salah**, termasuk dua aplikasi yang masing-masing diunduh >1 juta kali [S28] | Tinggi (asesmen sistematis) |
| 11 | **Klaim ilmiah di toko** | Dari 73 aplikasi, 64% mengklaim efektif. Bahasa ilmiah paling sering dipakai sebagai pendukung, tetapi teknik yang dikutip sering tidak tervalidasi, dan hanya satu aplikasi yang menyertakan sitasi [S27] | Tinggi |
| 12 | **Rekomendasi desain** | 16 rekomendasi berbasis bukti untuk aplikasi kesehatan mental, masing-masing diberi peringkat kekuatan buktinya [S38]. Bidang psikiatri digital: bukti efektivitas aplikasi masih berkembang [S39] | Sedang (tinjauan naratif) |

**Kesenjangan bukti.** Dalam pencarian ini saya tidak menemukan uji yang membandingkan skala 5 titik dengan valensi kontinu (Apple) pada aplikasi konsumen, atau uji jumlah kata emosi yang optimal. Studi reaktivitas dan panjang kuesioner masing-masing hanya satu studi. Hal yang bisa menjawabnya: A/B test di dalam Rasa sendiri, atau meta-analisis reaktivitas mood EMA (tidak saya temukan dalam pencarian ini).

---

## 3. Fakta platform untuk implementer

### 3.1 Web Push di iOS/iPadOS

- **Hanya untuk web app di Home Screen, sejak iOS/iPadOS 16.4.** Izin hanya boleh diminta "in response to direct user interaction — such as tapping on a 'subscribe' button". Pengguna mengelola izin per web app di Settings, dan notifikasi mengikuti Focus [S40]. Keyakinan tinggi (A).
- **Endpoint push Apple: `*.push.apple.com`.** Tidak perlu Apple Developer Program [S40]. *Inferensi:* allowlist host SSRF di t05 harus memuat domain ini, selain endpoint FCM/Mozilla.
- **Silent push dilarang.** `userVisibleOnly` wajib `true`. Jika handler service worker tidak menampilkan notifikasi, WebKit "revoke[s] its push subscription" [S43]. SW Rasa saat ini selalu memanggil `showNotification`, termasuk ketika parse JSON gagal (`public/sw.js`). Itu sudah benar. Jangan tambahkan jalur yang bisa keluar tanpa notifikasi.
- **Declarative Web Push** (iOS/iPadOS 18.4, macOS 15.5): payload JSON standar dengan `"web_push": 8030`, `title`, dan `navigate` (wajib) bisa ditampilkan tanpa JavaScript. Opsi lain termasuk `app_badge`. Payload ini kompatibel mundur: browser lain tetap menerimanya lewat SW yang membaca format yang sama. ITP bisa menghapus registrasi service worker, tetapi langganan declarative tetap hidup [S43]. Keyakinan tinggi (A). *Inferensi:* kirim payload dalam format declarative dan buat `sw.js` membaca format itu. Dengan begitu notifikasi iOS tetap tampil walaupun SW terhapus.
- **Badging API**: tersedia di web app Home Screen iOS 16.4. `setAppBadge` bisa dipanggil saat aplikasi di latar depan atau saat menangani push. Badge baru tampil setelah izin notifikasi diberikan [S40]. MDN: "Limited availability", tidak Baseline, hanya untuk aplikasi terinstal, butuh HTTPS [S44].
- **Push API secara umum**: Baseline "across browsers since March 2023" [S45]. Izin sebaiknya diminta dari gestur pengguna [S47]. Bahwa push di Chrome Android tidak memerlukan instal: **belum terverifikasi** dari dokumen resmi dalam riset ini (perilaku umum yang diketahui, perlu diuji t03).

### 3.2 Storage dan penggusuran data

- **Safari menghapus semua storage yang bisa ditulis skrip** (IndexedDB, localStorage, SW, dsb.) setelah 7 hari pemakaian Safari tanpa interaksi dengan situs. Web app Home Screen punya penghitung hari sendiri, dan WebKit "do[es] not expect the first-party in such a web application to have its website data deleted" [S48]. Keyakinan tinggi (A, 2020).
- **Kuota WebKit (Safari 17 / iOS 17+)**: kuota origin hingga 60% disk untuk aplikasi browser (15% untuk aplikasi lain). Kuota total 80%/20%. Penggusuran terjadi saat kuota total terlampaui, saat sistem kehabisan ruang, atau karena ITP. `navigator.storage.persist()` dikabulkan berdasarkan heuristik "like whether the website is opened as a Home Screen Web App" [S49].
- **Chrome/Safari tidak menampilkan prompt untuk `persist()`**: keduanya menyetujui atau menolak berdasarkan riwayat interaksi. Firefox menampilkan prompt [S50][S51].
- **Safari dan web app Home Screen tidak berbagi storage.** Seorang pengembang WebKit menulis "by design. Home Screen apps are created as isolated entities without shared state with the browser". Status bug: NEW [S41]. Keyakinan sedang–tinggi: ini komentar di bug tracker resmi, bukan dokumentasi. *Inferensi:* check-in yang dibuat di tab Safari tidak muncul di aplikasi terinstal sebelum disinkronkan lewat akun. Migrasi "data lokal → akun" (D6) harus berjalan di kedua konteks.

### 3.3 Supabase Auth (magic link)

- Magic link sekali pakai. Default: satu permintaan per 60 detik, berlaku 1 jam. `signInWithOtp` membuat user baru kecuali `shouldCreateUser: false` [S52].
- **SMTP bawaan tidak untuk produksi**: hanya mengirim ke alamat anggota tim proyek ("Email address not authorized" untuk alamat lain), dibatasi **2 pesan per jam** (bisa berubah tanpa pemberitahuan), tanpa SLA. Dengan SMTP kustom, batas awalnya 30 pesan/jam dan bisa diubah [S53][S54]. *Inferensi:* DEPLOY.md harus mewajibkan SMTP kustom sebelum ada pengguna sungguhan. Tes dev memakai Admin API `generateLink` (D8).
- **Pemindai email (mis. Microsoft Safe Links) bisa "memakai" tautan** sehingga pengguna mendapat "Token has expired or is invalid". Solusi resmi: kirim OTP sebagai ganti tautan. Dokumentasi menyebut `{{ .Token }}` berisi "a 6-digit one-time password" [S46]. Panjang kode bisa diatur. Rasa memakai 8 digit (`otp_length = 8` di `supabase/config.toml`).
- **Redirect URL** harus ada di allow list. Site URL adalah default. Wildcard `**` cocok untuk preview Vercel (`https://*-<team-or-account-slug>.vercel.app/**`). Untuk produksi, Supabase menyarankan path persis [S55].
- **Masalah iOS PWA**: magic link yang diketuk di aplikasi Mail terbuka di Safari, dan sesi tidak sampai ke web app Home Screen karena storage terpisah (§3.2) [S41]. Ada laporan praktisi dengan kasus yang sama persis (C [S42]). **Rekomendasi:** form login menerima **kode OTP** (template berisi `{{ .Token }}`, verifikasi `verifyOtp({ email, token, type: 'email' })`). Tautan boleh tetap ada sebagai cadangan di desktop/Android. Ini bukan butir P0/P1 karena login sudah pasti dibangun, tetapi **t04/t06 harus memasukkannya ke kontrak auth**.

### 3.4 Supabase Cron (pg_cron) + pg_net

- Job bisa berjalan "every second to once a year". Supabase menyarankan maks 8 job bersamaan, masing-masing ≤ 10 menit. Riwayat tersimpan di `cron.job_run_details` [S56].
- `pg_net` bersifat asinkron. Permintaan baru berjalan **setelah transaksi commit**. `timeout_milliseconds` default **2000**. Respons disimpan **6 jam** di `net._http_response` [S57]. *Inferensi:* endpoint `/api/cron/reminders` sebaiknya cepat membalas (atau timeout dinaikkan secara eksplisit). Kalau tidak, log pg_net mencatat timeout walaupun fungsi Vercel tetap berjalan (perilaku ini **belum terverifikasi**).

### 3.5 Vercel

- **Cron Jobs Hobby**: minimum sekali sehari, presisi per jam (±59 menit). Pro: sekali per menit [S58]. **Schedules**: Hobby bisa tiap 15 menit, dengan jitter 1–15 menit [S59]. Ini dasar D6 memilih pg_cron.
- **Fungsi**: durasi maks Hobby 300 detik (default = maks). Pro default 300 detik, maks 800 detik (1800 detik dalam beta). Memori Hobby 2 GB. Body request/response 4,5 MB (body request hingga 20 MiB dalam beta; respons streaming dikecualikan) [S60].

### 3.6 Layanan krisis Indonesia (terverifikasi dari sumber resmi)

| Layanan | Kontak | Keterangan | Sumber |
|---|---|---|---|
| **Healing119.id** (Kementerian Kesehatan) | Telepon **119 ext. 8**; chat WhatsApp lewat tombol di www.healing119.id | Gratis, 24 jam (bisa antre), tanpa registrasi, dukungan psikologis awal, bukan terapi jangka panjang. Sesi 30 menit, bisa diperpanjang hingga total 60 menit | Halaman resmi [S61]; FAQ Kemenkes (PDF) [S62]; kemkes.go.id 4 Sep 2026 [S63] |
| **112** (Layanan Nomor Tunggal Panggilan Darurat) | **112** | Nomor darurat tunggal (Permenkominfo 10/2016) | JDIH Komdigi [S64] |

Keyakinan: **tinggi** untuk 119 ext. 8 (tiga sumber pemerintah konsisten). **Sedang** untuk ketersediaan 112 di semua daerah, karena layanan di tingkat daerah dijalankan pemerintah kabupaten/kota (menurut ringkasan regulasi, belum saya baca pasalnya penuh). Direktori findahelpline.com (dipakai Rasa saat ini) juga mencantumkan Healing119 dengan 119 ext. 8 [S65], tetapi itu sumber sekunder. Nomor wajib diverifikasi ulang sebelum rilis dan secara berkala, mengingat temuan [S28].

---

## 4. Analisis gap terhadap kode Rasa

Dasar: `src/moods.ts`, `src/stats.ts`, `src/views/*.tsx`, `src/db.ts`, `src/push.ts`, `public/sw.js` di commit `f10f6f0`.

**Yang sudah ada.** Skala 5 + energi 3 tingkat (opsional). 40 kata emosi (10 per kuadran) yang difilter kuadran (`moods.ts`). 22 tag bawaan + tag kustom. Catatan (maks 2000 karakter). Edit entri dengan waktu. Rata-rata 7/30 hari, streak, tren 30 hari, rata-rata per hari dalam seminggu, dampak tag (≥3 hari di tiap sisi, |Δ| ≥ 0,2) dengan catatan "korelasi", distribusi kuadran, emosi teratas, Year in Pixels. Hingga 6 jam pengingat + "lewati jika sudah check-in". Ekspor JSON/CSV, impor JSON. Kartu dukungan muncul saat ≥5 check-in pada ≥4 hari dalam 14 hari dengan rata-rata ≤ 2, dan berisi tautan ke findahelpline.com (`stats.ts`, `Today.tsx`). Jumlah ketukan minimum: mood → Simpan = **2** (`CheckIn.tsx`), setara Daylio [S1].

**Di luar P0/P1 (sudah pasti dibangun):** login, sync, Vercel, pg_cron. Fakta untuk itu ada di §3.

| # | Fitur | Aplikasi yang punya | Bukti | Status di Rasa | Prioritas | Ukuran | Kriteria terima (satu baris, bisa dites) |
|---|---|---|---|---|---|---|---|
| 1 | **Bantuan krisis lokal yang selalu terjangkau** (Healing119 119 ext. 8 + WhatsApp, 112) di halaman/tautan "Butuh bantuan sekarang?" yang selalu bisa dibuka, dan di kartu dukungan | Pedoman yang dinilai [S28]; HWF punya strategi "Reach Out" [S5] | [S28][S31][S61][S62][S64] | Hanya tautan findahelpline, hanya muncul saat `lowStretch` | **P0** | S | Dari layar mana pun, ≤2 ketukan membuka panel bantuan yang memuat `tel:119,8` (atau instruksi ext. 8), tautan healing119.id, dan `tel:112`, dalam ID/EN. Tes memastikan panel ada walau `entries` kosong |
| 2 | **Saran strategi setelah check-in**, sesuai kuadran (mis. napas, bergerak, hubungi seseorang), tanpa klaim efek yang tidak bersumber | HWF (video strategi per tema) [S5][S8] | [S29] (celah "recommendations"); [S27] (hindari klaim tanpa bukti) | Tidak ada | **P1** | M | Setelah menyimpan entri dengan kuadran merah/biru, muncul ≥1 saran yang bisa ditutup. Teks saran ada di i18n EN/ID dan tidak memuat kata "terbukti"/"proven" (tes snapshot/regex) |
| 3 | **Definisi singkat tiap kata emosi** (bisa dibuka dari chip) + tinjau cakupan kata terhadap label Apple | HWF ("explanations" [S5]), Apple 38 label [S16] | [S33][S34][S35] | 40 kata tanpa definisi | **P1** | M | Ke-40 kata (atau lebih) punya definisi EN dan ID. Tes memastikan tidak ada kata di `EMOTIONS` tanpa definisi di kedua bahasa. Definisi bisa dibuka dengan keyboard dan pembaca layar |
| 4 | **Check-in untuk waktu lampau** saat membuat entri baru (bukan hanya saat edit) | Daylio (ulasan: "add entries even days later" [S2]); Apple membedakan momentary vs daily [S15] | [S21] (EMA: ingatan bias, jadi tandai entri retrospektif) | Waktu hanya bisa diubah saat edit (`CheckIn.tsx` baris 42, 111) | **P1** | S | Pengguna bisa memilih tanggal/jam ≤ sekarang sebelum menyimpan entri baru. Entri tersimpan dengan `ts` itu dan tampil di hari yang benar di History. Tes unit untuk `ts` masa depan ditolak |
| 5 | **Default pengingat berbasis bukti**: 1 kali/hari, malam hari, plus petunjuk bahwa lebih sering belum tentu lebih baik | (Semua aplikasi punya pengingat; bukti datang dari riset) | [S24] (reaktivitas pada gejala depresi), [S22][S23][S25] (frekuensi tidak berkaitan dengan kepatuhan, kuesioner panjang menurunkan kualitas), [S30] (puncak malam) | **Sebagian sudah ada**: default `reminderTimes: ["20:00"]` dan `skipIfLogged: true` (`src/store.ts:17`). Yang belum ada hanya petunjuknya, dan pengguna bisa menambah hingga 6 jam | P2 | S | Default tetap 1 jam di 19:00–21:00 (tes untuk nilai default). Menambah jam ke-3 atau lebih menampilkan petunjuk singkat |
| 6 | **Ringkasan mingguan berteks + ekspor yang bisa dicetak/dibagikan ke tenaga profesional** (rentang tanggal, rata-rata, kuadran, tag teratas, catatan opsional) | Daylio (weekly report [S2], ekspor PDF [S1]), eMoods (PDF bulanan [S19]), Bearable (catatan riwayat untuk dokter dan ekspor data [S10]) | [S29] (pengguna menghargai tren, butuh interpretasi) | Ada statistik dan ekspor CSV/JSON, tetapi tanpa ringkasan periode atau tampilan cetak | **P1** | M | Halaman ringkasan untuk rentang yang dipilih bisa dicetak (`@media print`) tanpa catatan kecuali dipilih. Tes memastikan angka ringkasan sama dengan `stats()` untuk fixture |
| 7 | Badge ikon (Badging API) untuk "belum check-in hari ini" | (iOS web app [S40]) | [S40][S44] | Tidak ada | P2 | S | `setAppBadge` dipanggil saat push pengingat, `clearAppBadge` saat check-in. Diabaikan tanpa error bila tidak didukung |
| 8 | Payload push format Declarative Web Push | Safari/WebKit [S43] | [S43] | Payload kustom `{title, body, url, tag}` | P2 (masuk t05/t06) | S | Payload memuat `web_push: 8030`, `title`, `navigate`. SW menampilkannya. Tes unit membangun payload |
| 9 | Kunci aplikasi (PIN/biometrik) | Daylio [S1] | (permintaan pengguna, C) | Tidak ada | P2 | M | *Inferensi:* di web, PIN lokal hanya penghalang tampilan, bukan enkripsi. Kerjakan hanya bila jelas dijelaskan ke pengguna |
| 10 | Lampiran foto/suara, tujuan, gamifikasi, berbagi ke teman | Daylio [S1], Finch [S17], HWF [S6] | Bukti efek untuk mood tracking tidak ditemukan | Tidak ada | P2 | L | (Ditunda; berbagi ke teman menambah risiko privasi data kesehatan) |
| 11 | Integrasi data kesehatan (tidur, langkah) | HWF, Apple, Bearable [S5][S14][S10] | — | Tidak ada | P2 | L | Tidak mungkin langsung dari PWA (HealthKit adalah API native). Tag "tidur" manual sudah ada |
| 12 | Penjelasan bahwa insight adalah korelasi | Bearable ("Insights ... are not medical advice" [S10]) | [S27] | **Sudah ada** (`correlationNote`) | — | — | Pertahankan |

P0 + P1 = **5 butir** (1 P0: #1; 4 P1: #2, #3, #4, #6). Batas 6 tidak terlampaui. Butir #5 turun ke P2 karena defaultnya sudah sesuai bukti.

**Catatan teks yang perlu dikoreksi.** Komentar di `src/moods.ts` menyebut "5-point mood scale with faces (Daylio)". Daylio memang memakai skala emoji yang bisa diubah dan ditambah [S1], tetapi jumlah titik default-nya **belum terverifikasi** dari sumber resmi. Komentar yang sama menyebut tag sebagai "associations in Apple's State of Mind", dan itu sesuai [S14][S16].

---

## 5. Implikasi desain untuk Rasa (≤ 1 halaman)

1. **Pertahankan check-in 2 ketukan, dan buat semua lapisan lain opsional.** Kuesioner panjang menurunkan kualitas data [S25], dan retensi tracker di dunia nyata rendah (6,1% pada hari ke-30 [S30]). Mood wajib. Energi, kata emosi, tag, dan catatan tetap opsional, seperti sekarang.
2. **Nama emosi adalah fitur inti.** Affect labeling meredam respons emosional [S32][S33]. Granularitas emosi berkaitan dengan regulasi yang lebih sehat [S34], dan rendah pada depresi untuk emosi negatif [S35]. Karena itu, kata emosi perlu definisi (gap #3) dan pengelompokan kuadran ala Mood Meter [S7] tetap dipakai. Batasnya: belum ada bukti bahwa daftar kata di aplikasi menaikkan granularitas. Jangan menulis klaim itu di UI [S27].
3. **Pengingat: lebih sedikit, di malam hari, dikendalikan pengguna.** Frekuensi pengingat tidak berkaitan dengan kepatuhan [S22][S23]. Pada orang dengan gejala depresi lebih tinggi, pelaporan yang lebih sering berkaitan dengan penurunan kebahagiaan [S24]. Pemakaian memuncak malam hari [S30]. Default Rasa sudah 1×/hari pukul 20:00 dengan "lewati jika sudah check-in" (`src/store.ts:17`). Pertahankan, dan pertimbangkan petunjuk singkat saat pengguna menambah banyak jam (P2).
4. **Keselamatan lebih dulu dari insight.** 9% aplikasi yang dinilai mencantumkan nomor krisis yang salah [S28]. Rasa harus menampilkan layanan Indonesia yang terverifikasi (Healing119 119 ext. 8, 112) [S61][S62][S64], dan harus selalu bisa dijangkau, bukan hanya setelah ambang `lowStretch`. Ambang itu tetap berguna sebagai dorongan lembut, tetapi tidak boleh menjadi satu-satunya pintu.
5. **Bantu menafsirkan, jangan mendiagnosis.** Pengguna meminta saran dan interpretasi [S29]. Jawabannya: strategi singkat per kuadran (gap #2) dan ringkasan mingguan (gap #6). Pilihan kata tetap "berkaitan", bukan "menyebabkan" (sudah ada `correlationNote`), dan tanpa kata "terbukti".
6. **Privasi sebagai pembeda.** Pemimpin pasar menekankan data lokal (Daylio, eMoods, HWF tanpa akun [S3][S6][S19]). Bearable menyimpan data kesehatan di server **hanya dengan consent eksplisit** [S11]. Karena Rasa kini menyimpan data di Supabase, ikuti pola Bearable: consent eksplisit sebelum data pertama terkirim, hapus akun dari dalam aplikasi, dan jelaskan secara jujur bahwa data ada di server (detail hukum di t02).
7. **iOS adalah jalur kritis.** Login dengan kode OTP di dalam PWA [S41][S46]. Push hanya setelah "Add to Home Screen" dan dari ketukan [S40]. Minta `storage.persist()` setelah instal [S49]. Selalu tampilkan notifikasi pada setiap push [S43]. Uji di perangkat fisik (tidak tersedia di misi ini).

---

## Sumber

Format: [S#] Judul, penerbit/penulis, tanggal (atau tanggal akses 2026-12-02), URL/DOI, grade. Hasil cek resolve ada di laporan `reports/t01-research.md`.

**Aplikasi**
- [S1] "Daylio - Journal, Diary and Mood Tracker", Habitics s.r.o., diakses 2026-12-02, https://daylio.net/, C (vendor)
- [S2] "Daylio Journal - Mood Tracker", App Store US, diakses 2026-12-02, https://apps.apple.com/us/app/daylio-journal-mood-tracker/id1194023242, C (vendor + ulasan)
- [S3] "Privacy Policy", Daylio, diakses 2026-12-02, https://daylio.net/faq/privacy-policy/, C (vendor, primer untuk praktik vendor)
- [S4] "Daylio Journal - Mood Tracker", Google Play, diakses 2026-12-02, https://play.google.com/store/apps/details?id=net.daylio, C
- [S5] "How We Feel", App Store US, diakses 2026-12-02, https://apps.apple.com/us/app/how-we-feel/id1562706384, C
- [S6] "Privacy Policy", The How We Feel Project, diakses 2026-12-02, https://howwefeel.org/privacy/, C (vendor)
- [S7] "How We Feel App", Marc Brackett, tanpa tanggal, https://marcbrackett.com/how-we-feel-app-3/, C (blog pencipta)
- [S8] "The How We Feel App: Helping Emotions Work For Us, Not Against Us", Yale School of Medicine, 2022-12-01, https://medicine.yale.edu/news-article/the-how-we-feel-app-helping-emotions-work-for-us-not-against-us/, B (rilis institusi; konflik kepentingan: Yale terlibat)
- [S9] "How We Feel", Google Play, diakses 2026-12-02, https://play.google.com/store/apps/details?id=org.howwefeel.moodmeter, C
- [S10] "Bearable", App Store US, diakses 2026-12-02, https://apps.apple.com/us/app/bearable-symptom-mood-tracker/id1482581097, C
- [S11] "Privacy Policy", Bearable Ltd, diakses 2026-12-02, https://bearable.app/privacy-policy/, C (vendor)
- [S12] "Our Pricing and Principles", Bearable, diakses 2026-12-02, https://bearable.app/pricing/, C (vendor)
- [S13] "Bearable", Google Play, diakses 2026-12-02, https://play.google.com/store/apps/details?id=com.bearable, C
- [S14] "Apple provides powerful insights into new areas of health", Apple Newsroom, 2023-06-05, https://www.apple.com/newsroom/2023/06/apple-provides-powerful-insights-into-new-areas-of-health/, A (pernyataan resmi; vendor)
- [S15] "Explore wellbeing APIs in HealthKit" (WWDC24 sesi 10109), Apple, 2024, https://developer.apple.com/videos/play/wwdc2024/10109/, A
- [S16] "HKStateOfMind" (+ Label, Association, Kind, ValenceClassification), Apple Developer Documentation, diakses 2026-12-02, https://developer.apple.com/documentation/healthkit/hkstateofmind, A
- [S17] "Finch: Self-Care Pet", App Store US, diakses 2026-12-02, https://apps.apple.com/us/app/finch-self-care-pet/id1528595748, C
- [S18] "Finch", Google Play, diakses 2026-12-02, https://play.google.com/store/apps/details?id=com.finch.finch, C
- [S19] "eMoods Bipolar Mood Tracker", App Store US, diakses 2026-12-02, https://apps.apple.com/us/app/emoods-bipolar-mood-tracker/id1184456130, C
- [S20] "eMoods Bipolar Mood Tracker", Google Play, diakses 2026-12-02, https://play.google.com/store/apps/details?id=my.tracker, C

**Ilmiah (semua peer-reviewed, A)**
- [S21] Shiffman S, Stone AA, Hufford MR. "Ecological Momentary Assessment". *Annual Review of Clinical Psychology* 2008;4:1–32. https://doi.org/10.1146/annurev.clinpsy.3.022806.091415
- [S22] Wrzus C, Neubauer AB. "Ecological Momentary Assessment: A Meta-Analysis on Designs, Samples, and Compliance Across Research Fields". *Assessment* 2023;30(3):825–846 (online 2022). https://doi.org/10.1177/10731911211067538
- [S23] Jones A, et al. "Compliance with ecological momentary assessment protocols in substance users: a meta-analysis". *Addiction* 2019. https://doi.org/10.1111/add.14503
- [S24] Conner TS, Reid KA. "Effects of Intensive Mobile Happiness Reporting in Daily Life". *Social Psychological and Personality Science* 2012;3(3):315–323 (online 2011). https://doi.org/10.1177/1948550611419677
- [S25] Eisele G, et al. "The Effects of Sampling Frequency and Questionnaire Length on Perceived Burden, Compliance, and Careless Responding in Experience Sampling Data in a Student Population". *Assessment* 2022 (online 2020). https://doi.org/10.1177/1073191120957102
- [S26] Kauer SD, et al. "Self-monitoring Using Mobile Phones in the Early Stages of Adolescent Depression: Randomized Controlled Trial". *J Med Internet Res* 2012;14(3):e67. https://doi.org/10.2196/jmir.1858
- [S27] Larsen ME, et al. "Using science to sell apps: Evaluation of mental health app store quality claims". *npj Digital Medicine* 2019. https://doi.org/10.1038/s41746-019-0093-1
- [S28] Martinengo L, et al. "Suicide prevention and depression apps' suicide risk assessment and management: a systematic assessment of adherence to clinical guidelines". *BMC Medicine* 2019. https://doi.org/10.1186/s12916-019-1461-z
- [S29] Schueller SM, Neary M, Lai J, Epstein DA. "Understanding People's Use of and Perspectives on Mood-Tracking Apps: Interview Study". *JMIR Mental Health* 2021. https://doi.org/10.2196/29368
- [S30] Baumel A, Muench F, Edan S, Kane JM. "Objective User Engagement With Mental Health Apps: Systematic Search and Panel-Based Usage Analysis". *J Med Internet Res* 2019;21(9):e14567. https://doi.org/10.2196/14567
- [S31] Torous J, et al. "Clinical review of user engagement with mental health smartphone apps: evidence, theory and improvements". *Evidence-Based Mental Health* 2018;21(3):116–119. https://doi.org/10.1136/eb-2018-102891
- [S32] Lieberman MD, et al. "Putting Feelings Into Words: Affect Labeling Disrupts Amygdala Activity in Response to Affective Stimuli". *Psychological Science* 2007;18(5):421–428. https://doi.org/10.1111/j.1467-9280.2007.01916.x
- [S33] Torre JB, Lieberman MD. "Putting Feelings Into Words: Affect Labeling as Implicit Emotion Regulation". *Emotion Review* 2018. https://doi.org/10.1177/1754073917742706
- [S34] Kashdan TB, Barrett LF, McKnight PE. "Unpacking Emotion Differentiation". *Current Directions in Psychological Science* 2015. https://doi.org/10.1177/0963721414550708
- [S35] Demiralp E, et al. "Feeling Blue or Turquoise? Emotional Differentiation in Major Depressive Disorder". *Psychological Science* 2012. https://doi.org/10.1177/0956797612444903
- [S36] Russell JA. "A circumplex model of affect". *Journal of Personality and Social Psychology* 1980;39(6):1161–1178. https://doi.org/10.1037/h0077714
- [S37] Brackett MA, Bailey CS, Hoffmann JD, Simmons DN. "RULER: A Theory-Driven, Systemic Approach to Social, Emotional, and Academic Learning". *Educational Psychologist* 2019;54(3):144–161. https://doi.org/10.1080/00461520.2019.1614447
- [S38] Bakker D, et al. "Mental Health Smartphone Apps: Review and Evidence-Based Recommendations for Future Developments". *JMIR Mental Health* 2016;3(1):e7. https://doi.org/10.2196/mental.4984
- [S39] Torous J, et al. "The growing field of digital psychiatry". *World Psychiatry* 2021;20(3):318–335. https://doi.org/10.1002/wps.20883

**Platform**
- [S40] "Web Push for Web Apps on iOS and iPadOS", WebKit blog, 2023-02-16, https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/, A
- [S41] "Bug 181849 – 'Add to homescreen' apps don't share storage with Safari", WebKit Bugzilla, status NEW, https://bugs.webkit.org/show_bug.cgi?id=181849, B (tracker resmi, komentar individu)
- [S42] "How to Share Cookie or State Between Progressive Web Application in Standalone Mode and Safari on iOS", Netguru, https://www.netguru.com/blog/how-to-share-session-cookie-or-state-between-pwa-in-standalone-mode-and-safari-on-ios, C (praktisi; tidak saya baca penuh, hanya ringkasan hasil pencarian, **belum terverifikasi** isinya)
- [S43] "Meet Declarative Web Push", WebKit blog, 2025-03-27, https://webkit.org/blog/16535/meet-declarative-web-push/, A
- [S44] "Badging API", MDN, diakses 2026-12-02, https://developer.mozilla.org/en-US/docs/Web/API/Badging_API, A
- [S45] "Push API", MDN, diakses 2026-12-02, https://developer.mozilla.org/en-US/docs/Web/API/Push_API, A
- [S46] "Email Templates", Supabase Docs, diakses 2026-12-02, https://supabase.com/docs/guides/auth/auth-email-templates, A
- [S47] "Push notifications overview", web.dev (Google), diperbarui 2020-11-10, https://web.dev/articles/push-notifications-overview, A (agak lama)
- [S48] "Full Third-Party Cookie Blocking and More", WebKit blog, 2020-03-24, https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/, A (2020; kebijakan bisa berubah)
- [S49] "Updates to Storage Policy", WebKit blog, 2023-08-10, https://webkit.org/blog/14403/updates-to-storage-policy/, A
- [S50] "StorageManager: persist() method", MDN, https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist, A
- [S51] "Storage quotas and eviction criteria", MDN, https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria, A
- [S52] "Passwordless email logins", Supabase Docs, https://supabase.com/docs/guides/auth/auth-email-passwordless, A
- [S53] "Send emails with custom SMTP", Supabase Docs, https://supabase.com/docs/guides/auth/auth-smtp, A
- [S54] "Rate limits", Supabase Docs, https://supabase.com/docs/guides/auth/rate-limits, A
- [S55] "Redirect URLs", Supabase Docs, https://supabase.com/docs/guides/auth/redirect-urls, A
- [S56] "Cron", Supabase Docs, https://supabase.com/docs/guides/cron, A
- [S57] "pg_net: Async Networking", Supabase Docs, https://supabase.com/docs/guides/database/extensions/pg_net, A
- [S58] "Usage & Pricing for Cron Jobs", Vercel Docs, https://vercel.com/docs/cron-jobs/usage-and-pricing, A
- [S59] "Schedules", Vercel Docs, https://vercel.com/docs/schedules, A
- [S60] "Vercel Functions Limits", Vercel Docs, https://vercel.com/docs/functions/limitations, A

**Layanan krisis Indonesia**
- [S61] "Healing 119 – Layanan Hotline Kesehatan Mental dan Bunuh Diri Kementerian Kesehatan", https://www.healing119.id/, A (resmi)
- [S62] "FAQ Layanan Hotline Healing119.id", Kementerian Kesehatan (PDF), https://kesprimkom.kemkes.go.id/assets/uploads/contents/others/FAQ_Cegah_Bunuh_Diri%2C_Dukung_Kesehatan_Jiwa__Kenali_Layanan_Healing119.id.pdf, A
- [S63] "Wamenkes Dante Ajak Masyarakat Kenali Gejala Gangguan Jiwa", kemkes.go.id, 2026-09-04, https://kemkes.go.id/id/wamenkes-dante-ajak-masyarakat-kenali-gejala-gangguan-jiwa, A
- [S64] "Peraturan Menteri Komunikasi dan Informatika Nomor 10 Tahun 2016 tentang Layanan Nomor Tunggal Panggilan Darurat", JDIH Komdigi, https://jdih.komdigi.go.id/produk_hukum/view/id/539/t/peraturan+menteri+komunikasi+dan+informatika+nomor+10+tahun+2016+tanggal+15+juli+2016, A (isi pasal dirangkum dari hasil pencarian, halaman tidak saya baca penuh)
- [S65] "Helplines in Indonesia", Find A Helpline (ThroughLine), https://findahelpline.com/countries/id, B
