import { useMemo } from "react";
import { word } from "../i18n";
import { moodOf, type Quadrant } from "../moods";
import { emotionCounts, stats, tagImpact, trend, weekdays } from "../stats";
import { useStore } from "../store";

const fmt = (n: number) => (Number.isNaN(n) ? "–" : n.toFixed(1));

function TrendChart({ points }: { points: { date: Date; avg: number | null }[] }) {
  const W = 320, H = 130, P = 14;
  const x = (i: number) => P + (i * (W - 2 * P)) / (points.length - 1);
  const y = (v: number) => H - P - ((v - 1) / 4) * (H - 2 * P);
  // Break the line where days are missing.
  const segs: string[] = [];
  let cur = "";
  points.forEach((p, i) => {
    if (p.avg === null) { if (cur) segs.push(cur); cur = ""; return; }
    cur += `${cur ? "L" : "M"}${x(i).toFixed(1)},${y(p.avg).toFixed(1)}`;
  });
  if (cur) segs.push(cur);
  return (
    <svg className="trend" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Mood trend">
      {[1, 2, 3, 4, 5].map((v) => <line key={v} x1={P} x2={W - P} y1={y(v)} y2={y(v)} className="grid" />)}
      {segs.map((d, i) => <path key={i} d={d} className="line" />)}
      {points.map((p, i) => p.avg !== null && (
        <circle key={i} cx={x(i)} cy={y(p.avg)} r={3.5} fill={moodOf(p.avg).color}>
          <title>{`${p.date.toLocaleDateString()}: ${p.avg.toFixed(1)}`}</title>
        </circle>
      ))}
    </svg>
  );
}

const QUADRANT_LABEL: Record<Quadrant, [string, string]> = {
  yellow: ["High energy, pleasant", "Energi tinggi, menyenangkan"],
  green: ["Low energy, pleasant", "Energi rendah, menyenangkan"],
  red: ["High energy, unpleasant", "Energi tinggi, tidak menyenangkan"],
  blue: ["Low energy, unpleasant", "Energi rendah, tidak menyenangkan"],
};

export default function Insights() {
  const { t, prefs, entries } = useStore();
  const s = useMemo(() => stats(entries), [entries]);
  const tr = useMemo(() => trend(entries), [entries]);
  const wd = useMemo(() => weekdays(entries), [entries]);
  const impact = useMemo(() => tagImpact(entries), [entries]);
  const emo = useMemo(() => emotionCounts(entries), [entries]);
  const tagById = new Map(prefs.tags.map((x) => [x.id, x]));
  const tagName = (id: string) => { const tg = tagById.get(id); return tg ? `${tg.icon} ${word(prefs.lang, tg.label)}` : id; };
  const lifts = impact.filter((x) => x.delta >= 0.2).slice(0, 5);
  const drags = impact.filter((x) => x.delta <= -0.2).reverse().slice(0, 5);
  const qTotal = Object.values(emo.quadrants).reduce((a, b) => a + b, 0);
  const weekOrder = [1, 2, 3, 4, 5, 6, 0];

  if (entries.length === 0) {
    return (<><header className="head"><h1>{t.insights}</h1></header><section className="card"><p className="muted">{t.noData}</p></section></>);
  }

  return (
    <>
      <header className="head"><h1>{t.insights}</h1></header>

      <div className="stat-row">
        <div className="card stat"><span className="stat-n">{fmt(s.avg7)}</span><span className="muted">{t.avg7}</span></div>
        <div className="card stat"><span className="stat-n">{fmt(s.avg30)}</span><span className="muted">{t.avg30}</span></div>
        <div className="card stat"><span className="stat-n">{s.streak}</span><span className="muted">{t.streak}</span></div>
      </div>

      <section className="card">
        <h2>{t.trend}</h2>
        <TrendChart points={tr} />
      </section>

      <section className="card">
        <h2>{t.byWeekday}</h2>
        <div className="bars">
          {weekOrder.map((d) => {
            const w = wd[d];
            const label = new Date(2024, 0, 7 + d).toLocaleDateString(prefs.lang, { weekday: "short" });
            return (
              <div key={d} className="bar-col" title={`${label}: ${fmt(w.avg)} (${w.n})`}>
                <div className="bar-track"><div className="bar" style={{ height: w.n ? `${((w.avg - 1) / 4) * 100}%` : 0, background: w.n ? moodOf(w.avg).color : undefined }} /></div>
                <span className="bar-label">{label}</span>
              </div>
            );
          })}
        </div>
      </section>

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
                <span>{QUADRANT_LABEL[q][prefs.lang === "id" ? 1 : 0]}</span>
              </div>
            ))}
          </div>
          <h2 className="mt">{t.topEmotions}</h2>
          <div className="chips">{emo.top.map(([w, n]) => <span key={w} className="chip static">{word(prefs.lang, w)} <b>{n}</b></span>)}</div>
        </section>
      )}
    </>
  );
}
