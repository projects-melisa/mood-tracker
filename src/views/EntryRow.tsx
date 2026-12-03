import { useState } from "react";
import { capitalize, LOCALE, word } from "../i18n";
import { deleteEntry } from "../lib/data";
import type { Entry } from "../lib/db";
import { usePrefs } from "../lib/prefs";
import { MOODS } from "../moods";
import { useStore } from "../store";
import { ConfirmDialog } from "./Dialog";
import { dataMessage } from "./errors";
import { Icon } from "./Icon";
import { MoodMark } from "./MoodMark";

export default function EntryRow({ e, showDate = false }: { e: Entry; showDate?: boolean }) {
  const { t, edit } = useStore();
  const [prefs] = usePrefs();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const m = MOODS[e.mood - 1];
  const tagById = new Map(prefs.tags.map((x) => [x.id, x]));
  const time = new Date(e.ts).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });
  const date = new Date(e.ts).toLocaleDateString(LOCALE, { weekday: "short", day: "numeric", month: "short" });

  async function remove() {
    setError(null);
    try { await deleteEntry(e.id); setConfirming(false); } catch (err) { setError(dataMessage(t, err)); }
  }

  return (
    <li className="entry" style={{ ["--c" as string]: m.color }}>
      <span className="entry-face" aria-hidden="true"><MoodMark mood={m.value} size={40} /></span>
      <div className="entry-body">
        <div className="entry-top">
          <strong>{capitalize(t[m.key as keyof typeof t] as string)}</strong>
          <time className="muted" dateTime={new Date(e.ts).toISOString()}>{showDate ? `${date}, ${time}` : time}</time>
        </div>
        {(e.emotions.length > 0 || e.tags.length > 0) && (
          <p className="entry-words">
            {e.emotions.map((w) => word(w)).join(", ")}
            {e.emotions.length > 0 && e.tags.length > 0 ? " · " : ""}
            {e.tags.map((id) => { const tg = tagById.get(id); return tg ? `${tg.icon} ${word(tg.label)}` : null; }).filter(Boolean).join("  ")}
          </p>
        )}
        {e.note && <p className="entry-note">{e.note}</p>}
      </div>
      <div className="entry-actions">
        <button className="icon-btn" onClick={() => edit(e)} aria-label={t.edit}>
          <Icon name="edit" />
        </button>
        <button className="icon-btn" onClick={() => { setError(null); setConfirming(true); }} aria-label={t.delete}>
          <Icon name="trash" />
        </button>
      </div>
      <ConfirmDialog open={confirming} danger title={t.deleteEntryTitle} body={t.deleteEntryBody} confirmLabel={t.delete} cancelLabel={t.cancel}
        error={error} onClose={() => setConfirming(false)} onConfirm={remove} />
    </li>
  );
}
