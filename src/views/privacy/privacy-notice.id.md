# Pemberitahuan privasi Rasa

Berlaku sejak 2026-12-05. Versi 2026-12-05.

Rasa adalah pencatat suasana hati untuk refleksi diri. Apa yang kamu catat tentang mood bisa menggambarkan kesehatan mentalmu. Karena itu kami memperlakukannya sebagai **data kesehatan** dan hanya mengumpulkan seperlunya.

**Versi singkat**

- Rasa perlu akun: kamu masuk dengan Google, atau dengan email dan kata sandi. Selama kamu tidak menyetujui sinkron, check-in-mu hanya tersimpan di perangkatmu.
- Kalau kamu setuju, kami menyimpan check-in di server agar tersinkron di semua perangkatmu.
- Pengingat milik perangkat. Untuk itu server kami menyimpan langganan push perangkatmu dan jam pengingatnya, tanpa mood atau catatan.
- Tanpa iklan, tanpa analitik, tanpa pelacak. Kami tidak pernah menjual atau membagikan datamu untuk pemasaran.
- Kamu bisa mengekspor semua data atau menghapus akun kapan saja, langsung di Pengaturan.
- Rasa bukan alat medis dan tidak mendiagnosis atau mengobati apa pun.

## Siapa kami

NRZNGR, Indonesia, bertanggung jawab atas datamu (Pengendali Data Pribadi). Kontak untuk urusan privasi: buka issue di **https://github.com/projects-melisa/mood-tracker/issues**. Issue di sana terbuka untuk umum, jadi jangan pernah menulis check-in atau detail kesehatan lain di sana; cukup sebutkan apa yang kamu perlukan dan kami membalas di sana.

## Dua cara memakai Rasa

Kamu perlu masuk untuk memakai Rasa, dengan akun Google atau dengan alamat email dan kata sandi yang kamu buat di Rasa. Rasa tidak mengirim email ke alamat itu. Setelah masuk, kamu memilih salah satu dari dua cara ini.

**Hanya di perangkat ini (akun tanpa sinkron).** Check-in tersimpan di penyimpanan browser di perangkat ini. Kami tidak pernah menerimanya. Kalau data browser dihapus atau perangkat hilang, check-in ikut hilang kecuali sudah kamu ekspor.

**Dengan sinkron.** Setelah kamu setuju di layar persetujuan, check-in disimpan di server kami dan tersinkron ke perangkatmu yang lain.

## Data yang kami simpan dan alasannya

| Data | Untuk apa | Dasar hukum |
|---|---|---|
| Alamat email dan catatan masuk (sesi, waktu masuk). Bila kamu masuk dengan Google: nama dan foto profil yang dikirim Google. Bila kamu memakai kata sandi: hash kata sandi, tidak pernah kata sandinya | Memasukkanmu ke akun dan menjaga keamanannya | Menjalankan layanan yang kamu minta (UU PDP Pasal 20 ayat (2) huruf b; GDPR Pasal 6(1)(b)) |
| Check-in: mood, energi, kata emosi, aktivitas/tag, catatan, dan waktunya. Tag buatanmu | Menyimpan dan menyinkronkan jurnalmu | **Persetujuan eksplisit darimu** (UU PDP Pasal 20 ayat (2) huruf a; GDPR Pasal 6(1)(a) dan 9(2)(a)) |
| Pengaturan pengingat tiap perangkat: jam, zona waktu, "lewati kalau sudah check-in", dan, hanya selama opsi itu aktif, tanggal check-in terakhir (tanpa mood atau isinya) | Mengirim pengingat pada waktu yang tepat | Menjalankan layanan yang kamu minta saat menyalakan pengingat (UU PDP Pasal 20 ayat (2) huruf b) |
| Langganan push untuk tiap perangkat yang pengingatnya kamu aktifkan (alamat web dan kunci dari browser) | Mengantar pengingat | Menjalankan layanan, plus izin notifikasi browsermu |
| Catatan persetujuan (versi yang kamu setujui dan waktunya) | Membuktikan persetujuanmu, sesuai kewajiban hukum | Kewajiban hukum (UU PDP Pasal 24; GDPR Pasal 7(1)) |
| Hitungan percobaan masuk yang gagal, per alamat email dan per alamat IP, yang disimpan hanya sebagai hash berkunci | Mencegah orang menebak kata sandi | Kepentingan yang sah untuk menjaga keamanan layanan (UU PDP Pasal 20 ayat (2) huruf f; GDPR Pasal 6(1)(f)) |
| Log teknis di penyedia hosting (alamat IP, path halaman atau API, jenis browser, waktu) | Keamanan dan memperbaiki galat | Kepentingan yang sah untuk menjaga keamanan layanan (UU PDP Pasal 20 ayat (2) huruf f; GDPR Pasal 6(1)(f)) |

