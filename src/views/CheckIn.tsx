import { useEffect, useRef, useState } from "react";
import { word } from "../i18n";
import { saveEntry } from "../lib/data";
import { usePrefs } from "../lib/prefs";
import { EMOTIONS, MOODS, quadrants, type Energy, type Mood } from "../moods";
import { useStore } from "../store";
import { dataMessage } from "./errors";

function toLocalInput(ts: number) {
  const d = new Date(ts - new Date(ts).getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

export default function CheckIn() {
  const { t, lang, editing, edit } = useStore();
  const [prefs] = usePrefs();
  const [mood, setMood] = useState<Mood | null>(editing?.mood ?? null);
  const [energy, setEnergy] = useState<Energy | null>(editing?.energy ?? null);
  const [emotions, setEmotions] = useState<string[]>(editing?.emotions ?? []);
  const [tags, setTags] = useState<string[]>(editing?.tags ?? []);
  const [note, setNote] = useState(editing?.note ?? "");
  const [when, setWhen] = useState<number>(editing?.ts ?? Date.now());
  const [flash, setFlash] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const top = useRef<HTMLElement>(null);

  // Opening the app from a reminder, or tapping Edit, brings the check-in into view.
  useEffect(() => {
    const focus = () => { top.current?.scrollIntoView({ behavior: "smooth", block: "start" }); top.current?.querySelector<HTMLElement>("input, button")?.focus(); };
    if (new URLSearchParams(location.search).has("checkin")) focus();
    addEventListener("rasa:checkin", focus);
    return () => removeEventListener("rasa:checkin", focus);
  }, []);

  useEffect(() => {
    setMood(editing?.mood ?? null); setEnergy(editing?.energy ?? null); setEmotions(editing?.emotions ?? []);
    setTags(editing?.tags ?? []); setNote(editing?.note ?? ""); setWhen(editing?.ts ?? Date.now()); setError(null);
    if (editing) top.current?.scrollIntoView({ behavior: "smooth" });
  }, [editing]);

  const toggle = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function save() {
    if (!mood || busy) return;
    setBusy(true); setError(null);
    try {
      await saveEntry({ id: editing?.id, ts: editing ? when : Date.now(), mood, energy, emotions, tags, note: note.trim() });
    } catch (e) {
      setError(dataMessage(t, e));
      setBusy(false);
      return;
    }
    setBusy(false);
    setMood(null); setEnergy(null); setEmotions([]); setTags([]); setNote("");
    edit(null);
    if (location.search) history.replaceState(null, "", "/");
    setFlash(true);
    setTimeout(() => setFlash(false), 1800);
  }

  const shown = quadrants(mood, energy);
  const selectedMood = mood ? MOODS[mood - 1] : null;

  return (
    <section ref={top} className="card checkin" aria-labelledby="checkin-title" style={selectedMood ? { ["--tint" as string]: selectedMood.color } : undefined}>
      <h2 id="checkin-title" className="checkin-title">{t.howFeel}</h2>

      <div className="moods" role="radiogroup" aria-labelledby="checkin-title">
        {MOODS.map((m) => (
          <label key={m.value} className={`mood ${mood === m.value ? "on" : ""}`} style={{ ["--c" as string]: m.color }}>
            <input type="radio" name="mood" className="sr-only" checked={mood === m.value} onChange={() => setMood(m.value)} />
            <span className="face" aria-hidden="true">{m.face}</span>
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
                <button key={em} className={`chip q-${q} ${emotions.includes(em) ? "on" : ""}`} aria-pressed={emotions.includes(em)} onClick={() => toggle(emotions, setEmotions, em)}>
                  {word(lang, em)}
                </button>
              )))}
            </div>
          </fieldset>

          <fieldset className="field">
            <legend>{t.whatDoing}</legend>
            <div className="chips">
              {prefs.tags.map((tag) => (
                <button key={tag.id} className={`chip ${tags.includes(tag.id) ? "on" : ""}`} aria-pressed={tags.includes(tag.id)} onClick={() => toggle(tags, setTags, tag.id)}>
                  <span aria-hidden="true">{tag.icon}</span> {word(lang, tag.label)}
                </button>
              ))}
            </div>
          </fieldset>

          <label className="field">
            <span className="legend">{t.note}</span>
            <textarea rows={3} value={note} maxLength={2000} placeholder={t.notePlaceholder} onChange={(e) => setNote(e.target.value)} />
          </label>

          {editing && (
            <label className="field">
              <span className="legend">{t.when}</span>
              <input type="datetime-local" value={toLocalInput(when)} max={toLocalInput(Date.now())}
                onChange={(e) => { const v = new Date(e.target.value).getTime(); if (!Number.isNaN(v)) setWhen(v); }} />
            </label>
          )}

          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="actions">
            {editing && <button className="btn ghost" onClick={() => edit(null)}>{t.cancel}</button>}
            <button className="btn primary" disabled={busy} onClick={() => void save()}>{editing ? t.update : t.save}</button>
          </div>
        </div>
      )}
      <div className={`toast ${flash ? "show" : ""}`} role="status" aria-live="polite">{flash ? `✓ ${t.saved}` : ""}</div>
    </section>
  );
}
