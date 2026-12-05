import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dir = join(__dirname, "../../../src/views/privacy");
const notice = { en: readFileSync(join(dir, "privacy-notice.en.md"), "utf8"), id: readFileSync(join(dir, "privacy-notice.id.md"), "utf8") };
const lines = (s: string) => s.split("\n");

/** The notice must match what the code does (privacy audit P-1, P-2, P-3, P-5, P-8; decisions D27). */
describe.each(["en", "id"] as const)("privacy notice (%s) matches the behaviour", (lang) => {
  const text = notice[lang];

  it("promises no warning email before an inactive account is deleted (P-1)", () => {
    expect(text).not.toMatch(/we email you|kami mengirim email/);
    expect(text).toMatch(lang === "en" ? /24 months/ : /24 bulan/);
    expect(text).toMatch(lang === "en" ? /we delete it automatically/ : /menghapusnya otomatis/);
    expect(text).toMatch(lang === "en" ? /Signing in or syncing once resets the clock/ : /Sekali masuk atau sinkron sudah cukup/);
  });

  it("states the values that are known: Singapore functions, Free-tier log retention, 7-day backups (P-2)", () => {
    expect(text).toMatch(lang === "en" ? /reminder and account functions run in Singapore/ : /fungsi pengingat dan akun berjalan di Singapura/);
    expect(text).toMatch(lang === "en" ? /Supabase up to 1 day, Vercel up to 1 hour/ : /Supabase paling lama 1 hari, Vercel paling lama 1 jam/);
    expect(text).toMatch(lang === "en" ? /backups for up to 7 days/ : /backup database paling lama 7 hari/);
    expect(text).not.toMatch(/\[1 \/ 7\]|\[1 hour|\[1 jam|\[7\]|and Singapore for|dan Singapura untuk/);
  });

  it("names the controller, the contact, Google as a provider and the effective date, with no placeholder left", () => {
    expect(text).toMatch(lang === "en" ? /Effective 2026-12-05\./ : /Berlaku sejak 2026-12-05\./);
    expect(text).toMatch(/NRZNGR, Indonesia,/);
    expect(text).toContain("https://github.com/projects-melisa/mood-tracker/issues");
    // The contact is a public issue tracker: the notice must warn against posting health details there.
    expect(text).toMatch(lang === "en" ? /never write your check-ins or other health details/ : /jangan pernah menulis check-in atau detail kesehatan/);
    expect(text).toMatch(lang === "en" ? /\| Google \| Sign-in with Google, if you choose it: .* \| United States \|/ : /\| Google \| Masuk dengan Google, bila kamu memilihnya: .* \| Amerika Serikat \|/);
    expect(text.match(/\[[A-Z][A-Z_]*\]/g)).toBeNull();
  });

  it("says reminders belong to the device, not the account, and how they stop (D26)", () => {
    const section = text.split(/^## /m).find((s) => /^(Reminders|Pengingat)\n/.test(s))!;
    expect(section).toMatch(lang === "en" ? /Reminders belong to the device, not the account/ : /Pengingat milik perangkat, bukan akun/);
    expect(section).toMatch(lang === "en" ? /not linked to an account, name or email/ : /tidak terhubung ke akun, nama, atau email/);
    expect(section).toMatch(lang === "en" ? /turn them off in Settings/ : /matikan lewat Pengaturan/);
  });

  it("does not claim nothing at all reaches us before sync is agreed (P-5)", () => {
    const section = text.split(/^## /m).find((s) => /^(Age|Usia)\n/.test(s))!;
    expect(section).not.toMatch(/nothing about you reaches us|tidak ada data tentangmu yang sampai/);
    expect(section).toMatch(lang === "en" ? /none of your check-ins reach us/ : /check-in-mu tidak pernah sampai ke kami/);
    expect(section).toMatch(lang === "en" ? /push subscription and reminder settings/ : /langganan push serta pengaturan pengingat/);
    expect(section).toMatch(lang === "en" ? /your account details/ : /data akunmu/);
    expect(section).toMatch(lang === "en" ? /at least 18 to use Rasa, because Rasa needs an account/ : /minimal 18 tahun untuk memakai Rasa, karena Rasa perlu akun/);
    expect(section).toMatch(lang === "en" ? /short-lived technical logs/ : /log teknis singkat/);
  });

  it("says sign-in is with Google or an email and password, and that no email is sent (D29)", () => {
    const section = text.split(/^## /m).find((s) => /^(Two ways to use Rasa|Dua cara memakai Rasa)\n/.test(s))!;
    expect(section).toContain(lang === "en"
      ? "You need to sign in to use Rasa, with your Google account or with an email address and a password you create in Rasa. Rasa sends no email to that address."
      : "Kamu perlu masuk untuk memakai Rasa, dengan akun Google atau dengan alamat email dan kata sandi yang kamu buat di Rasa. Rasa tidak mengirim email ke alamat itu.");
    expect(section).not.toMatch(/one-time code|kode sekali pakai/);
  });

  it("says up front that Rasa needs an account, and that check-ins stay on the device until sync is agreed (D30)", () => {
    expect(text).toMatch(lang === "en" ? /- Rasa needs an account: .* Until you agree to sync, your check-ins stay only on your device\./
      : /- Rasa perlu akun: .* Selama kamu tidak menyetujui sinkron, check-in-mu hanya tersimpan di perangkatmu\./);
    expect(text).not.toMatch(/without an account|tanpa akun/i);
  });

  it("names what Google sends, that only a password hash is kept, and the failed sign-in counts (D29)", () => {
    expect(text).toMatch(lang === "en" ? /the name and profile photo Google sends/ : /nama dan foto profil yang dikirim Google/);
    expect(text).toMatch(lang === "en" ? /a hash of it, never the password itself/ : /hash kata sandi, tidak pernah kata sandinya/);
    expect(text).toMatch(lang === "en" ? /Counts of failed sign-in attempts, per email address and per IP address, stored only as keyed hashes/
      : /Hitungan percobaan masuk yang gagal, per alamat email dan per alamat IP, yang disimpan hanya sebagai hash berkunci/);
    expect(text).toMatch(lang === "en" ? /\*\*Failed sign-in counts:\*\* up to 1 day\./ : /\*\*Hitungan percobaan masuk yang gagal:\*\* paling lama 1 hari\./);
    expect(text).toMatch(lang === "en" ? /Passwords are stored as scrypt hashes/ : /Kata sandi disimpan sebagai hash scrypt/);
  });

  it("states the same deadlines in both languages (V-3)", () => {
    const section = text.split(/^## /m).find((s) => /^(Your rights|Hak-hakmu)\n/.test(s))!;
    expect(section).toContain(lang === "en"
      ? "We act on requests to access, correct, restrict or stop processing within **3 x 24 hours** (the Indonesian legal deadline), and answer any other request within one month at the latest."
      : "Permintaan akses, perbaikan, pembatasan, atau penghentian pemrosesan kami jalankan paling lambat **3 x 24 jam** (tenggat UU PDP), dan permintaan lain kami jawab paling lambat satu bulan.");
    expect(section).not.toMatch(/We aim to respond/);
  });

  it("names both breach deadlines and both authorities in both languages (V-4)", () => {
    const section = text.split(/^## /m).find((s) => /^(Security|Keamanan)\n/.test(s))!;
    expect(section).toMatch(lang === "en" ? /tell you and the Indonesian data protection authority in writing within 3 x 24 hours \(UU PDP Art\. 46\), and the EU authority within 72 hours where required \(GDPR Art\. 33\)/
      : /memberitahumu dan lembaga PDP secara tertulis paling lambat 3 x 24 jam \(UU PDP Pasal 46\), serta otoritas di Uni Eropa dalam 72 jam bila diwajibkan \(GDPR Pasal 33\)/);
    expect(section).not.toMatch(/dan lembaga bila diwajibkan/);
  });

  it("promises no sign-in email, since Rasa sends none (V-5, D29)", () => {
    expect(text).not.toMatch(/Sends your sign-in emails|Mengirim email untuk masuk|layanan email bawaan|built-in email service/);
    expect(text).not.toMatch(/Unfinished sign-ups|Pendaftaran yang tidak selesai/);
  });

  it("explains how long the consent record is kept (P-8)", () => {
    const section = text.split(/^## /m).find((s) => /^(How long we keep it|Berapa lama kami menyimpannya)\n/.test(s))!;
    expect(section).toMatch(lang === "en" ? /\*\*Consent record:\*\* kept while your account exists, including after you withdraw consent/ : /\*\*Catatan persetujuan:\*\* disimpan selama akunmu ada, termasuk setelah kamu menarik persetujuan/);
    expect(lines(section).filter((l) => l.startsWith("- ")).length).toBe(7);
  });
});
