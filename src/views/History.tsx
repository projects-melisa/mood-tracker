import { LOCALE, capitalize } from "../i18n";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useEntries } from "../lib/data";
import { dayKey } from "../lib/db";
import { moodOf } from "../moods";
import { byDay } from "../stats";
import { useStore } from "../store";
import EntryRow from "./EntryRow";
import { Icon } from "./Icon";
import { MoodMark } from "./MoodMark";

/** Months are counted as year * 12 + month, so stepping and comparing them is plain arithmetic. */
const monthIndex = (d: Date) => d.getFullYear() * 12 + d.getMonth();
const firstOf = (i: number) => new Date(Math.floor(i / 12), i % 12, 1);
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** Monday is the first day of the week, as in the weekday chart on Insights. */
const weekdayFromMonday = (d: Date) => (d.getDay() + 6) % 7;

export default function History() {
  const { t } = useStore();
  const { ready, entries } = useEntries();
  const now = new Date();
  const thisYear = now.getFullYear();
  const today = dayKey(now);
  const days = useMemo(() => byDay(entries), [entries]);

  // You can page back to the month of the first check-in and forward to this month; check-ins cannot be in the future.
  const latest = monthIndex(now);
  const earliest = useMemo(() => Math.min(latest, ...entries.map((e) => monthIndex(new Date(e.ts)))), [entries, latest]);
  const [month, setMonth] = useState(latest);
  const [picked, setPicked] = useState<string | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const cells = useRef(new Map<string, HTMLButtonElement>());
  const focusNext = useRef(false);

  const first = firstOf(month);
  const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const lead = weekdayFromMonday(first);
  const weeks = Math.ceil((lead + daysInMonth) / 7);
  const monthLabel = capitalize(first.toLocaleDateString(LOCALE, { month: "long", year: "numeric" }));
  const weekdays = Array.from({ length: 7 }, (_, i) => addDays(new Date(2024, 0, 1), i)); // 1 Jan 2024 was a Monday
  const inView = (k: string | null) => k !== null && k.startsWith(dayKey(first).slice(0, 8));
  // The grid is one tab stop: the active day, else today, else the 1st.
  const tabStop = inView(active) ? active : inView(today) ? today : dayKey(first);

  function showMonth(i: number) {
    setMonth(Math.max(earliest, Math.min(latest, i)));
    setPicked(null);
  }

  useEffect(() => {
    if (!focusNext.current || !active) return;
    focusNext.current = false;
    cells.current.get(active)?.focus();
  }, [active, month]);

  function onKey(e: KeyboardEvent, from: Date) {
    const steps: Record<string, () => Date> = {
      ArrowLeft: () => addDays(from, -1), ArrowRight: () => addDays(from, 1),
      ArrowUp: () => addDays(from, -7), ArrowDown: () => addDays(from, 7),
      Home: () => addDays(from, -weekdayFromMonday(from)), End: () => addDays(from, 6 - weekdayFromMonday(from)),
      PageUp: () => new Date(from.getFullYear(), from.getMonth() - 1, Math.min(from.getDate(), new Date(from.getFullYear(), from.getMonth(), 0).getDate())),
      PageDown: () => new Date(from.getFullYear(), from.getMonth() + 1, Math.min(from.getDate(), new Date(from.getFullYear(), from.getMonth() + 2, 0).getDate())),
    };
    const step = steps[e.key];
    if (!step) return;
    e.preventDefault();
    const next = step();
    const i = monthIndex(next);
    if (i < earliest || i > latest) return;
    if (i !== month) { setMonth(i); setPicked(null); }
    focusNext.current = true;
    setActive(dayKey(next));
  }

  const shown = picked ? entries.filter((e) => dayKey(e.ts) === picked).reverse() : entries.slice(-30).reverse();
  // The list reads by day: one date heading per day instead of the same date on every row.
  const groups: { key: string; items: typeof shown }[] = [];
  for (const e of shown) {
    const key = dayKey(e.ts);
    if (groups.at(-1)?.key === key) groups.at(-1)!.items.push(e);
    else groups.push({ key, items: [e] });
  }
  const dayHeading = (k: string) => new Date(`${k}T12:00`).toLocaleDateString(LOCALE, {
    weekday: "long", day: "numeric", month: "long", ...(k.startsWith(String(thisYear)) ? {} : { year: "numeric" }),
  });

  return (
    <>
      <header className="head">
        <h1>{t.history}</h1>
      </header>

      <section className="card" aria-labelledby="cal-title">
        <div className="cal-head">
          <h2 id="cal-title" aria-live="polite">{monthLabel}</h2>
          <div className="cal-nav">
            <button className="icon-btn" onClick={() => showMonth(month - 1)} disabled={month <= earliest} aria-label={t.prevMonth}><Icon name="back" /></button>
            <button className="icon-btn" onClick={() => showMonth(month + 1)} disabled={month >= latest} aria-label={t.nextMonth}><Icon name="forward" /></button>
          </div>
        </div>
        <div className="cal" role="grid" aria-labelledby="cal-title">
          <div className="cal-row" role="row">
            {weekdays.map((d) => (
              <span key={d.getDay()} className="cal-dow" role="columnheader" aria-label={d.toLocaleDateString(LOCALE, { weekday: "long" })}>
                {d.toLocaleDateString(LOCALE, { weekday: "short" })}
              </span>
            ))}
          </div>
          {Array.from({ length: weeks }, (_, w) => (
            <div className="cal-row" role="row" key={w}>
              {Array.from({ length: 7 }, (_, wd) => {
                const n = w * 7 + wd - lead + 1;
                if (n < 1 || n > daysInMonth) return <span key={wd} className="cal-day blank" role="gridcell" aria-hidden="true" />;
                const date = new Date(first.getFullYear(), first.getMonth(), n);
                const k = dayKey(date);
                const day = days.get(k);
                const mood = day ? moodOf(day.avg) : null;
                const label = `${date.toLocaleDateString(LOCALE, { day: "numeric", month: "long" })}${mood ? `: ${t[mood.key as keyof typeof t] as string}` : ""}`;
                return (
                  <button key={wd} role="gridcell" aria-label={label} title={label} aria-disabled={day ? undefined : true} aria-selected={k === picked}
                    ref={(el) => { if (el) cells.current.set(k, el); else cells.current.delete(k); }}
                    tabIndex={k === tabStop ? 0 : -1}
                    className={`cal-day${mood ? " filled" : ""}${k === today ? " today" : ""}${k === picked ? " picked" : ""}`}
                    style={mood ? { ["--c" as string]: mood.color } : undefined}
                    onFocus={() => setActive(k)} onKeyDown={(e) => onKey(e, date)}
                    onClick={() => { if (day) setPicked(k === picked ? null : k); }}>
                    <span className="num" aria-hidden="true">{n}</span>
                    {mood && <MoodMark mood={mood.value} size={22} />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <p className="cal-hint">{t.calendarHint}</p>
      </section>

      <section className="card">
        <h2>{picked ? new Date(picked + "T12:00").toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : t.history}</h2>
        {!ready ? <p className="muted">{t.loading}</p> : shown.length === 0 ? <p className="muted">{t.noData}</p> : picked ? (
          <ul className="entries">{shown.map((e) => <EntryRow key={e.id} e={e} />)}</ul>
        ) : groups.map((g) => (
          <section key={g.key} className="day-group" aria-labelledby={`day-${g.key}`}>
            <h3 id={`day-${g.key}`} className="day-head">{dayHeading(g.key)}</h3>
            <ul className="entries">{g.items.map((e) => <EntryRow key={e.id} e={e} />)}</ul>
          </section>
        ))}
      </section>
    </>
  );
}