Selain nama dan foto yang dikirim Google saat kamu memilih masuk dengan Google, kami **tidak** mengumpulkan nama, kontak, lokasi, atau pengenal perangkatmu, dan tidak membuat profil tentangmu. Insight dan kartu dukungan saat mood sedang rendah dihitung **di perangkatmu** dan tidak dikirim ke kami.

## Pengingat

Notifikasi pengingat selalu memakai teks umum seperti "Lagi merasa apa?". Notifikasi tidak pernah menampilkan mood atau catatanmu, karena bisa muncul di layar kunci. Pengingat diantar oleh layanan push browsermu (Google, Apple, Mozilla, atau Microsoft, tergantung browser). Layanan itu melihat alamat perangkat dan waktu pengiriman, tetapi isi pesannya terenkripsi.

Pengingat milik perangkat, bukan akun. Saat kamu menyalakannya, perangkat ini mengirim langganan push dan pengaturan pengingatnya ke server kami. Data itu milik perangkat, tidak terhubung ke akun, nama, atau email. Menarik persetujuan sinkron atau keluar dari akun tidak mematikan pengingat; matikan lewat Pengaturan. Menghapus akun, atau keluar sambil menghapus data di perangkat, ikut mematikan pengingat di perangkat itu.

## Pihak yang memproses data untuk kami

| Penyedia | Tugasnya | Lokasi |
|---|---|---|
| Supabase | Database, login, backup | Database di **Singapura**. Log disimpan di Uni Eropa. Dukungan dari Amerika Serikat |
| Vercel | Hosting aplikasi dan layanan pengingat | Berkas aplikasi dari jaringan global Vercel; fungsi pengingat dan akun berjalan di Singapura. Vercel, Inc. berkedudukan di Amerika Serikat |
| Google | Masuk dengan Google, bila kamu memilihnya: Google memastikan siapa kamu lalu mengirim alamat email, nama, dan foto profilmu | Amerika Serikat |

Setiap penyedia hanya boleh memakai datamu untuk menjalankan Rasa atas nama kami, berdasarkan perjanjian pemrosesan data. Sebagian negara tersebut belum ditetapkan memiliki pelindungan data yang setara dengan Indonesia atau Uni Eropa. Untuk transfer itu kami memakai pelindungan kontraktual yang mengikat (UU PDP Pasal 56 ayat (3); Klausul Kontrak Standar UE, GDPR Pasal 46). Dengan menyetujui layar persetujuan, kamu juga menyetujui transfer ini (UU PDP Pasal 56 ayat (4)).

## Berapa lama kami menyimpannya

