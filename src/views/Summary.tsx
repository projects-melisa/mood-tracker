import { useEffect, useId, useMemo, useRef, useState } from "react";
import { tpl, word, LOCALE } from "../i18n";
import { useEntries } from "../lib/data";
import { dayKey } from "../lib/db";
import { usePrefs } from "../lib/prefs";
import { moodOf, type Quadrant } from "../moods";
import { canMakePdf, deliver, download, share, sharesFiles, type Delivery } from "../report/deliver";
import { REPORT_MAX_DAYS } from "../report/limits";
import { lastDays, summarize } from "../stats";
import { useStore } from "../store";
import BackButton from "./BackButton";

type Range = "7" | "30" | "custom";
/** The PDF card's state. `sig` names the period, notes and names it was made for; once they change, the state no longer applies. */
type Pdf = { kind: "idle" } | { kind: "busy" } | { kind: "done"; sig: string; name: string } | { kind: "needs-tap"; sig: string; file: File } | { kind: "error"; sig: string };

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
  // Typed per export, held only here: never stored, synced, logged, or put in the file name or the PDF's metadata (D32).
  const [personName, setPersonName] = useState("");
  const [forName, setForName] = useState("");
  const [pdf, setPdf] = useState<Pdf>({ kind: "idle" });
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [pdfSupported] = useState(canMakePdf);
  const [viaShare] = useState(sharesFiles);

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

  const sig = JSON.stringify([from, to, withNotes, personName, forName]);
  const current = pdf.kind === "idle" || pdf.kind === "busy" || pdf.sig === sig ? pdf : { kind: "idle" as const };
  const tooLong = spanDays > REPORT_MAX_DAYS;
  const emptyPeriod = Boolean(sum) && sum!.checkins === 0;
  const pdfBlocked = !sum || emptyPeriod || tooLong || !pdfSupported;
  const settle = (result: Delivery, file: File, at: string) => {
    if (!mounted.current) return;
    if (result === "needs-tap") setPdf({ kind: "needs-tap", sig: at, file });
    else if (result === "cancelled") setPdf({ kind: "idle" });
    else setPdf({ kind: "done", sig: at, name: file.name });
  };

  async function makePdf() {
    if (busy.current || pdfBlocked) return;
    if (current.kind === "needs-tap") { const file = current.file; void share(file).then((r) => settle(r, file, sig)); return; } // shares inside this tap
    busy.current = true;
    const at = sig;
    setPdf({ kind: "busy" });
    try {
      const { buildReport, makeReportPdf } = await import("../report");
      const model = buildReport({
        entries, from, to, tags: prefs.tags, withNotes, personName, forName,
        now: Date.now(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      const file = await makeReportPdf(model);
      settle(await deliver(file), file, at);
    } catch {
      if (mounted.current) setPdf({ kind: "error", sig: at });
    } finally {
      busy.current = false;
    }
  }

  const pdfLabel = current.kind === "busy" ? t.pdfBusy : current.kind === "needs-tap" ? t.pdfShareAgain : viaShare ? t.pdfShare : t.pdfDownload;
  // While busy the button's own label says so; the status line stays quiet, so a screen reader hears it once.
  const pdfStatus = current.kind === "done" ? tpl(t.pdfReady, { file: current.name }) : current.kind === "needs-tap" ? t.pdfReadyTap : "";
  // Only the reasons the button cannot be used; the names hint describes the name fields, not the button.
  const pdfDescribedBy = [!valid ? errId : "", emptyPeriod ? `${ids}-pdf-empty` : "", tooLong ? `${ids}-pdf-long` : "", !pdfSupported ? `${ids}-pdf-unsupported` : ""]
    .filter(Boolean).join(" ") || undefined;

  return (
    <div className="summary-layout">
        <div className="no-print">
          <header className="head row-between">
            <BackButton />
            <button className="btn small" disabled={!sum || sum.checkins === 0} onClick={() => window.print()}>{t.printSummary}</button>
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
          <section className="card summary-pdf" aria-labelledby={`${ids}-pdf-title`}>
            <h2 id={`${ids}-pdf-title`}>{t.pdfTitle}</h2>
            <p className="hint">{t.pdfIntro}</p>
            <div className="pdf-names">
              <label className="field"><span className="legend">{t.pdfName}</span>
                <input type="text" value={personName} maxLength={80} autoComplete="off" spellCheck={false} aria-describedby={`${ids}-pdf-names`}
                  onChange={(e) => setPersonName(e.target.value)} /></label>
              <div>
                <label className="field"><span className="legend">{t.pdfFor}</span>
                  <input type="text" value={forName} maxLength={80} autoComplete="off" spellCheck={false} aria-describedby={`${ids}-pdf-for ${ids}-pdf-names`}
                    onChange={(e) => setForName(e.target.value)} /></label>
                <small id={`${ids}-pdf-for`} className="hint block pdf-for-hint">{t.pdfForHint}</small>
              </div>
            </div>
            <p id={`${ids}-pdf-names`} className="hint pdf-names-hint">{t.pdfNamesHint}</p>
            <div className="pdf-actions">
              <button type="button" className="btn primary" disabled={pdfBlocked} aria-disabled={current.kind === "busy" ? true : undefined}
                aria-busy={current.kind === "busy" ? true : undefined} aria-describedby={pdfDescribedBy} onClick={() => void makePdf()}>{pdfLabel}</button>
              {current.kind === "needs-tap" && (
                <button type="button" className="link" onClick={() => settle(download(current.file), current.file, sig)}>{t.pdfDownloadInstead}</button>
              )}
            </div>
            {emptyPeriod && <p id={`${ids}-pdf-empty`} className="hint pdf-note">{t.pdfEmpty}</p>}
            {tooLong && <p id={`${ids}-pdf-long`} className="form-error">{t.pdfTooLong}</p>}
            {!pdfSupported && <p id={`${ids}-pdf-unsupported`} className="hint pdf-note">{t.pdfUnsupported}</p>}
            <p role="status" className="hint pdf-status">{pdfStatus}</p>
            {current.kind === "error" && <p className="form-error" role="alert">{t.pdfError}</p>}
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
