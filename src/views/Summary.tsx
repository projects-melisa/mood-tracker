import { useId, useMemo, useState } from "react";
import { tpl, word, LOCALE } from "../i18n";
import { useEntries } from "../lib/data";
import { dayKey } from "../lib/db";
import { usePrefs } from "../lib/prefs";
import { moodOf, type Quadrant } from "../moods";
import { lastDays, summarize } from "../stats";
import { useStore } from "../store";
import BackButton from "./BackButton";

type Range = "7" | "30" | "custom";

const DAY = 86_400_000;
const keyToUtc = (k: string) => { const [y, m, d] = k.split("-").map(Number); return Date.UTC(y, m - 1, d); };

/** A one-page overview of a period that prints cleanly (see @media print). Notes only appear when asked for. */
export default function Summary() {
  const { t } = useStore();
  const { entries } = useEntries();
  const [prefs] = usePrefs();
  const ids = useId();
  const errId = `${ids}-range-error`;
  const today = dayKey(Date.now());
  const [range, setRange] = useState<Range>("7");
  const [custom, setCustom] = useState(() => lastDays(7));
  const [withNotes, setWithNotes] = useState(false);

  const { from, to } = range === "custom" ? custom : lastDays(Number(range));
  const valid = Boolean(from) && Boolean(to) && from <= to;
  const sum = useMemo(() => (valid ? summarize(entries, from, to) : null), [entries, from, to, valid]);

  const date = (k: string) => new Date(`${k}T12:00`).toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" });
  const dayLabel = (k: string) => new Date(`${k}T12:00`).toLocaleDateString(LOCALE, { weekday: "short", day: "numeric", month: "short" });
  const tagName = (id: string) => { const tg = prefs.tags.find((x) => x.id === id); return tg ? `${tg.icon} ${word(tg.label)}` : id; };
  const spanDays = valid ? Math.round((keyToUtc(to) - keyToUtc(from)) / DAY) + 1 : 0;
  const quadTotal = sum ? Object.values(sum.quadrants).reduce((a, b) => a + b, 0) : 0;
  const noted = sum ? sum.entries.filter((e) => e.note.trim() !== "").sort((a, b) => a.ts - b.ts) : [];
  const ranges: [Range, string][] = [["7", t.range7], ["30", t.range30], ["custom", t.rangeCustom]];

  return (
    <div className="summary-layout">
        <div className="no-print">
          <header className="head row-between">
            <BackButton />
            <button className="btn primary small" disabled={!sum || sum.checkins === 0} onClick={() => window.print()}>{t.printSummary}</button>
          </header>
          <section className="card">
            <p className="hint">{t.summaryIntro}</p>
            <div className="seg">
              {ranges.map(([id, label]) => <button key={id} aria-pressed={range === id} className={range === id ? "on" : ""} onClick={() => setRange(id)}>{label}</button>)}
            </div>
            {range === "custom" && (
              <div className="inline-form mt">
                <label className="field"><span className="legend">{t.rangeFrom}</span>
                  <input type="date" value={custom.from} max={today} aria-invalid={valid ? undefined : true} aria-describedby={valid ? undefined : errId}
                    onChange={(e) => setCustom({ ...custom, from: e.target.value })} /></label>
                <label className="field"><span className="legend">{t.rangeTo}</span>
                  <input type="date" value={custom.to} max={today} aria-invalid={valid ? undefined : true} aria-describedby={valid ? undefined : errId}
                    onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></label>
              </div>
            )}
            {!valid && <p id={errId} className="form-error" role="alert">{t.rangeInvalid}</p>}
            <div className="check mt">
              <input id={`${ids}-notes`} type="checkbox" checked={withNotes} aria-describedby={`${ids}-notes-hint`} onChange={(e) => setWithNotes(e.target.checked)} />
              <div>
                <label htmlFor={`${ids}-notes`}>{t.includeNotes}</label>
                <small id={`${ids}-notes-hint`} className="hint block">{t.includeNotesHint}</small>
              </div>
            </div>
          </section>
        </div>

        {sum && (
          <article className="card summary-sheet">
            <h1>{t.summaryTitle}</h1>
            <p className="muted">{tpl(t.summaryPeriod, { from: date(from), to: date(to) })}</p>

            {sum.checkins === 0 ? <p>{t.summaryNone}</p> : (
              <>
                <dl className="summary-stats">
                  <div><dt>{t.summaryCheckins}</dt><dd>{sum.checkins}</dd></div>
                  <div><dt>{t.summaryDays}</dt><dd>{sum.days.size}</dd><dd className="muted">{tpl(t.summaryOutOf, { n: spanDays })}</dd></div>
                  <div><dt>{t.summaryAverage}</dt><dd>{sum.average.toFixed(1)} {tpl(t.summaryOutOf, { n: 5 })}</dd></div>
                </dl>

                {sum.topEmotions.length > 0 && (
                  <section>
                    <h2>{t.summaryTopEmotions}</h2>
                    <ul className="summary-list">{sum.topEmotions.map(([w, n]) => <li key={w}>{word(w)} <b>{n}</b></li>)}</ul>
                  </section>
                )}
                {quadTotal > 0 && (
                  <section>
                    <h2>{t.summaryQuadrants}</h2>
                    <ul className="summary-list">
                      {(["yellow", "green", "red", "blue"] as Quadrant[]).map((q) => <li key={q}><span>{t.quad[q]}</span> <b>{sum.quadrants[q]}</b></li>)}
                    </ul>
                  </section>
                )}
                {sum.topTags.length > 0 && (
                  <section>
                    <h2>{t.summaryTopTags}</h2>
                    <ul className="summary-list">{sum.topTags.map(([id, n]) => <li key={id}><span>{tagName(id)}</span> <b>{n}</b></li>)}</ul>
                  </section>
                )}
                <section>
                  <h2>{t.summaryDaily}</h2>
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th scope="col">{t.colDate}</th><th scope="col">{t.summaryColMood}</th><th scope="col">{t.summaryColCount}</th></tr></thead>
                      <tbody>
                        {sum.daily.map((d) => (
                          <tr key={d.key}><th scope="row">{dayLabel(d.key)}</th><td>{d.avg.toFixed(1)} · {t[moodOf(d.avg).key as keyof typeof t] as string}</td><td>{d.n}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
                {withNotes && noted.length > 0 && (
                  <section>
                    <h2>{t.summaryNotes}</h2>
                    <ul className="summary-notes">
                      {noted.map((e) => (
                        <li key={e.id}>
                          <time dateTime={new Date(e.ts).toISOString()}>{new Date(e.ts).toLocaleString(LOCALE, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time>
                          <span className="note-text">{e.note}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            )}
            <p className="hint summary-footer">{tpl(t.summaryFooter, { date: date(today) })}</p>
          </article>
        )}
    </div>
  );
}