- **Check-in dan tag:** sampai kamu menghapusnya, menarik persetujuan, atau menghapus akun. Saat kamu menghapus check-in, isinya langsung terhapus. Penanda penghapusan kecil (tanpa isi) yang dipakai untuk sinkron dihapus dalam 30 hari.
- **Akun tidak aktif:** kalau akunmu tidak dipakai masuk atau sinkron selama 24 bulan, kami menghapusnya otomatis beserta semua datanya. Sekali masuk atau sinkron sudah cukup untuk mengulang hitungannya.
- **Hitungan percobaan masuk yang gagal:** paling lama 1 hari.
- **Langganan dan pengaturan pengingat:** sampai kamu mematikan pengingat, menghapus data di perangkat itu, browser melaporkan langganannya kedaluwarsa, pengiriman gagal 5 kali berturut-turut, atau 90 hari tanpa pengiriman berhasil dan tanpa aplikasi dibuka. Catatan pengiriman disimpan 7 hari.
- **Log hosting:** Supabase paling lama 1 hari, Vercel paling lama 1 jam.
- **Backup:** data yang sudah dihapus bisa tersisa di backup database paling lama 7 hari, lalu hilang.
- **Catatan persetujuan:** disimpan selama akunmu ada, termasuk setelah kamu menarik persetujuan, agar kami bisa menunjukkan apa yang kamu setujui dan kapan. Ikut terhapus bersama akunmu.

## Hak-hakmu

Kapan saja kamu bisa:

- **Melihat dan mengunduh datamu.** Pengaturan → Ekspor (JSON atau CSV). Termasuk check-in, pengaturan, dan riwayat persetujuan.
- **Memperbaikinya.** Ubah check-in mana pun. Akun dengan kata sandi bisa mengganti kata sandinya di Pengaturan. Untuk mengganti alamat email, hubungi kami.
- **Menarik persetujuan.** Pengaturan → "Berhenti sinkron dan hapus data mood saya dari server". Rasa tetap jalan di perangkatmu.
- **Menghapus akun.** Pengaturan → Hapus akun. Akun dan semua data terkait dihapus dari server kami, dan data Rasa di perangkat ini dibersihkan.
- **Menghubungi kami** untuk membatasi pemrosesan, menanyakan isi pemberitahuan ini, atau permintaan yang tidak bisa dilakukan di aplikasi. Buka issue di https://github.com/projects-melisa/mood-tracker/issues (terbuka untuk umum: jangan tulis detail kesehatan). Permintaan akses, perbaikan, pembatasan, atau penghentian pemrosesan kami jalankan paling lambat **3 x 24 jam** (tenggat UU PDP), dan permintaan lain kami jawab paling lambat satu bulan.
- **Mengadu** ke otoritas pelindungan data: di Indonesia, lembaga pelindungan data pribadi setelah terbentuk; di Uni Eropa, otoritas di negara tempat tinggalmu.

## Usia

Kamu harus berusia minimal 18 tahun untuk memakai Rasa, karena Rasa perlu akun. Selama kamu tidak menyetujui sinkron, check-in-mu tidak pernah sampai ke kami. Yang sampai hanya data akunmu (lihat tabel di atas), log teknis singkat di penyedia hosting (lihat di atas) saat aplikasi dimuat, dan, kalau kamu menyalakan pengingat, langganan push serta pengaturan pengingat perangkatmu.

## Keamanan

Data dikirim terenkripsi (HTTPS). Aturan akses database membuat setiap akun hanya bisa menjangkau barisnya sendiri. Kunci rahasia hanya ada di server. Kata sandi disimpan sebagai hash scrypt, sehingga kami pun tidak bisa membacanya. Akses tim kami dibatasi dan dilindungi login dua langkah. Bila terjadi kegagalan pelindungan yang mengenai datamu, kami memberitahumu dan lembaga PDP secara tertulis paling lambat 3 x 24 jam (UU PDP Pasal 46), serta otoritas di Uni Eropa dalam 72 jam bila diwajibkan (GDPR Pasal 33).

## Bukan alat medis

Rasa adalah alat refleksi diri. Rasa tidak mendiagnosis, memantau, atau mengobati kondisi apa pun dan bukan pengganti tenaga profesional. Kalau kamu sedang kesulitan atau dalam bahaya, hubungi layanan darurat setempat atau cari layanan bantuan di findahelpline.com.

## Perubahan

Kalau kami mengubah data yang dikumpulkan atau tujuannya, kami memberitahumu di aplikasi **sebelum** perubahan berlaku, dan meminta persetujuan ulang bila perlu.
