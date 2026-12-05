# Rasa privacy notice

Effective 2026-12-05. Version 2026-12-05.

Rasa is a mood tracker for self-reflection. What you log about your mood can say a lot about your mental health, so we treat it as **health data** and keep what we collect to a minimum.

**Short version**

- Rasa needs an account: you sign in with Google, or with an email and a password. Until you agree to sync, your check-ins stay only on your device.
- If you agree, we store your check-ins on our server so they sync across your devices.
- Reminders belong to the device. For them, our server keeps your device's push subscription and reminder times, never moods or notes.
- No ads, no analytics, no trackers, and we never sell or share your data for marketing.
- You can export everything or delete your account at any time, right in Settings.
- Rasa is not a medical device and does not diagnose or treat anything.

## Who we are

NRZNGR, Indonesia, is responsible for your data (the "controller"). Contact for anything about privacy: open an issue at **https://github.com/projects-melisa/mood-tracker/issues**. Issues there are public, so never write your check-ins or other health details in them; say what you need and we will reply there.

## Two ways to use Rasa

You need to sign in to use Rasa, with your Google account or with an email address and a password you create in Rasa. Rasa sends no email to that address. Once signed in, you choose one of these two ways.

**On this device only (account without sync).** Your check-ins live in your browser's storage on this device. We never receive them. If you clear your browser data or lose the device, they are gone unless you exported them.

**With sync.** After you agree on the consent page, your check-ins are stored on our server and synced to your other devices.

## What we store and why

| What | Why | Legal basis |
|---|---|---|
| Your email address and sign-in records (sessions, sign-in times). If you sign in with Google: the name and profile photo Google sends. If you use a password: a hash of it, never the password itself | To sign you in and keep your account secure | Providing the service you asked for (GDPR Art. 6(1)(b); UU PDP Art. 20(2)(b)) |
| Your check-ins: mood, energy, emotion words, activities/tags, notes, and when you logged them. Your custom tags | To keep and sync your journal | **Your explicit consent** (GDPR Art. 6(1)(a) and 9(2)(a); UU PDP Art. 20(2)(a)) |
| Reminder settings for each device: times, time zone, "skip if I already checked in", and, only while that option is on, the date of your last check-in (no mood or content) | To send reminders at the right time | Providing the service you asked for when you turned reminders on (Art. 6(1)(b); UU PDP Art. 20(2)(b)) |
| Push subscription for each device where you turn on reminders (a web address and keys from your browser) | To deliver reminders | Providing the service, and your browser's notification permission |
| Your consent record (which version you agreed to, and when) | To prove that you agreed, as the law requires | Legal obligation (GDPR Art. 7(1); UU PDP Art. 24) |
| Counts of failed sign-in attempts, per email address and per IP address, stored only as keyed hashes | To stop people guessing passwords | Legitimate interest in keeping the service secure (GDPR Art. 6(1)(f); UU PDP Art. 20(2)(f)) |
| Technical logs kept by our hosting providers (IP address, page or API path, browser type, time) | Security and fixing errors | Legitimate interest in keeping the service secure (GDPR Art. 6(1)(f); UU PDP Art. 20(2)(f)) |

Apart from the name and photo Google sends when you choose to sign in with Google, we do **not** collect your name, contacts, location, or device identifiers, and we do not build a profile of you. Insights and the low-mood support card are calculated **on your device**. They are not sent to us.

## Reminders

Reminder notifications always use generic text such as "How are you feeling?". They never show your moods or notes, because notifications can be seen while your phone is locked. Your browser's push service (Google, Apple, Mozilla or Microsoft, depending on your browser) delivers them. That service sees the device address and the time of delivery, but the message content is encrypted.

Reminders belong to the device, not the account. When you turn them on, this device sends its push subscription and reminder settings to our server. They belong to the device and are not linked to an account, name or email. Withdrawing sync consent or signing out does not turn reminders off; turn them off in Settings. Deleting your account, or signing out and clearing the device, also turns that device's reminders off.

