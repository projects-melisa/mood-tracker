import { useEffect, useId, useRef, useState } from "react";
import { EMOTION_DEFS, LOCALE, tpl, word } from "../i18n";
import { saveEntry, useEntries } from "../lib/data";
import { dayKey } from "../lib/db";
import { clearReminders } from "../lib/notify";
import { usePrefs } from "../lib/prefs";
import { EMOTIONS, MOODS, quadrants, strategyQuadrant, type Energy, type Mood } from "../moods";
import { stats } from "../stats";
import { useStore } from "../store";
import { dataMessage } from "./errors";
import { Icon } from "./Icon";
import { MILESTONES } from "./Kain";
import { MoodMark } from "./MoodMark";

function toLocalInput(ts: number) {
  const d = new Date(ts - new Date(ts).getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

/** A different line each day, the same one all day: a small surprise, never a slot machine. */
const ofTheDay = <T,>(list: readonly T[], ts: number) => list[Math.floor((ts - new Date(ts).getTimezoneOffset() * 60000) / 86_400_000) % list.length];

/** Smooth scrolling is motion the person triggered; it stops when they ask the system for reduced motion (WCAG 2.3.3). */
const scrollBehavior = (): ScrollBehavior => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

export default function CheckIn() {
  const { t, editing, edit, openHelp } = useStore();
  const ids = useId();
  const [prefs] = usePrefs();
  const [mood, setMood] = useState<Mood | null>(editing?.mood ?? null);
  const [energy, setEnergy] = useState<Energy | null>(editing?.energy ?? null);
  const [emotions, setEmotions] = useState<string[]>(editing?.emotions ?? []);
  const [tags, setTags] = useState<string[]>(editing?.tags ?? []);
  const [note, setNote] = useState(editing?.note ?? "");
  // null means "now": the time is taken when the entry is saved. Anything else was picked by the person.
  const [when, setWhen] = useState<number | null>(editing?.ts ?? null);
  const [openDef, setOpenDef] = useState<string | null>(null);
  const [tipsFor, setTipsFor] = useState<"red" | "blue" | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const { entries } = useEntries();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const top = useRef<HTMLElement>(null);
  const tipsHeading = useRef<HTMLHeadingElement>(null);
  // The ideas appear after the form has gone, so a screen reader would only hear "Saved": move focus to them.
  useEffect(() => { if (tipsFor) tipsHeading.current?.focus(); }, [tipsFor]);

  // Opening the app from a reminder, or tapping Edit, brings the check-in into view.
  useEffect(() => {
    const focus = () => { top.current?.scrollIntoView({ behavior: scrollBehavior(), block: "start" }); top.current?.querySelector<HTMLElement>("input, button")?.focus(); };
    if (new URLSearchParams(location.search).has("checkin")) focus();
    // "Catat kemarin" on the cloth: the same check-in, with its time set to yesterday evening (changeable before saving).
    const backfill = (e: Event) => { const ts = (e as CustomEvent<number>).detail; if (typeof ts === "number") setWhen(ts); focus(); };
    addEventListener("rasa:checkin", focus);
    addEventListener("rasa:backfill", backfill);
    return () => { removeEventListener("rasa:checkin", focus); removeEventListener("rasa:backfill", backfill); };
  }, []);

  useEffect(() => {
    setMood(editing?.mood ?? null); setEnergy(editing?.energy ?? null); setEmotions(editing?.emotions ?? []);
    setTags(editing?.tags ?? []); setNote(editing?.note ?? ""); setWhen(editing?.ts ?? null); setError(null);
    if (editing) top.current?.scrollIntoView({ behavior: scrollBehavior() });
  }, [editing]);

  /** What saving this check-in adds, said kindly: a hard day is acknowledged, not celebrated; a streak milestone is named. */
  function reward(ts: number, m: Mood): string {
    if (editing) return "";
    const before = stats(entries);
    const key = dayKey(ts);
    if (key !== dayKey(Date.now())) return t.rewardPast;
    // A hard check-in is met first and only with acknowledgment: no "good start", no milestone, no tally.
    if (m <= 2) return ofTheDay(t.rewardHard, ts);
    if (before.days.has(key)) return t.rewardAgain;
    if (entries.length === 0) return t.rewardFirst;
    const streak = before.streak + 1;
    if (MILESTONES.includes(streak)) return tpl(t.rewardMilestone, { n: streak });
    return ofTheDay(t.rewardPool, ts);
  }

  const toggle = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function save() {
    if (!mood || busy) return;
    const ts = when ?? Date.now();
    if (ts > Date.now()) { setError(t.futureError); return; }
    setBusy(true); setError(null);
    try {
      await saveEntry({ id: editing?.id, ts, mood, energy, emotions, tags, note: note.trim() });
    } catch (e) {
      setError(dataMessage(t, e));
      setBusy(false);
      return;
    }
    setBusy(false);
    // Checked in: a reminder still in the tray, and the app badge, have done their job.
    void clearReminders();
    const said = reward(ts, mood);
    setTipsFor(editing ? null : strategyQuadrant(mood, energy, emotions));
    setMood(null); setEnergy(null); setEmotions([]); setTags([]); setNote(""); setWhen(null); setOpenDef(null);
    edit(null);
    if (location.search) history.replaceState(null, "", "/");
    setFlash(said);
    setTimeout(() => setFlash(null), said ? 4200 : 1800);
  }

  const shown = quadrants(mood, energy);
  const selectedMood = mood ? MOODS[mood - 1] : null;

  return (
    <section ref={top} className="card checkin" aria-labelledby="checkin-title" style={selectedMood ? { ["--tint" as string]: selectedMood.color } : undefined}>
      <h2 id="checkin-title" className="checkin-title">{t.howFeel}</h2>
      {when !== null && !editing && !mood && (
        <p className="checkin-when">
          {tpl(t.checkinFor, { when: new Date(when).toLocaleString(LOCALE, { weekday: "long", hour: "2-digit", minute: "2-digit" }) })}
          {" "}<button className="link" onClick={() => setWhen(null)}>{t.whenNow}</button>
        </p>
      )}

      <div className="moods" role="radiogroup" aria-labelledby="checkin-title">
        {MOODS.map((m) => (
          <label key={m.value} className={`mood ${mood === m.value ? "on" : ""}`} style={{ ["--c" as string]: m.color }}>
            <input type="radio" name="mood" className="sr-only" checked={mood === m.value} onChange={() => setMood(m.value)} />
            <MoodMark mood={m.value} size={44} />
            <span className="mood-label">{t[m.key as keyof typeof t] as string}</span>
          </label>
        ))}
      </div>

      {mood && (
        <div className="details">
          <fieldset className="field">
            <legend>{t.energy}</legend>
            <div className="seg" role="radiogroup" aria-label={t.energy}>
              {([1, 2, 3] as Energy[]).map((e) => (
                <label key={e} className={energy === e ? "on" : ""}>
                  <input type="radio" name="energy" className="sr-only" checked={energy === e}
                    onChange={() => setEnergy(e)} onClick={() => { if (energy === e) setEnergy(null); }} />
                  {[t.energyLow, t.energyMid, t.energyHigh][e - 1]}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="field">
            <legend>{t.nameIt}</legend>
            <p className="hint">{t.nameItHint}</p>
            <div className="chips">
              {shown.flatMap((q) => EMOTIONS[q].map((em) => (
                <span key={em} className="chip-wrap">
                  <button className={`chip q-${q} ${emotions.includes(em) ? "on" : ""}`} aria-pressed={emotions.includes(em)} onClick={() => toggle(emotions, setEmotions, em)}>
                    {word(em)}
                  </button>
                  <button className="chip-info" aria-label={tpl(t.defButton, { word: word(em) })} aria-expanded={openDef === em} aria-controls={`${ids}-def`}
                    onClick={() => setOpenDef(openDef === em ? null : em)}><Icon name="info" /></button>
                </span>
              )))}
            </div>
            <div id={`${ids}-def`} className="def" aria-live="polite">
              {openDef && <p><strong>{word(openDef)}</strong> {EMOTION_DEFS[openDef]}</p>}
            </div>
          </fieldset>

          <fieldset className="field">
            <legend>{t.whatDoing}</legend>
            <p className="hint">{t.whatDoingHint}</p>
            <div className="chips">
              {prefs.tags.map((tag) => (
                <button key={tag.id} className={`chip ${tags.includes(tag.id) ? "on" : ""}`} aria-pressed={tags.includes(tag.id)} onClick={() => toggle(tags, setTags, tag.id)}>
                  <span aria-hidden="true">{tag.icon}</span> {word(tag.label)}
                </button>
              ))}
            </div>
          </fieldset>

          <label className="field">
            <span className="legend">{t.note}</span>
            <textarea rows={3} value={note} maxLength={2000} placeholder={t.notePlaceholder} onChange={(e) => setNote(e.target.value)} />
          </label>

          <div className="field">
            <label className="legend" htmlFor={`${ids}-when`}>{t.when}</label>
            <input id={`${ids}-when`} type="datetime-local" value={toLocalInput(when ?? Date.now())} max={toLocalInput(Date.now())} aria-describedby={`${ids}-when-hint`}
              onChange={(e) => { const v = new Date(e.target.value).getTime(); if (!Number.isNaN(v)) setWhen(v); }} />
            <p id={`${ids}-when-hint`} className="hint">{t.whenHint}</p>
            {when !== null && <div className="actions start"><button className="btn ghost small" onClick={() => setWhen(null)}>{t.whenNow}</button></div>}
          </div>

          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="actions">
            {editing && <button className="btn ghost" onClick={() => edit(null)}>{t.cancel}</button>}
            <button className="btn primary" disabled={busy} onClick={() => void save()}>{editing ? t.update : t.save}</button>
          </div>
        </div>
      )}
      <div className={`toast ${flash !== null ? "show" : ""}`} role="status" aria-live="polite">
        {flash !== null ? <><Icon name="check" /><span><strong>{t.saved}</strong>{flash && <>{" "}<span className="toast-more">{flash}</span></>}</span></> : ""}
      </div>
      {tipsFor && (
        <section className="tips" aria-labelledby={`${ids}-tips`}>
          <h3 id={`${ids}-tips`} ref={tipsHeading} tabIndex={-1}>{t.tipsTitle}</h3>
          <p className="hint">{t.tipsIntro}</p>
          <ul>
            {t.tips[tipsFor].map((tip) => <li key={tip.title}><strong>{tip.title}</strong> {tip.body}</li>)}
          </ul>
          <p className="hint">{t.tipsMore} <button className="link" onClick={openHelp}>{t.helpNow}</button></p>
          <div className="actions start"><button className="btn ghost small" onClick={() => setTipsFor(null)}>{t.tipsDismiss}</button></div>
        </section>
      )}
    </section>
  );
}
