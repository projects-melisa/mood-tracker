import { useEffect, useMemo, useRef, useState } from "react";
import { LOCALE, tpl } from "../i18n";
import type { Entry } from "../lib/db";
import { dayKey } from "../lib/db";
import { pushState } from "../lib/push";
import { moodOf } from "../moods";
import { stats } from "../stats";
import { useStore } from "../store";

/** How many days the cloth shows: four weeks, oldest on the left, today on the right. */
export const KAIN_DAYS = 28;
/** Streak lengths worth a word. The next one is shown as a goal; reaching one changes the message after saving. */
export const MILESTONES = [3, 7, 14, 21, 30, 50, 100, 200, 365];
export const nextMilestone = (n: number) => MILESTONES.find((m) => m > n) ?? Math.ceil((n + 1) / 100) * 100;

const noonDaysAgo = (n: number) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, 12); };

/** Yesterday evening, for a check-in someone forgot to make: the person can still change the time before saving. */
export const yesterdayEvening = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 20).getTime(); };

/**
 * "Kainmu": the last four weeks as a strip of woven threads, one per day in the colour of that day's mood. A day without a check-in
 * is a plain, undyed thread, never a gap or a mark. The streak, the number of days recorded (which never goes down) and one
 * sentence that fits where the person is now sit under it. The cloth is one image for a screen reader; the calendar in History
 * holds the same days one by one.
 */
export default function Kain({ entries }: { entries: Entry[] }) {
  const { t, go } = useStore();
  const s = useMemo(() => stats(entries), [entries]);
  const today = dayKey(Date.now());
  const yesterday = dayKey(noonDaysAgo(1));
  const doneToday = s.days.has(today);
  const recorded = s.days.size;
  const first = entries.length ? dayKey(Math.min(...entries.map((e) => e.ts))) : null;
  const canBackfill = first !== null && first < yesterday && !s.days.has(yesterday);

  // The thread for today is woven in when it appears while the screen is open (after saving), not on every visit.
  const wasDone = useRef(doneToday);
  const [justWoven, setJustWoven] = useState(false);
  useEffect(() => {
    if (doneToday && !wasDone.current) setJustWoven(true);
    wasDone.current = doneToday;
  }, [doneToday]);

  // A reminder is the cue that keeps the rhythm; offered only where this device could have one and does not.
  const [remindable, setRemindable] = useState(false);
  useEffect(() => {
    let live = true;
    pushState().then((p) => { if (live) setRemindable(p === "off"); }).catch(() => undefined);
    return () => { live = false; };
  }, []);

  const threads = Array.from({ length: KAIN_DAYS }, (_, i) => {
    const date = noonDaysAgo(KAIN_DAYS - 1 - i);
    const k = dayKey(date);
    const day = s.days.get(k);
    return { k, color: day ? moodOf(day.avg).color : null };
  });
  const filled = threads.filter((x) => x.color).length;
  const startLabel = noonDaysAgo(KAIN_DAYS - 1).toLocaleDateString(LOCALE, { day: "numeric", month: "short" });

  const goal = nextMilestone(s.streak);
  const message = recorded === 0 ? t.kainStart
    : doneToday ? t.kainDone
    : s.streak > 0 ? tpl(t.kainKeep, { n: s.streak + 1 })
    : canBackfill ? t.kainBackYesterday : t.kainBack;

  return (
    <section className="card kain" aria-labelledby="kain-title">
      <div className="kain-head">
        <h2 id="kain-title">{t.kainTitle}</h2>
        {s.streak > 0 && <p className="kain-goal">{tpl(t.kainNext, { left: goal - s.streak, goal })}</p>}
      </div>

      <div className="kain-cloth" role="img" aria-label={tpl(t.kainAlt, { n: filled, days: KAIN_DAYS })}>
        {threads.map((x) => (
          <span key={x.k}
            className={`thread${x.color ? " filled" : x.k === today ? " open" : " plain"}${x.k === today && justWoven ? " just" : ""}`}
            style={x.color ? { ["--c" as string]: x.color } : undefined} />
        ))}
      </div>
      <div className="kain-ends" aria-hidden="true"><span>{startLabel}</span><span>{t.today}</span></div>

      {/* The streak leads while it runs. After a break the days recorded lead, a number that only grows, and the streak follows. */}
      <dl className="kain-stats">
        {(s.streak > 0 || recorded === 0
          ? [[t.streak, s.streak], [t.kainRecorded, recorded]]
          : [[t.kainRecorded, recorded], [t.streak, s.streak]]
        ).map(([label, n]) => <div key={label}><dt>{label}</dt><dd>{n}</dd></div>)}
      </dl>

      <p className="kain-msg">{message}</p>
      {(canBackfill || (remindable && recorded > 0)) && (
        <div className="kain-actions">
          {canBackfill && (
            <button className="btn small" onClick={() => dispatchEvent(new CustomEvent("rasa:backfill", { detail: yesterdayEvening() }))}>
              {t.kainBackfill}
            </button>
          )}
          {remindable && recorded > 0 && <button className="btn ghost small" onClick={() => go("settings")}>{t.kainRemind}</button>}
        </div>
      )}
    </section>
  );
}
