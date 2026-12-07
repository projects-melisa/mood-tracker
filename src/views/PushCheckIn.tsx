import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { tpl, word } from "../i18n";
import { saveEntry, useEntries } from "../lib/data";
import { clearReminders } from "../lib/notify";
import { usePrefs } from "../lib/prefs";
import { EMOTIONS, MOODS, quadrants, type Energy, type Mood } from "../moods";
import { useStore } from "../store";
import { dataMessage } from "./errors";
import { MoodMark } from "./MoodMark";
import { rewardLine } from "./reward";

/** Mood first, then energy, feelings, activities and a note: one at a time, each optional, Save on every step after the mood. */
const STEPS = ["mood", "energy", "emotions", "tags", "note"] as const;
type Step = (typeof STEPS)[number];

type Props = {
  /** A mood was picked: the banner stops going away by itself and swiping no longer dismisses it. */
  onStart: () => void;
  /** Saved. `line` is the kind word the check-in card would show; `hard` for a mood of 2 or below. */
  onSaved: (line: string, hard: boolean) => void;
};

/**
 * The check-in inside the notification banner (PushBanner), the way an app's notification can take an answer without opening
 * the app. The same entry as the check-in card on Hari ini, saved with the same saveEntry; picking a mood alone never saves
 * (the card asks for Save too), so a mood tapped by mistake as the banner drops in is not recorded.
 */
export default function PushCheckIn({ onStart, onSaved }: Props) {
  const { t } = useStore();
  const [prefs] = usePrefs();
  const { entries } = useEntries();
  const [step, setStep] = useState<Step>("mood");
  const [mood, setMood] = useState<Mood | null>(null);
  const [energy, setEnergy] = useState<Energy | null>(null);
  const [emotions, setEmotions] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const moodRow = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  // A new step replaces the control that was just used, so focus would fall to the page: it goes to the step's heading instead.
  useEffect(() => {
    if (!moved.current) return;
    // Back to the moods: the one picked before, so changing it is one tap or one arrow away.
    if (step === "mood") moodRow.current?.querySelector<HTMLElement>(".pb-mood.on")?.focus({ preventScroll: true });
    else heading.current?.focus({ preventScroll: true });
  }, [step]);

  function go(next: Step) {
    moved.current = true;
    setError(null);
    setStep(next);
  }

  function pick(m: Mood) {
    if (mood === null) onStart();
    setMood(m);
    go("energy");
  }

  // From the latest list, so two quick taps in one frame both count.
  const toggle = (set: (f: (list: string[]) => string[]) => void, v: string) => set((list) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]));

  async function save() {
    if (!mood || busy) return;
    const ts = Date.now();
    setBusy(true); setError(null);
    try {
      await saveEntry({ ts, mood, energy, emotions, tags, note: note.trim() });
    } catch (e) {
      setError(dataMessage(t, e));
      setBusy(false);
      return;
    }
    void clearReminders();
    onSaved(rewardLine(t, entries, ts, mood), mood <= 2);
  }

  /** One Tab stop for the five moods (toolbar pattern): arrows, Home and End move between them, Enter or Space picks. */
  function onMoodKey(e: KeyboardEvent<HTMLDivElement>) {
    const list = [...(moodRow.current?.querySelectorAll<HTMLButtonElement>(".pb-mood") ?? [])];
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const next = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const target = list[(next + list.length) % list.length];
    list.forEach((b) => { b.tabIndex = b === target ? 0 : -1; });
    target.focus();
  }

  const index = STEPS.indexOf(step);
  const moodWord = (m: Mood) => t[MOODS[m - 1].key as keyof typeof t] as string;

  if (step === "mood") {
    return (
      <div ref={moodRow} className="pb-moods" role="toolbar" aria-label={t.howFeel} onKeyDown={onMoodKey}>
        {MOODS.map((m) => (
          <button key={m.value} type="button" className={`pb-mood${mood === m.value ? " on" : ""}`} aria-pressed={mood === m.value}
            tabIndex={m.value === (mood ?? 1) ? 0 : -1}
            style={{ ["--c" as string]: m.color }} onClick={() => pick(m.value)}>
            <MoodMark mood={m.value} size={34} />
            <span className="pb-mood-label">{moodWord(m.value)}</span>
          </button>
        ))}
      </div>
    );
  }

  const legend = { energy: t.energy, emotions: t.nameIt, tags: t.whatDoing, note: t.note }[step];
  const last = index === STEPS.length - 1;
  return (
    <div className="pb-step">
      <div className="pb-step-head">
        <button type="button" className="pb-chosen" style={{ ["--c" as string]: MOODS[mood! - 1].color }} onClick={() => go("mood")}
          aria-label={`${moodWord(mood!)}. ${t.back}`}>
          <MoodMark mood={mood!} size={28} />
          <span>{moodWord(mood!)}</span>
        </button>
        <span className="pb-count">{tpl(t.pbStep, { n: index + 1, total: STEPS.length })}</span>
      </div>
      <h3 className="pb-legend" ref={heading} tabIndex={-1}>{legend}</h3>
      {step === "energy" && <p className="pb-hint">{t.pbSkipHint}</p>}

      <div className="pb-field">
        {step === "energy" && (
          <div className="seg" role="group" aria-label={t.energy}>
            {([1, 2, 3] as Energy[]).map((e) => (
              <button key={e} type="button" className={energy === e ? "on" : ""} aria-pressed={energy === e}
                onClick={() => setEnergy(energy === e ? null : e)}>
                {[t.energyLow, t.energyMid, t.energyHigh][e - 1]}
              </button>
            ))}
          </div>
        )}
        {step === "emotions" && (
          <div className="chips" role="group" aria-label={t.nameIt}>
            {quadrants(mood, energy).flatMap((q) => EMOTIONS[q].map((em) => (
              <button key={em} type="button" className={`chip q-${q}${emotions.includes(em) ? " on" : ""}`} aria-pressed={emotions.includes(em)}
                onClick={() => toggle(setEmotions, em)}>{word(em)}</button>
            )))}
          </div>
        )}
        {step === "tags" && (
          <div className="chips" role="group" aria-label={t.whatDoing}>
            {prefs.tags.map((tag) => (
              <button key={tag.id} type="button" className={`chip${tags.includes(tag.id) ? " on" : ""}`} aria-pressed={tags.includes(tag.id)}
                onClick={() => toggle(setTags, tag.id)}>
                <span aria-hidden="true">{tag.icon}</span> {word(tag.label)}
              </button>
            ))}
          </div>
        )}
        {step === "note" && (
          <textarea rows={3} value={note} maxLength={2000} placeholder={t.notePlaceholder} aria-label={t.note} onChange={(e) => setNote(e.target.value)} />
        )}
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="pb-actions">
        <button type="button" className="btn ghost small" onClick={() => go(STEPS[index - 1])}>{t.back}</button>
        <span className="pb-actions-end">
          {!last && <button type="button" className="btn ghost small" onClick={() => go(STEPS[index + 1])}>{t.pbNext}</button>}
          <button type="button" className="btn primary small" disabled={busy} onClick={() => void save()}>{t.save}</button>
        </span>
      </div>
    </div>
  );
}
