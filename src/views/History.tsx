import { LOCALE } from "../i18n";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useEntries } from "../lib/data";
import { dayKey } from "../lib/db";
import { moodOf } from "../moods";
import { byDay } from "../stats";
import { useStore } from "../store";
import EntryRow from "./EntryRow";

type Cell = { m: number; d: number };
const daysIn = (year: number, m: number) => new Date(year, m + 1, 0).getDate();

export default function History() {
  const { t } = useStore();
  const { ready, entries } = useEntries();
  const thisYear = new Date().getFullYear();
  const years = useMemo(() => {
    const ys = new Set(entries.map((e) => new Date(e.ts).getFullYear()));
    ys.add(thisYear);
    return [...ys].sort();
  }, [entries, thisYear]);
  const [year, setYear] = useState(thisYear);
  const [picked, setPicked] = useState<string | null>(null);
  const [roving, setRoving] = useState<Cell | null>(null);
  const cells = useRef(new Map<string, HTMLButtonElement>());
  const days = useMemo(() => byDay(entries), [entries]);
  const months = Array.from({ length: 12 }, (_, m) => new Date(year, m, 1).toLocaleDateString(LOCALE, { month: "narrow" }));
  const monthNames = Array.from({ length: 12 }, (_, m) => new Date(year, m, 1).toLocaleDateString(LOCALE, { month: "long" }));
  const today = dayKey(Date.now());

  // The grid is one tab stop; arrow keys move between days (down/up) and months (right/left).
  const now = new Date();
  const start: Cell = year === now.getFullYear() ? { m: now.getMonth(), d: now.getDate() } : { m: 0, d: 1 };
  const active = roving ?? start;

  function move(from: Cell, key: string): Cell | null {
    const clamp = (m: number, d: number): Cell => ({ m, d: Math.min(d, daysIn(year, m)) });
    switch (key) {
      case "ArrowDown": return from.d < daysIn(year, from.m) ? { m: from.m, d: from.d + 1 } : null;
      case "ArrowUp": return from.d > 1 ? { m: from.m, d: from.d - 1 } : null;
      case "ArrowRight": return from.m < 11 ? clamp(from.m + 1, from.d) : null;
      case "ArrowLeft": return from.m > 0 ? clamp(from.m - 1, from.d) : null;
      case "Home": return clamp(0, from.d);
      case "End": return clamp(11, from.d);
      default: return null;
    }
  }

  function onKey(e: KeyboardEvent, from: Cell) {
    const next = move(from, e.key);
    if (!next) return;
    e.preventDefault();
    setRoving(next);
    cells.current.get(`${next.m}-${next.d}`)?.focus();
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

      <section className="card">
        <div className="row-between">
          <h2>{t.yearInPixels}</h2>
          <div className="seg small">
            {years.map((y) => <button key={y} aria-pressed={y === year} className={y === year ? "on" : ""} onClick={() => { setYear(y); setRoving(null); setPicked(null); }}>{y}</button>)}
          </div>
        </div>
        <div className="pixels-scroll">
          <div className="pixels" role="grid" aria-label={`${t.yearInPixels} ${year}`}>
            <div className="pixel-row head-row" role="row">
              <span role="presentation" />
              {months.map((m, i) => <span key={i} className="pixel-label" role="columnheader" aria-label={monthNames[i]}>{m}</span>)}
            </div>
            {Array.from({ length: 31 }, (_, d) => (
              <div className="pixel-row" role="row" key={d}>
                <span className="pixel-label" role="rowheader">{d + 1}</span>
                {Array.from({ length: 12 }, (_, m) => {
                  const date = new Date(year, m, d + 1);
                  if (date.getMonth() !== m) return <span key={m} className="pixel void" role="gridcell" aria-hidden="true" />;
                  const k = dayKey(date);
                  const day = days.get(k);
                  const label = `${date.toLocaleDateString(LOCALE, { day: "numeric", month: "long" })}${day ? `: ${t[moodOf(day.avg).key as keyof typeof t] as string}` : ""}`;
                  const cell = { m, d: d + 1 };
                  return (
                    <button key={m} role="gridcell" aria-label={label} title={label} aria-disabled={day ? undefined : true} aria-selected={k === picked}
                      ref={(el) => { if (el) cells.current.set(`${m}-${d + 1}`, el); else cells.current.delete(`${m}-${d + 1}`); }}
                      tabIndex={active.m === m && active.d === d + 1 ? 0 : -1}
                      className={`pixel ${day ? "filled" : ""} ${k === today ? "today" : ""} ${k === picked ? "picked" : ""}`}
                      style={day ? { background: moodOf(day.avg).color, ["--c" as string]: moodOf(day.avg).color } : undefined}
                      onFocus={() => setRoving(cell)} onKeyDown={(e) => onKey(e, cell)}
                      onClick={() => { if (day) setPicked(k === picked ? null : k); }} />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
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
