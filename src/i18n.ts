// UI text. Rasa speaks Indonesian only; `Lang` stays as a data type because stored settings and old exports may say "en".
// Text that would become untrue once the user has an account (PR-10) lives in the `modes` blocks.
import type { AuthErrorCode, AccountErrorCode } from "./lib/auth";
import type { DataErrorCode } from "./lib/data";
import type { PushErrorCode } from "./lib/push";
import type { SyncErrorCode } from "./lib/sync";

export type Lang = "en" | "id";
/** local = nothing leaves this device; account = signed in and the user agreed to sync. */
export type Mode = "local" | "account";

const base = {
  appName: "Rasa", mainNav: "Utama", skipToContent: "Lewati ke konten utama", loading: "Memuat…", close: "Tutup", back: "Kembali", dismiss: "Tutup",
  today: "Hari ini", history: "Riwayat", insights: "Wawasan", settings: "Pengaturan",
  greetMorning: "Selamat pagi", greetMidday: "Selamat siang", greetAfternoon: "Selamat sore", greetEvening: "Selamat malam",
  howFeel: "Bagaimana perasaanmu?",
  awful: "buruk sekali", bad: "kurang baik", okay: "biasa", good: "baik", great: "sangat baik",
  energy: "Energi", energyLow: "Rendah", energyMid: "Sedang", energyHigh: "Tinggi",
  nameIt: "Beri nama perasaanmu", nameItHint: "Menamai perasaan bisa sedikit meredakan intensitasnya.",
  defButton: "Arti {word}", defLabel: "Arti",
  whatDoing: "Lagi ngapain, atau sama siapa?", whatDoingHint: "Opsional. Nanti Wawasan menunjukkan aktivitas mana yang sering muncul di hari yang lebih baik atau lebih berat.", note: "Catatan", notePlaceholder: "Ada yang ingin kamu ingat…",
  when: "Kapan", whenHint: "Sekarang, kecuali kamu memilih waktu yang lebih awal untuk mencatat kejadian yang sudah lewat.", whenNow: "Atur ke sekarang",
  futureError: "Pilih waktu sekarang atau yang sudah lewat, bukan waktu yang akan datang.",
  saveFailed: "Check-in belum tersimpan. Isianmu masih ada, silakan coba lagi.",
  save: "Simpan check-in", saved: "Tersimpan", update: "Simpan perubahan", cancel: "Batal", delete: "Hapus",
  deleteEntryTitle: "Hapus check-in ini?", deleteEntryBody: "Check-in ini akan dihapus dari riwayatmu.",
  more: "Tambah detail", less: "Sembunyikan detail",
  todayEntries: "Check-in hari ini", none: "Belum ada check-in.",
  streak: "hari beruntun", entries: "check-in",
  headDone: "Hari ini sudah tercatat. {n} hari beruntun.", headKeep: "{n} hari beruntun sampai kemarin. Hari ini menyambungnya.",
  headReturn: "Senang kamu kembali. Mulai lagi dari sini.",
  kainTitle: "Kainmu", kainAlt: "Kain {days} hari terakhir, satu benang per hari: {n} hari dengan check-in.",
  kainRecorded: "hari tercatat", kainNext: "{left} hari lagi menuju {goal} hari",
  kainStart: "Setiap hari yang kamu catat menjadi satu benang berwarna. Benang pertamamu menunggu.",
  kainDone: "Benang hari ini sudah masuk. Sampai besok.",
  kainKeep: "Check-in hari ini untuk menyambung jadi {n} hari.",
  kainBack: "Benang polos itu hari tanpa catatan, dan itu tidak apa-apa. Semua benangmu masih utuh, lanjutkan dari hari ini.",
  kainBackYesterday: "Benang polos itu hari tanpa catatan, dan itu tidak apa-apa. Masih ingat kemarin? Kamu bisa mencatatnya sekarang.",
  kainBackfill: "Catat untuk kemarin", kainRemind: "Pasang pengingat",
  checkinFor: "Untuk {when}.",
  rewardFirst: "Benang pertama. Awal yang baik.",
  rewardMilestone: "{n} hari beruntun. Kainmu makin panjang.",
  rewardAgain: "Ditambahkan ke benang hari ini.",
  rewardPast: "Benang hari itu sudah tersambung.",
  rewardPool: ["Satu benang lagi di kainmu.", "Hari ini sudah tercatat.", "Kamu menyempatkan diri hari ini.", "Pelan-pelan, polamu mulai terlihat."],
  rewardHard: ["Hari berat juga layak dicatat.", "Terima kasih sudah jujur pada dirimu.", "Mencatatnya sudah satu langkah merawat diri."],
  growTitle: "Wawasanmu sedang tumbuh", growBody: "Pola per hari dan aktivitas mulai terbaca setelah {goal} hari dengan check-in.",
  growProgress: "{n} dari {goal} hari",
  checkinOne: "1 check-in", checkinMany: "{n} check-in",
  prevMonth: "Bulan sebelumnya", nextMonth: "Bulan berikutnya",
  calendarHint: "Tanggal berwarna punya check-in. Ketuk untuk melihat isinya.",
  noData: "Belum ada data. Check-in beberapa kali dan polanya akan muncul.",
  avg7: "Rata-rata 7 hari", avg30: "Rata-rata 30 hari", trend: "Suasana hati 30 hari terakhir",
  trendAlt: "Grafik garis rata-rata suasana hatimu per hari selama 30 hari terakhir",
  chartValues: "Tampilkan nilainya dalam tabel", colDate: "Tanggal", colMood: "Rata-rata suasana hati",
  weekdayBar: "{day}: rata-rata {avg}, {count}",
  byWeekday: "Per hari dalam seminggu", lifts: "Terkait hari yang lebih baik", drags: "Terkait hari yang lebih berat",
  topEmotions: "Perasaan yang paling sering kamu sebut", quadrants: "Sebaran perasaanmu",
  quad: {
    yellow: "Energi tinggi, menyenangkan", green: "Energi rendah, menyenangkan", red: "Energi tinggi, tidak menyenangkan", blue: "Energi rendah, tidak menyenangkan",
  },
  minData: "Butuh minimal 3 hari dengan aktivitas ini dan 3 hari tanpanya.",
  correlationNote: "Ini keterkaitan dalam datamu sendiri, bukan sebab-akibat.",

  reminders: "Pengingat", remindersHint: "Notifikasi lembut pada jam yang kamu pilih, di perangkat ini.",
  enable: "Nyalakan pengingat", disable: "Matikan", test: "Kirim uji coba", addTime: "Tambah jam",
  skipIfLogged: "Lewati pengingat mulai pukul 12.00 kalau aku sudah check-in hari ini",
  pushUnsupported: "Browser ini tidak bisa menerima notifikasi push.",
  pushIosInstall: "Di iPhone dan iPad, tambahkan Rasa ke Layar Utama dulu, lalu buka dari sana untuk menyalakan pengingat.",
  pushDenied: "Notifikasi diblokir. Izinkan lewat pengaturan browser atau sistem.",
  pushOn: "Pengingat aktif di perangkat ini. Notifikasi konfirmasi sedang dikirim.",
  pushTestSent: "Uji coba terkirim. Notifikasinya muncul dalam beberapa detik. Kalau Rasa sedang di depan, munculnya di atas layar ini.",
  pushTroubleshoot: "Tidak muncul? Cek izin notifikasi untuk browser ini di pengaturan HP atau komputer, dan matikan mode Fokus atau Jangan Ganggu.",
  // A reminder that arrives while Rasa is open shows as a banner at the top (src/views/PushBanner.tsx). The two action words are
  // mirrored in public/sw.js for the system notification's buttons; a test keeps them equal.
  pushBannerLabel: "Notifikasi", pushBannerNow: "sekarang", pushBannerOpen: "Buka check-in.", pushBannerClose: "Tutup notifikasi",
  pushBannerSr: "Notifikasi dari Rasa: {title} {body}",
  pushActionCheckin: "Check-in sekarang", pushActionLater: "Nanti saja",
  pushErr: {
    denied: "Notifikasi diblokir. Izinkan lewat pengaturan browser atau sistem.",
    endpoint_not_allowed: "Layanan notifikasi browser ini belum didukung.",
    subscription_limit: "Server pengingat sedang penuh. Coba lagi nanti.",
    rate_limited: "Terlalu sering mencoba. Tunggu semenit lalu coba lagi.",
    offline: "Kamu sedang offline. Sambungkan ke internet lalu coba lagi.",
    server: "Server pengingat tidak bisa dihubungi.",
  } satisfies Record<PushErrorCode, string>,
  install: "Pasang aplikasi", installHint: "Tambahkan Rasa ke Layar Utama agar bisa dibuka sekali ketuk, dipakai offline, dan menerima pengingat.",
  installIos: "Di Safari, ketuk Bagikan, lalu \"Tambahkan ke Layar Utama\".",
  installed: "Terpasang",
  installTitle: "Tambahkan Rasa ke Layar Utama", installBody: "Buka sekali ketuk, tetap jalan tanpa internet, dan terima pengingat check-in.",
  installStepShare: "Ketuk Bagikan di bilah Safari", installStepAdd: "Pilih \"Tambahkan ke Layar Utama\"",
  tags: "Aktivitas", addTag: "Tambah aktivitas", tagName: "Nama", tagPlaceholder: "🎸 gitar", remove: "Hapus",
  data: "Datamu",
  exportJson: "Ekspor JSON", exportCsv: "Ekspor CSV", importJson: "Impor JSON",
  importDone: "Diimpor {imported}, dilewati {skipped}.", importTags: "Aktivitas baru ditambahkan: {n}.",
  dataErr: {
    invalid_file: "Berkas itu bukan ekspor Rasa.",
    storage_full: "Penyimpanan di perangkat ini penuh.",
    foreign_data: "Data itu milik akun lain.",
  } satisfies Record<DataErrorCode, string>,
  typeToConfirm: "Ketik {word} untuk mengonfirmasi", deleteWord: "HAPUS",
  theme: "Tema", themeAuto: "Otomatis", themeLight: "Terang", themeDark: "Gelap",

  supportTitle: "Belakangan ini terasa berat",
  supportBody: "Check-in terakhirmu kebanyakan rendah. Bicara dengan orang yang kamu percaya bisa membantu, dan dukungan gratis tersedia sekarang juga.",
  supportLink: "Cari bantuan sekarang",
  about: "Rasa adalah alat refleksi diri, bukan alat medis. Rasa tidak mendiagnosis atau mengobati kondisi apa pun.",
  edit: "Ubah", moodCount: "check-in", days: "hari",
  pendingSync: "{count} menunggu disinkronkan", offlineSr: "Offline",

  helpNow: "Butuh bantuan sekarang?", helpTitle: "Butuh bantuan sekarang?",
  helpIntro: "Kamu tidak harus melewati ini sendirian. Layanan berikut gratis dan bisa dihubungi sekarang.",
  helpHealingName: "Healing119 (Kementerian Kesehatan)",
  helpHealingBody: "Dukungan psikologis awal yang gratis, 24 jam sehari. Kadang perlu antre menunggu saluran kosong. Tanpa pendaftaran.",
  helpHealingCall: "Telepon 119 ext. 8", helpHealingHint: "Tekan 119, lalu pilih ekstensi 8.",
  helpWhatsapp: "Chat lewat WhatsApp di healing119.id",
  help112Name: "112, darurat", help112Body: "Kalau kamu atau orang lain dalam bahaya saat ini, telepon 112, nomor darurat Indonesia.",
  help112Call: "Telepon 112",
  helpAbroad: "Tidak di Indonesia? Cari layanan bantuan terdekat",
  helpNote: "Rasa bukan layanan krisis. Tidak ada catatanmu yang terkirim ke mana pun saat kamu membuka panel ini.",

  tipsTitle: "Coba satu hal kecil",
  tipsIntro: "Ide yang banyak orang anggap berguna. Ambil yang cocok, lewati yang tidak.",
  tipsDismiss: "Tutup saran",
  tipsMore: "Kalau rasanya terlalu berat, kamu bisa mendapat dukungan sekarang juga.",
  tips: {
    red: [
      { title: "Perlambat napasmu", body: "Tarik napas lewat hidung selama 4 hitungan, lalu embuskan pelan selama 6 hitungan. Ulangi beberapa kali." },
      { title: "Perhatikan sekitarmu", body: "Lihat sekeliling: sebut 5 hal yang kamu lihat, 4 yang bisa kamu sentuh, dan 3 yang kamu dengar." },
      { title: "Tuangkan ke tulisan", body: "Tulis apa yang ada di pikiranmu, boleh berupa daftar kasar. Tidak harus runtut." },
    ],
    blue: [
      { title: "Lakukan satu hal kecil", body: "Minum segelas air, buka jendela, atau cuci muka. Langkah kecil tetap berarti." },
      { title: "Bergerak sedikit", body: "Jalan kaki sebentar atau peregangan ringan sudah cukup. Tidak perlu olahraga berat." },
      { title: "Hubungi seseorang", body: "Kirim pesan ke orang yang kamu percaya, sekadar menyapa pun boleh." },
    ],
  },

  summaryOpen: "Cetak atau bagikan ringkasan", summaryTitle: "Ringkasan",
  summaryIntro: "Ringkasan satu halaman untuk suatu periode, untuk dirimu sendiri atau untuk ditunjukkan ke orang yang kamu pilih, misalnya dokter atau konselor.",
  range7: "7 hari terakhir", range30: "30 hari terakhir", rangeCustom: "Pilih tanggal", rangeFrom: "Dari", rangeTo: "Sampai",
  rangeInvalid: "Tanggal mulai harus sama dengan atau sebelum tanggal akhir.",
  includeNotes: "Sertakan catatanku", includeNotesHint: "Tidak disertakan kecuali kamu mencentang ini. Catatan bisa bersifat pribadi.",
  printSummary: "Cetak atau simpan sebagai PDF",
  summaryPeriod: "{from} sampai {to}",
  summaryCheckins: "Check-in", summaryDays: "Hari dengan check-in", summaryAverage: "Rata-rata suasana hati",
  summaryOutOf: "dari {n}", summaryTopEmotions: "Perasaan yang paling sering disebut", summaryTopTags: "Aktivitas yang paling sering",
  summaryQuadrants: "Sebaran perasaan", summaryDaily: "Hari demi hari", summaryNone: "Tidak ada check-in pada periode ini.",
  summaryColMood: "Suasana hati", summaryColCount: "Jumlah",
  summaryNotes: "Catatan", summaryFooter: "Dibuat dengan Rasa pada {date}. Ringkasan refleksi diri, bukan rekam medis atau penilaian.",

  privacyLink: "Pemberitahuan privasi", privacyTitle: "Pemberitahuan privasi", privacyOffline: "Halaman ini bagian dari aplikasi, jadi bisa dibaca saat offline.",
  accountTitle: "Akun",
  signInEyebrow: "Selamat datang di Rasa", signInTitle: "Masuk untuk mulai mencatat",
  signInLead: "Rasa perlu akun. Setelah masuk, kamu yang memutuskan apakah check-in disinkronkan ke akunmu atau tetap di perangkat ini saja.",
  signInLocalNote: "Ada {count} di perangkat ini. Semuanya tetap di sini. Setelah masuk, kamu bisa memilih menyimpannya ke akunmu.",
  accountUnconfigured: "Masuk belum tersedia di versi Rasa ini. Check-in-mu tetap di perangkat ini.",
  emailLabel: "Alamat email", sendCode: "Kirim kode", sendingCode: "Mengirim…",
  codeSent: "Kami mengirim email masuk ke {email}. Buka tautan di email itu, atau masukkan kode {n} digit di bawah bila email itu memuatnya.",
  codeLabel: "Kode {n} digit", signIn: "Masuk", signingIn: "Sedang masuk…", resendCode: "Kirim kode baru", otherEmail: "Pakai email lain",
  loginEmailNote: "Emailmu hanya dipakai sebagai nama untuk masuk. Rasa tidak mengirim email ke alamat itu.",
  passwordLabel: "Kata sandi", showPassword: "Tampilkan", passwordRule: "Minimal {n} karakter.",
  createAccount: "Buat akun", creatingAccount: "Membuat akun…",
  toRegister: "Belum punya akun? Buat akun", toSignIn: "Sudah punya akun? Masuk",
  registerNote: "Rasa belum mengirim email, jadi kata sandi yang terlupa belum bisa diatur ulang. Simpan di pengelola kata sandimu.",
  changePassword: "Ganti kata sandi", currentPasswordLabel: "Kata sandi sekarang", newPasswordLabel: "Kata sandi baru",
  savePassword: "Simpan kata sandi", savingPassword: "Menyimpan…",
  passwordChanged: "Kata sandi sudah diganti. Perangkat lain yang masuk dengan akun ini sudah dikeluarkan.",
  signInGoogle: "Masuk dengan Google", signingInGoogle: "Membuka Google…", signInEmailInstead: "Masuk dengan email",
  loginGoogleNote: "Dari Google, Rasa menerima nama, alamat email, dan foto profilmu, dan hanya memakainya untuk memasukkanmu ke akun.",
  authErr: {
    invalid_email: "Alamat email itu sepertinya belum benar.",
    rate_limited: "Terlalu sering mencoba. Tunggu beberapa menit lalu coba lagi.",
    invalid_code: "Kodenya belum benar. Periksa lalu coba lagi.",
    expired: "Kode itu salah atau sudah kedaluwarsa. Periksa lagi, atau minta kode baru.",
    offline: "Kamu sedang offline. Sambungkan ke internet untuk masuk.",
    unconfigured: "Masuk belum tersedia di versi Rasa ini.",
    provider_disabled: "Masuk dengan Google belum tersedia. Untuk sementara, masuk dengan email.",
    invalid_credentials: "Email atau kata sandinya belum cocok.",
    email_taken: "Email itu sudah punya akun. Masuk dengan kata sandinya.",
    weak_password: "Kata sandi minimal 8 karakter.",
    wrong_password: "Kata sandi yang sekarang belum benar.",
    unknown: "Ada yang tidak beres. Coba lagi.",
  } satisfies Record<AuthErrorCode, string>,
  accountErr: {
    offline: "Kamu sedang offline. Sambungkan ke internet lalu coba lagi.",
    pending_changes: "Sebagian check-in belum tersimpan di server.",
    age_not_confirmed: "Konfirmasi usiamu dulu untuk melanjutkan.",
    server: "Ada gangguan di sisi kami. Coba lagi.",
    delete_incomplete: "Kami belum berhasil menghapus akunmu sampai tuntas. Tidak ada yang terhapus setengah-setengah, jadi aman untuk dicoba lagi.",
  } satisfies Record<AccountErrorCode, string>,

  consentTitle: "Sinkronkan check-in-mu?",
  consentOutdated: "Pemberitahuan privasi kami berubah sejak terakhir kamu setuju. Baca dulu, lalu setuju lagi agar sinkron tetap berjalan.",
  consentIntro: "Rasa bisa menyimpan check-in-mu di server kami supaya aman dan tersedia di semua perangkatmu. Mood dan catatanmu termasuk data kesehatan, jadi kami perlu izin eksplisit darimu.",
  consentWhatLabel: "Apa", consentWhat: "mood, energi, kata emosi, aktivitas, dan catatan, beserta waktunya.",
  consentWhyLabel: "Untuk apa", consentWhy: "hanya untuk menyimpan dan menyinkronkan jurnalmu. Tanpa iklan, tanpa analitik, tidak pernah dijual.",
  consentWhereLabel: "Di mana", consentWhere: "server Supabase di Singapura, dengan penyedia layanan di Amerika Serikat dan Uni Eropa. Lihat pemberitahuan privasi.",
  consentHowLongLabel: "Berapa lama", consentHowLong: "sampai kamu menghapusnya, menarik persetujuan, atau menghapus akun.",
  consentControlLabel: "Kendalimu", consentControl: "ekspor atau hapus semuanya kapan saja di Pengaturan. Menarik persetujuan menghapus data mood dari server; Rasa tetap jalan di perangkat ini.",
  consentNotMedical: "Rasa bukan alat medis.",
  consentAge: "Saya berusia 18 tahun atau lebih.",
  consentAgree: "Saya setuju Rasa menyimpan dan menyinkronkan check-in mood saya, yang merupakan data kesehatan, seperti dijelaskan di atas dan di {link}.",
  consentAccept: "Setuju dan sinkronkan", consentSaving: "Menyimpan…", consentDecline: "Simpan di perangkat ini saja",

  uploadTitle: "Unggah {count} dari perangkat ini ke akunmu?",
  uploadBody: "Check-in itu akan disimpan di server kami dan disinkronkan ke perangkatmu yang lain, bersama aktivitas dan jam pengingat di perangkat ini. Tidak ada yang diunggah sebelum kamu setuju.",
  upload: "Unggah", notNow: "Nanti saja", dontUpload: "Jangan unggah",
  discardTitle: "Hapus check-in di perangkat ini saja?",
  discardBody: "Check-in itu tidak akan diunggah, dan perangkat ini hanya menampilkan isi akunmu. Aktivitas dan jam pengingat di perangkat ini ikut dibuang. Ekspor salinannya dulu kalau mungkin kamu masih butuh.",
  discardConfirm: "Hapus dari perangkat ini", exportCopy: "Ekspor salinan dulu",
  foreignTitle: "Perangkat ini berisi check-in milik akun lain",
  foreignBody: "Datanya tetap terpisah: tidak ada yang digabung atau diunggah, dan aktivitas serta jam pengingat akun itu tidak ikut terbawa. Ekspor salinan, lalu hapus dari perangkat ini untuk melanjutkan dengan akun ini.",
  localDataNote: "{count} di perangkat ini belum diunggah.", handleLocalData: "Pilih tindakan",

  signedInAs: "Masuk sebagai {email}",
  syncIdle: "Sudah terbaru", syncSyncing: "Menyinkronkan…", syncOffline: "Offline. Akan disinkronkan saat kamu kembali online.", syncDisabled: "Sinkron mati.",
  syncPaused: "Sinkron dijeda.", syncError: "Masalah sinkron",
  syncOffNoConsent: "Sinkron mati, jadi check-in-mu tetap di perangkat ini.",
  lastSynced: "Terakhir sinkron {time}", syncNow: "Sinkronkan sekarang", turnOnSync: "Nyalakan sinkron",
  syncErr: {
    consent_required: "Sinkron berhenti karena persetujuanmu belum ada atau sudah usang.",
    auth_expired: "Sesimu berakhir. Keluar lalu masuk lagi.",
    server: "Server tidak merespons. Rasa akan terus mencoba.",
    quota: "Sinkron belum bisa dilanjutkan: ruang di perangkat ini habis, atau batas penyimpanan atau laju tercapai. Kosongkan ruang atau coba lagi nanti.",
  } satisfies Record<SyncErrorCode, string>,
  pauseSync: "Jeda sinkron", resumeSync: "Lanjutkan sinkron",
  pauseHint: "Selama dijeda, tidak ada yang diunggah atau diunduh. Datamu tetap di tempatnya.",
  signOut: "Keluar", signOutTitle: "Keluar dari Rasa?",
  signOutBody: "Rasa akan kembali ke layar masuk. Kamu bisa masuk lagi kapan saja.",
  wipeOnSignOut: "Hapus juga data Rasa di perangkat ini", wipeOnSignOutHint: "Disarankan di perangkat bersama atau pinjaman.",
  pendingTitle: "Sebagian check-in belum tersimpan",
  pendingBody: "{count} belum sampai ke server. Menghapus data perangkat ini akan menghilangkannya.",
  exportFirst: "Ekspor dulu", signOutAnyway: "Tetap keluar",
  withdraw: "Berhenti sinkron dan hapus data mood saya dari server",
  withdrawTitle: "Berhenti sinkron dan hapus data mood dari server?",
  withdrawBody: "Check-in, aktivitas buatanmu, dan catatanmu akan dihapus dari server kami sekarang. Semuanya tetap ada di perangkat ini. Akunmu tetap ada. Pengingat dimatikan sampai kamu setuju lagi.",
  withdrawConfirm: "Berhenti dan hapus",
  deleteAccount: "Hapus akun", deleteAccountTitle: "Hapus akun Rasa?",
  deleteAccountBody: "Akun, semua check-in, pengaturan, dan pengingatmu akan dihapus permanen dari server kami, dan data Rasa di perangkat ini dibersihkan. Salinan di cadangan server ikut hilang dalam 7 hari. Ekspor dulu kalau ingin menyimpan salinan.",
  changeEmail: "Ganti email", newEmailLabel: "Alamat email baru", sendConfirmation: "Kirim konfirmasi",
  changeEmailNote: "Kami akan mengirim tautan konfirmasi ke alamat emailmu yang sekarang dan ke alamat yang baru. Buka kedua tautan itu agar perubahan selesai.",
  emailChangeSent: "Cek kedua kotak masuk, email lama dan email baru, lalu buka tautan di masing-masing.",
  authLinkEmailChanged: "Alamat emailmu sudah diganti.",
  authLinkError: "Tautan masuk itu tidak berfungsi. Mungkin sudah kedaluwarsa atau sudah dipakai. Minta kode baru.",
  dbUpgradeNeeded: "Rasa terbuka di tab lain dan perlu diperbarui. Tutup tab Rasa yang lain, lalu muat ulang halaman ini.",
  dbError: "Tidak bisa membaca data di perangkat ini. Muat ulang halaman, atau kosongkan ruang penyimpanan.",
  reload: "Muat ulang",
  working: "Memproses…",
};

