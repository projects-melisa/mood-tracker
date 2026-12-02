import { useState } from "react";
import { word } from "../i18n";
import { deleteEntry } from "../lib/data";
import type { Entry } from "../lib/db";
import { usePrefs } from "../lib/prefs";
import { MOODS } from "../moods";
import { useStore } from "../store";
import { ConfirmDialog } from "./Dialog";
import { dataMessage } from "./errors";

export default function EntryRow({ e, showDate = false }: { e: Entry; showDate?: boolean }) {
  const { t, lang, edit } = useStore();
  const [prefs] = usePrefs();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const m = MOODS[e.mood - 1];
  const tagById = new Map(prefs.tags.map((x) => [x.id, x]));
  const time = new Date(e.ts).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
  const date = new Date(e.ts).toLocaleDateString(lang, { weekday: "short", day: "numeric", month: "short" });

  async function remove() {
    setError(null);
    try { await deleteEntry(e.id); setConfirming(false); } catch (err) { setError(dataMessage(t, err)); }
  }

  return (
    <li className="entry" style={{ ["--c" as string]: m.color }}>
      <span className="entry-face" aria-hidden="true">{m.face}</span>
      <div className="entry-body">
        <div className="entry-top">
          <strong>{t[m.key as keyof typeof t] as string}</strong>
          <span className="muted">{showDate ? `${date}, ${time}` : time}</span>
        </div>
        {(e.emotions.length > 0 || e.tags.length > 0) && (
          <p className="entry-words">
            {e.emotions.map((w) => word(lang, w)).join(", ")}
            {e.emotions.length > 0 && e.tags.length > 0 ? " · " : ""}
            {e.tags.map((id) => { const tg = tagById.get(id); return tg ? `${tg.icon} ${word(lang, tg.label)}` : null; }).filter(Boolean).join("  ")}
          </p>
        )}
        {e.note && <p className="entry-note">{e.note}</p>}
      </div>
      <div className="entry-actions">
        <button className="icon-btn" onClick={() => edit(e)} aria-label={t.edit}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" /></svg>
        </button>
        <button className="icon-btn" onClick={() => { setError(null); setConfirming(true); }} aria-label={t.delete}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" /></svg>
        </button>
      </div>
      <ConfirmDialog open={confirming} danger title={t.deleteEntryTitle} body={t.deleteEntryBody} confirmLabel={t.delete} cancelLabel={t.cancel}
        error={error} onClose={() => setConfirming(false)} onConfirm={remove} />
    </li>
  );
}