## Who processes your data for us

| Provider | What they do | Where |
|---|---|---|
| Supabase | Database, sign-in, backups | Database in **Singapore**. Logs are stored in the EU. Support from the US |
| Vercel | Hosts the app and the reminder service | App files from Vercel's global network; the reminder and account functions run in Singapore. Vercel, Inc. is in the United States |
| Google | Sign-in with Google, if you choose it: Google confirms who you are and sends your email address, name and profile photo | United States |

Each provider may only use your data to run Rasa for us, under a data processing agreement. Some of these countries do not have data protection law that the EU or Indonesia has recognised as equivalent. For those transfers we rely on contractual safeguards, the EU Standard Contractual Clauses (GDPR Art. 46; UU PDP Art. 56(3)). By agreeing on the consent page you also accept these transfers (UU PDP Art. 56(4)).

## How long we keep it

- **Check-ins and tags:** until you delete them, withdraw consent, or delete your account. When you delete a check-in, its content is erased immediately, and a small deletion marker (no content) used for syncing is removed within 30 days.
- **Inactive accounts:** if there has been no sign-in or sync on your account for 24 months, we delete it automatically, with all its data. Signing in or syncing once resets the clock.
- **Failed sign-in counts:** up to 1 day.
- **Reminder subscriptions and settings:** until you turn reminders off, clear the data on that device, the browser reports the subscription as expired, 5 deliveries in a row fail, or 90 days pass with no successful delivery and the app not opened. The delivery log is kept for 7 days.
- **Hosting logs:** Supabase up to 1 day, Vercel up to 1 hour.
- **Backups:** deleted data can remain in database backups for up to 7 days, then disappears.
- **Consent record:** kept while your account exists, including after you withdraw consent, so we can show what you agreed to and when. It is deleted with your account.

## Your rights

You can, at any time:

- **See and download your data.** Settings → Export (JSON or CSV). This includes check-ins, settings and your consent history.
- **Correct it.** Edit any check-in. An account with a password can change it in Settings. To change your email address, contact us.
- **Withdraw consent.** Settings → "Stop syncing and delete my mood data from the server". Rasa keeps working on your device.
- **Delete your account.** Settings → Delete account. This erases your account and everything linked to it from our server and clears Rasa from this device.
- **Ask us** to restrict processing, explain anything in this notice, or handle a request the app can't. Open an issue at https://github.com/projects-melisa/mood-tracker/issues (public: no health details in it). We act on requests to access, correct, restrict or stop processing within **3 x 24 hours** (the Indonesian legal deadline), and answer any other request within one month at the latest.
- **Complain** to a data protection authority: in the EU, the authority where you live; in Indonesia, the personal data protection authority (lembaga PDP) once it is established.

## Age

You must be at least 18 to use Rasa, because Rasa needs an account. Until you agree to sync, none of your check-ins reach us. Only your account details (see the table above), our hosting provider's short-lived technical logs (see above) are created when the app loads, and, if you turn reminders on, your device's push subscription and reminder settings.

## Security

Data travels encrypted (HTTPS). Database access rules allow each account to reach only its own rows. Secret keys stay on the server. Passwords are stored as scrypt hashes, so not even we can read them. Access by our team is limited and protected with two-factor sign-in. If a breach affects your data, we will tell you and the Indonesian data protection authority in writing within 3 x 24 hours (UU PDP Art. 46), and the EU authority within 72 hours where required (GDPR Art. 33).

## Not a medical device

Rasa is a self-reflection tool. It does not diagnose, monitor, or treat any condition and is no substitute for a professional. If you are struggling or in danger, contact local emergency services or find a helpline at findahelpline.com.

## Changes

If we change what we collect or why, we'll tell you in the app **before** the change takes effect and ask for your consent again where needed.