const modes = {
  local: {
    dataHint: "Check-in hanya disimpan di perangkat ini. Ekspor untuk cadangan.",
    offline: "Kamu sedang offline. Check-in tetap tersimpan di perangkat ini.",
    deleteAll: "Hapus semua data",
    wipeTitle: "Hapus semua data di perangkat ini?",
    wipeBody: "Semua check-in yang tersimpan di perangkat ini akan terhapus. Ini tidak bisa dibatalkan.",
  },
  account: {
    dataHint: "Check-in disimpan di perangkat ini dan, selama sinkron aktif, di akunmu. Ekspor untuk cadangan.",
    offline: "Kamu sedang offline. Check-in tetap tersimpan di perangkat ini dan akan disinkronkan saat kamu kembali online.",
    deleteAll: "Hapus data di perangkat ini",
    wipeTitle: "Hapus data di perangkat ini?",
    wipeBody: "Check-in yang tersimpan di perangkat ini akan dihapus. Check-in yang sudah tersimpan di akunmu tetap ada. Untuk menghapusnya juga, pakai \"Berhenti sinkron dan hapus data mood saya dari server\".",
  },
};

type EmotionDefs = Record<string, string>;
/** One or two sentences per emotion word, keyed by the English word that EMOTIONS stores. */
export const EMOTION_DEFS: EmotionDefs = {
  excited: "Antusias dan tidak sabar menantikan sesuatu.",
  joyful: "Perasaan bahagia yang ringan dan cerah.",
  proud: "Puas dengan sesuatu yang kamu atau orang dekatmu capai.",
  inspired: "Tergerak untuk mencipta, mencoba, atau mengejar sesuatu.",
  energized: "Penuh tenaga dan siap bergerak.",
  hopeful: "Yakin bahwa keadaan bisa berakhir baik.",
  playful: "Riang dan siap bersenang-senang.",
  confident: "Percaya pada kemampuanmu menghadapi apa yang datang.",
  motivated: "Terdorong untuk menyelesaikan sesuatu.",
  amused: "Merasa terhibur; ada hal yang membuatmu tersenyum atau tertawa.",
  calm: "Mantap dan stabil, tidak bergejolak.",
  content: "Merasa cukup dan puas dengan keadaan sekarang.",
  relaxed: "Lepas dan nyaman, nyaris tanpa ketegangan.",
  grateful: "Berterima kasih atas sesuatu atau seseorang.",
  peaceful: "Hening di dalam, tanpa kekhawatiran.",
  relieved: "Ketegangan mereda setelah sesuatu yang menekan.",
  safe: "Terlindungi dan bebas dari ancaman.",
  loved: "Merasa disayangi dan dihargai orang lain.",
  cozy: "Hangat, nyaman, dan betah.",
  satisfied: "Senang karena kebutuhan atau tujuanmu tercapai.",
  anxious: "Gelisah memikirkan apa yang mungkin terjadi, sering disertai pikiran yang berpacu atau tubuh yang tegang.",
  stressed: "Tertekan karena tuntutan terasa lebih banyak daripada yang bisa kamu tangani.",
  angry: "Rasa tidak senang yang kuat, sering karena sesuatu terasa tidak adil atau menyakitkan.",
  frustrated: "Terhalang atau jengkel karena sesuatu tidak berjalan sesuai harapan.",
  overwhelmed: "Terlalu banyak hal sekaligus untuk dicerna atau ditangani.",
  irritated: "Agak jengkel atau mudah tersulut.",
  nervous: "Deg-degan sebelum sesuatu yang penting.",
  worried: "Pikiranmu terus kembali ke sesuatu yang bisa saja berjalan buruk.",
  jealous: "Tidak tenang melihat apa yang dimiliki atau didapat orang lain.",
  restless: "Sulit tenang; ingin bergerak atau mengubah sesuatu.",
  sad: "Hati terasa berat, sering setelah kehilangan atau kekecewaan.",
  tired: "Kurang tenaga, di tubuh maupun pikiran.",
  lonely: "Merindukan kedekatan dengan orang lain.",
  bored: "Tidak tertarik; tidak ada yang terasa menarik.",
  disappointed: "Merasa dikecewakan karena kenyataan tak sesuai harapan.",
  drained: "Terkuras habis, hampir tak ada tenaga tersisa untuk diberikan.",
  hopeless: "Merasa keadaan tidak akan membaik.",
  numb: "Merasakan sedikit atau tidak merasakan apa-apa; datar atau terputus.",
  guilty: "Terganggu oleh sesuatu yang kamu rasa sudah atau belum kamu lakukan.",
  down: "Suasana hati sedang rendah, terasa datar atau berat.",
};

