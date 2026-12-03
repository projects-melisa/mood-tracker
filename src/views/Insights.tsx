import { useMemo } from "react";
import { capitalize, countCheckins, LOCALE, tpl, word, type Strings } from "../i18n";
import { useEntries } from "../lib/data";
import { usePrefs } from "../lib/prefs";
import { moodOf, type Quadrant } from "../moods";
import { emotionCounts, stats, tagImpact, trend, weekdays } from "../stats";
import { useStore } from "../store";

/** Days with a check-in after which every card has something to say: a week of weekdays, and room for an activity on 3 days and off 3. */
const GROW_GOAL = 7;
const fmt = (n: number) => (Number.isNaN(n) ? "–" : n.toFixed(1));
/** An average as the mood word it rounds to ("Kurang baik"), which reads faster than "2.0" on a 1-5 scale. */
const moodWord = (n: number, t: Strings) => (Number.isNaN(n) ? "–" : capitalize(t[moodOf(n).key as keyof Strings] as string));

function TrendChart({ points, t }: { points: { date: Date; avg: number | null }[]; t: Strings }) {
  // The axis words sit beside the drawing in HTML, so they keep the body text size however wide the chart is drawn.
  const W = 340, H = 140, L = 6, R = 6, P = 12;
  const x = (i: number) => L + (i * (W - L - R)) / (points.length - 1);
  const y = (v: number) => H - P - ((v - 1) / 4) * (H - 2 * P);
  const axis: [number, string][] = [[5, t.great], [3, t.okay], [1, t.awful]];
  // Break the line where days are missing.
  const segs: string[] = [];
  let cur = "";
  points.forEach((p, i) => {
    if (p.avg === null) { if (cur) segs.push(cur); cur = ""; return; }
    cur += `${cur ? "L" : "M"}${x(i).toFixed(1)},${y(p.avg).toFixed(1)}`;
  });
  if (cur) segs.push(cur);
  const withData = points.filter((p): p is { date: Date; avg: number } => p.avg !== null);
  return (
    <figure className="chart">
      <div className="trend-wrap">
      <div className="trend-axis" aria-hidden="true">
        {axis.map(([v, label]) => <span key={v} style={{ top: `${(y(v) / H) * 100}%` }}>{capitalize(label)}</span>)}
      </div>
      <svg className="trend" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t.trendAlt}>
        {[1, 2, 3, 4, 5].map((v) => <line key={v} x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" />)}
        {segs.map((d, i) => <path key={i} d={d} className="line" />)}
        {points.map((p, i) => p.avg !== null && (
          <circle key={i} cx={x(i)} cy={y(p.avg)} r={3.5} fill={moodOf(p.avg).color} style={{ ["--c" as string]: moodOf(p.avg).color }}>
            <title>{`${p.date.toLocaleDateString(LOCALE)}: ${p.avg.toFixed(1)}`}</title>
          </circle>
        ))}
      </svg>
      </div>
      <details className="chart-data">
        <summary>{t.chartValues}</summary>
        <table>
          <thead><tr><th scope="col">{t.colDate}</th><th scope="col">{t.colMood}</th></tr></thead>
          <tbody>
            {withData.map((p) => (
              <tr key={p.date.getTime()}>
                <td>{p.date.toLocaleDateString(LOCALE, { weekday: "short", day: "numeric", month: "short" })}</td>
                <td>{moodWord(p.avg, t)} <span className="num">{p.avg.toFixed(1)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

export default function Insights() {
  const { t, go } = useStore();
  const { ready, entries } = useEntries();
  const [prefs] = usePrefs();
  const s = useMemo(() => stats(entries), [entries]);
  const tr = useMemo(() => trend(entries), [entries]);
  const wd = useMemo(() => weekdays(entries), [entries]);
  const impact = useMemo(() => tagImpact(entries), [entries]);
  const emo = useMemo(() => emotionCounts(entries), [entries]);
  const tagById = new Map(prefs.tags.map((x) => [x.id, x]));
  const tagName = (id: string) => { const tg = tagById.get(id); return tg ? `${tg.icon} ${word(tg.label)}` : id; };
  const lifts = impact.filter((x) => x.delta >= 0.2).slice(0, 5);
  const drags = impact.filter((x) => x.delta <= -0.2).reverse().slice(0, 5);
  const qTotal = Object.values(emo.quadrants).reduce((a, b) => a + b, 0);
  const weekOrder = [1, 2, 3, 4, 5, 6, 0];
  const recordedDays = s.days.size;

  const header = (
    <header className="head row-between">
      <h1>{t.insights}</h1>
      <button className="btn small" onClick={() => go("summary")}>{t.summaryOpen}</button>
    </header>
  );

  if (entries.length === 0) {
    return (<>{header}<section className="card"><p className="muted">{ready ? t.noData : t.loading}</p></section></>);
  }

  return (
    <>
      {header}

      {recordedDays < GROW_GOAL && (
        <section className="card grow">
          <h2>{t.growTitle}</h2>
          <p>{tpl(t.growBody, { goal: GROW_GOAL })}</p>
          <div className="grow-meter">
            <progress max={GROW_GOAL} value={recordedDays} aria-label={t.growTitle} />
            <span>{tpl(t.growProgress, { n: recordedDays, goal: GROW_GOAL })}</span>
          </div>
        </section>
      )}

      <dl className="card stat-strip">
        <div><dt>{t.avg7}</dt><dd className="stat-word">{moodWord(s.avg7, t)}</dd></div>
        <div><dt>{t.avg30}</dt><dd className="stat-word">{moodWord(s.avg30, t)}</dd></div>
        <div><dt>{capitalize(t.streak)}</dt><dd>{s.streak}</dd></div>
      </dl>

      {/* Two stacks, so that from 768px CSS can show them side by side and a tall card (an opened value table) lengthens only its own stack.
          Below that the wrappers draw nothing and the cards read top to bottom in the same order as ever. */}
      <div className="col">
        <section className="card">
          <h2>{t.trend}</h2>
          <TrendChart points={tr} t={t} />
        </section>

        <section className="card">
          <h2>{t.byWeekday}</h2>
          <div className="bars" role="list">
            {weekOrder.map((d) => {
              const w = wd[d];
              const label = new Date(2024, 0, 7 + d).toLocaleDateString(LOCALE, { weekday: "short" });
              return (
                <div key={d} className="bar-col" role="listitem" aria-label={tpl(t.weekdayBar, { day: label, avg: fmt(w.avg), count: countCheckins(t, w.n) })} title={`${label}: ${fmt(w.avg)} (${w.n})`}>
                  <div className="bar-track" aria-hidden="true"><div className="bar" style={{ height: w.n ? `${((w.avg - 1) / 4) * 100}%` : 0, background: w.n ? moodOf(w.avg).color : undefined, ["--c" as string]: w.n ? moodOf(w.avg).color : undefined, ...(w.n ? {} : { border: 0 }) }} /></div>
                  <span className="bar-val" aria-hidden="true">{w.n ? fmt(w.avg) : ""}</span>
                  <span className="bar-label" aria-hidden="true">{label}</span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <div className="col">
        <section className="card">
          <h2>{t.lifts}</h2>
          {lifts.length === 0 ? <p className="muted">{t.minData}</p> : (
            <ul className="impact">{lifts.map((x) => <li key={x.tag}><span>{tagName(x.tag)}</span><span className="up">+{x.delta.toFixed(1)}</span></li>)}</ul>
          )}
          <h2 className="mt">{t.drags}</h2>
          {drags.length === 0 ? <p className="muted">{t.minData}</p> : (
            <ul className="impact">{drags.map((x) => <li key={x.tag}><span>{tagName(x.tag)}</span><span className="down">{x.delta.toFixed(1)}</span></li>)}</ul>
          )}
          <p className="hint">{t.correlationNote}</p>
        </section>

        {qTotal > 0 && (
          <section className="card">
            <h2>{t.quadrants}</h2>
            <div className="quad">
              {(["red", "yellow", "blue", "green"] as Quadrant[]).map((q) => (
                <div key={q} className={`quad-cell q-${q}`}>
                  <span className="stat-n">{Math.round((emo.quadrants[q] / qTotal) * 100)}%</span>
                  <span>{t.quad[q]}</span>
                </div>
              ))}
            </div>
            <h2 className="mt">{t.topEmotions}</h2>
            <div className="chips">{emo.top.map(([w, n]) => <span key={w} className="chip static">{word(w)} <b>{n}</b></span>)}</div>
          </section>
        )}
      </div>
    </>
  );
}
