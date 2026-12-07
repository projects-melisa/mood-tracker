# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two groups of busy adults (18+) in Indonesia:

- **Students and young workers** who are short on time and check in between classes, work and commuting. A check-in has to fit in a few seconds on a phone.
- **People working with a professional** (psychiatrist, psychologist or counsellor) who use Rasa between sessions and bring the PDF report or the printed summary to a session.

The job for both: notice how their mood moves over days and weeks, and what it moves with, without the tracking itself becoming a chore.

## Product Purpose

Rasa is a mood tracker for self-reflection, installed as a PWA. A check-in takes two taps: pick a mood, then Save. Energy, emotion words, activities, a note and a past time are optional. Over time, History and Insights show averages, trends, weekday patterns, activities linked with better or harder days, the most-named emotions and a year in pixels. A printable summary and a PDF report turn a chosen period into something to share.

Success means people keep checking in regularly, and can recognise their own patterns.

## Positioning

What future work must keep:

- **Two-tap check-in.** Mood, then Save. Everything else stays optional and must never be required to save.
- **Research-based emotion words.** The vocabulary follows the circumplex model (energy × pleasantness, four quadrants) and affect labeling; each word has a short definition one tap away. Background and sources: `RESEARCH.md`.
- **The streak is required.** The run of consecutive days with a check-in (`src/stats.ts`, `streak`) is a core feature and stays visible.

## Operating Context

- Used mostly on a phone, often in short gaps of the day, sometimes offline. Installed to the home screen for push reminders (on iOS, push only works for the installed app, iOS 16.4+).
- Reminders arrive as push notifications at times the person chooses, optionally skipped from 12:00 when they already checked in that day. Notification text is always generic and never mentions mood or notes.
- Reminders behave like an installed app's notifications (D31): the app icon, a monochrome badge, the send time, Indonesian, and on Chrome and Edge two buttons, "Check-in sekarang" and "Nanti saja" (closes it, no snooze). When Rasa is open and in front, a reminder appears as a banner inside the app instead of a system alert, with the same generic text; it goes away by itself after 8 seconds unless it is touched, hovered or focused. On Chrome and Edge no system notification shows behind it; elsewhere a silent one is shown and closed at once, because Safari revokes push for pushes that show nothing. Saving a check-in clears reminders still in the tray and the app badge.
- The banner is a check-in of its own (D33): a reminder that asks for a check-in carries the five moods. Picking one opens the next steps inside the banner, one at a time (energy, feelings, activities, a note), each optional, with Save on every step; picking a mood alone never saves, as on Hari ini. While it is being filled in nothing runs out, Escape and swiping do not close it, and its close button says it discards. After saving it says "Tersimpan" with the same kind line as the check-in card, and offers "Butuh bantuan sekarang?" after a hard mood. System notifications cannot hold this (Chrome allows two buttons, iOS none), so it lives in the in-app banner only.
- A check-in reminder tapped in the system tray, or its "Check-in sekarang" button, opens Rasa with that banner already up (D34): the service worker adds `via=notification` to the check-in address, the app removes it before the first render and shows the moods, which stay until answered or closed. On iPhone this is the whole interaction, because iOS shows no buttons on a web app's notifications; on Android and desktop Chrome the notification also keeps its two buttons.
- Signing in is required (D30): Google, or an email and a password kept by Rasa (D29). The first screen for anyone not signed in is the sign-in screen; the help panel and the privacy notice stay reachable from it. After signing in there are still two ways to use it: **on this device only** (data in IndexedDB, nothing sent) or **with sync** (explicit consent, then sync through Supabase in Singapore).
- "Add to home screen" is offered on the sign-in screen too (D35), because a new device starts there. On iPhone it adds a note to sign in from the home-screen app: that app keeps its own storage, so a sign-in made in Safari does not carry over.
- The printable summary, and a PDF report made on the device (Laporan PDF, D32), are the artefacts brought to a professional. The report is a self-record ("catatan mandiri"): a disclaimer on page 1 at body size, no scores, screening labels or diagnostic terms, the 1 to 5 scale read as pleasantness (never as depression or elevation), missing days left empty and never estimated, a count of days at 4 or higher beside every count of days at 2 or lower, and every derived list printed with its fixed rule. Notes go in only when chosen. A name and an "Untuk" name may be typed for one file; they are printed on page 1 only and never stored, synced, put in the file name or the PDF metadata. Nothing is sent anywhere to make it.

## Capabilities and Constraints

- Mood 1–5, energy low/medium/high, 40 emotion words in four quadrants, activity tags (defaults plus custom), free note, past times allowed, future times rejected.
- Insights describe associations in the person's own data, never causes.
- Suggestions after a hard check-in, and a support card after a low stretch (at least 5 check-ins on 4 different days in 14 days with an average mood of 2 or lower). Both are computed on the device.
- **Not a medical device.** Rasa does not diagnose, monitor or treat any condition. "Butuh bantuan sekarang?" is reachable from every screen and links to Healing119 (119 ext. 8), 112 and findahelpline.com.
- **Privacy is a hard constraint.** No ads, analytics or trackers. Sync only after explicit consent, which can be withdrawn. Export (JSON, CSV), import (JSON) and account deletion are self-service.
- Indonesian is the only UI language. Stored data keeps English keys (emotion words, tag ids, `lang`) so exports and sync stay compatible.
- Limits: 20,000 check-ins and 20 MiB per account. Deleted check-ins leave a tombstone for 30 days.
- Stack in place: React 19, Vite, TypeScript, IndexedDB offline-first, Supabase (Auth, Postgres, pg_cron), a Vercel Function (Hono) for push, account deletion and reminders. Sign-in email uses Supabase's built-in email, with no custom SMTP.
- Production: https://rasa-mood-tracker.vercel.app. Not yet tested on physical iOS or Android devices.

## Brand Commitments

- Name: **Rasa**.
- Voice: casual, warm Indonesian addressing the person as **"kamu"** (e.g. "Lagi merasa apa?"). Short sentences, no clinical jargon. This is locked.
- Privacy notice controller: NRZNGR, Indonesia. Contact through the GitHub issue tracker, with a warning not to post health details there.

## Evidence on Hand

- `RESEARCH.md`: comparison with Daylio, How We Feel, Bearable and Apple State of Mind, plus the scientific basis (EMA, affect labeling, circumplex model), with sources.
- `docs/PRIVACY.md`: privacy notice and operator analysis.
- No users yet, and no testimonials, reviews, press, partner clinics or outcome data. Do not invent any.

## Product Principles

1. **Saving is never blocked.** The fastest path is mood, then Save. Nothing new may stand in front of it.
2. **Name the feeling precisely.** Help people move from "bad" to a specific word, with its meaning at hand.
3. **Keep the rhythm.** Reminders and the streak exist to make regular check-ins easy to keep. Habit design stays kind: a missed day is an undyed thread, never a hole or a scolding; the days recorded only grow; a forgotten yesterday can be logged; a hard check-in is acknowledged, not celebrated; nothing loops or nags.
4. **Patterns, not verdicts.** Show what goes together in the person's own data. Never diagnose or claim cause.
5. **Built for a short moment and for a session.** Every screen works one-handed in seconds, and the summary reads well on paper for a professional.

## Accessibility & Inclusion

- Target WCAG 2.2 AA. The unit suite runs axe on every screen and checks contrast, target size (at least 24px), focus order, status messages and reduced motion.
- Mood is never told by colour alone: every mood has a word, and charts have text labels and a data table.
- Light, dark and automatic themes. Offline use after the first visit.
