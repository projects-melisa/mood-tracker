import { deleteEntry, type Entry } from "../db";
import { word } from "../i18n";
import { MOODS } from "../moods";
import { useStore } from "../store";

export default function EntryRow({ e, showDate = false }: { e: Entry; showDate?: boolean }) {
  const { t, prefs, edit, reload } = useStore();
  const m = MOODS[e.mood - 1];
  const tagById = new Map(prefs.tags.map((x) => [x.id, x]));
  const time = new Date(e.ts).toLocaleTimeString(prefs.lang, { hour: "2-digit", minute: "2-digit" });
  const date = new Date(e.ts).toLocaleDateString(prefs.lang, { weekday: "short", day: "numeric", month: "short" });

  return (
    <li className="entry" style={{ ["--c" as string]: m.color }}>
      <span className="entry-face" aria-hidden="true">{m.face}</span>
      <div className="entry-body">
        <div className="entry-top">
          <strong>{t[m.key as keyof typeof t]}</strong>
          <span className="muted">{showDate ? `${date}, ${time}` : time}</span>
        </div>
        {(e.emotions.length > 0 || e.tags.length > 0) && (
          <p className="entry-words">
            {e.emotions.map((w) => word(prefs.lang, w)).join(", ")}
            {e.emotions.length > 0 && e.tags.length > 0 ? " · " : ""}
            {e.tags.map((id) => { const tg = tagById.get(id); return tg ? `${tg.icon} ${word(prefs.lang, tg.label)}` : null; }).filter(Boolean).join("  ")}
          </p>
        )}
        {e.note && <p className="entry-note">{e.note}</p>}
      </div>
      <div className="entry-actions">
        <button className="icon-btn" onClick={() => edit(e)} aria-label={t.edit}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" /></svg>
        </button>
        <button className="icon-btn" onClick={async () => { if (confirm(`${t.delete}?`)) { await deleteEntry(e.id); await reload(); } }} aria-label={t.delete}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" /></svg>
        </button>
      </div>
    </li>
  );
}
