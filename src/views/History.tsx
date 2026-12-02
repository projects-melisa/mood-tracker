import { useMemo, useState } from "react";
import { dayKey } from "../db";
import { moodOf } from "../moods";
import { byDay } from "../stats";
import { useStore } from "../store";
import EntryRow from "./EntryRow";

export default function History() {
  const { t, prefs, entries } = useStore();
  const thisYear = new Date().getFullYear();
  const years = useMemo(() => {
    const ys = new Set(entries.map((e) => new Date(e.ts).getFullYear()));
    ys.add(thisYear);
    return [...ys].sort();
  }, [entries, thisYear]);
  const [year, setYear] = useState(thisYear);
  const [picked, setPicked] = useState<string | null>(null);
  const days = useMemo(() => byDay(entries), [entries]);
  const months = Array.from({ length: 12 }, (_, m) => new Date(year, m, 1).toLocaleDateString(prefs.lang, { month: "narrow" }));
  const today = dayKey(Date.now());

  const shown = picked ? entries.filter((e) => dayKey(e.ts) === picked).reverse() : entries.slice(-30).reverse();

  return (
    <>
      <header className="head">
        <h1>{t.history}</h1>
      </header>

      <section className="card">
        <div className="row-between">
          <h2>{t.yearInPixels}</h2>
          <div className="seg small">
            {years.map((y) => <button key={y} className={y === year ? "on" : ""} onClick={() => setYear(y)}>{y}</button>)}
          </div>
        </div>
        <div className="pixels" role="grid" aria-label={`${t.yearInPixels} ${year}`}>
          <div className="pixel-row head-row" role="row">
            <span />
            {months.map((m, i) => <span key={i} className="pixel-label" role="columnheader">{m}</span>)}
          </div>
          {Array.from({ length: 31 }, (_, d) => (
            <div className="pixel-row" role="row" key={d}>
              <span className="pixel-label" role="rowheader">{d + 1}</span>
              {Array.from({ length: 12 }, (_, m) => {
                const date = new Date(year, m, d + 1);
                if (date.getMonth() !== m) return <span key={m} className="pixel void" role="gridcell" />;
                const k = dayKey(date);
                const day = days.get(k);
                const label = `${date.toLocaleDateString(prefs.lang, { day: "numeric", month: "long" })}${day ? `: ${t[moodOf(day.avg).key as keyof typeof t]}` : ""}`;
                return (
                  <button key={m} role="gridcell" aria-label={label} title={label}
                    className={`pixel ${day ? "filled" : ""} ${k === today ? "today" : ""} ${k === picked ? "picked" : ""}`}
                    style={day ? { background: moodOf(day.avg).color } : undefined}
                    onClick={() => setPicked(k === picked ? null : k)} disabled={!day} />
                );
              })}
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>{picked ? new Date(picked + "T12:00").toLocaleDateString(prefs.lang, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : t.history}</h2>
        {shown.length === 0 ? <p className="muted">{t.noData}</p> : <ul className="entries">{shown.map((e) => <EntryRow key={e.id} e={e} showDate />)}</ul>}
      </section>
    </>
  );
}