const EMOTION_ID: Record<string, string> = {
  excited: "bersemangat", joyful: "gembira", proud: "bangga", inspired: "terinspirasi", energized: "berenergi",
  hopeful: "penuh harap", playful: "ceria", confident: "percaya diri", motivated: "termotivasi", amused: "terhibur",
  calm: "tenang", content: "puas", relaxed: "santai", grateful: "bersyukur", peaceful: "damai", relieved: "lega",
  safe: "aman", loved: "dicintai", cozy: "nyaman", satisfied: "senang hati",
  anxious: "cemas", stressed: "stres", angry: "marah", frustrated: "frustrasi", overwhelmed: "kewalahan",
  irritated: "kesal", nervous: "gugup", worried: "khawatir", jealous: "cemburu", restless: "gelisah",
  sad: "sedih", tired: "lelah", lonely: "kesepian", bored: "bosan", disappointed: "kecewa", drained: "terkuras",
  hopeless: "putus asa", numb: "hampa", guilty: "bersalah", down: "murung",
  "slept well": "tidur nyenyak", "slept badly": "tidur tak nyenyak", exercise: "olahraga", outdoors: "di luar ruangan",
  "ate well": "makan sehat", sick: "sakit", work: "kerja", study: "belajar", chores: "pekerjaan rumah",
  family: "keluarga", friends: "teman", partner: "pasangan", "time alone": "waktu sendiri", hobby: "hobi",
  music: "musik", reading: "membaca", gaming: "main game", "social media": "media sosial", caffeine: "kafein",
  alcohol: "alkohol", meditation: "meditasi", prayer: "ibadah",
};

export type Strings = typeof base & typeof modes.local;

/** Locale for dates, times and numbers. */
export const LOCALE = "id-ID";

/** The catalogue with the mode-dependent text resolved for `mode`. */
export const stringsFor = (mode: Mode): Strings => ({ ...base, ...modes[mode] });

/** Local-mode catalogue, the default before anything is known about the account. */
export const STRINGS: Strings = stringsFor("local");

/** Fills `{name}` placeholders. Unknown placeholders stay as they are. */
export const tpl = (s: string, vars: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));

/** "1 check-in" / "5 check-in". */
export const countCheckins = (t: Strings, n: number) => (n === 1 ? t.checkinOne : tpl(t.checkinMany, { n }));

/** Translates an emotion or default activity word (stored in English); custom words pass through. */
export const word = (w: string) => EMOTION_ID[w] ?? w;

/** First letter upper case, the rest as written ("buruk sekali" -> "Buruk sekali"). */
export const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase(LOCALE) + s.slice(1);
