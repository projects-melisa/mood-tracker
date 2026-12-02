import { useEffect, useRef, useState } from "react";
import { allEntries, clearEntries, importEntries } from "../db";
import { word, type Lang } from "../i18n";
import { MOODS } from "../moods";
import { disablePush, enablePush, isIos, isStandalone, pushState, testPush, updatePush, type PushState } from "../push";
import { useStore } from "../store";

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export default function Settings() {
  const { t, prefs, setPrefs, reload, entries } = useStore();
  const [push, setPush] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [canInstall, setCanInstall] = useState(Boolean(window.__installPrompt));
  const [newTag, setNewTag] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const reminderPrefs = { times: prefs.reminderTimes, lang: prefs.lang, skipIfLogged: prefs.skipIfLogged };

  useEffect(() => { void pushState().then(setPush); }, []);
  useEffect(() => {
    const on = () => setCanInstall(true);
    addEventListener("rasa:installable", on);
    return () => removeEventListener("rasa:installable", on);
  }, []);

  // Keep the server in sync when times, language or the skip option change.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (push === "on") void updatePush(reminderPrefs).catch(() => setMsg(t.pushServerDown));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.reminderTimes.join(), prefs.lang, prefs.skipIfLogged]);

  async function turnOn() {
    setBusy(true); setMsg("");
    try { await enablePush(reminderPrefs); setPush("on"); setMsg(t.pushOn); }
    catch (e) { setMsg((e as Error).message === "denied" ? t.pushDenied : t.pushServerDown); setPush(await pushState()); }
    finally { setBusy(false); }
  }
  async function turnOff() { setBusy(true); await disablePush(); setPush("off"); setMsg(""); setBusy(false); }

  const setTime = (i: number, v: string) => setPrefs({ reminderTimes: prefs.reminderTimes.map((x, j) => (j === i ? v : x)) });

  async function exportJson() {
    download(`rasa-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: "rasa", version: 1, tags: prefs.tags, entries: await allEntries() }, null, 2), "application/json");
  }
  async function exportCsv() {
    const tagName = new Map(prefs.tags.map((x) => [x.id, x.label]));
    const rows = [["date", "time", "mood", "mood_label", "energy", "emotions", "activities", "note"]];
    for (const e of await allEntries()) {
      const d = new Date(e.ts);
      rows.push([d.toISOString().slice(0, 10), d.toTimeString().slice(0, 5), String(e.mood), MOODS[e.mood - 1].key, e.energy ? ["low", "medium", "high"][e.energy - 1] : "",
        e.emotions.join("; "), e.tags.map((id) => tagName.get(id) ?? id).join("; "), e.note]);
    }
    download(`rasa-${new Date().toISOString().slice(0, 10)}.csv`, rows.map((r) => r.map(csvCell).join(",")).join("\n"), "text/csv");
  }
  async function importJson(f: File) {
    try {
      const data = JSON.parse(await f.text());
      if (Array.isArray(data?.tags)) {
        const known = new Set(prefs.tags.map((x) => x.id));
        setPrefs({ tags: [...prefs.tags, ...data.tags.filter((x: { id?: string }) => x?.id && !known.has(x.id))] });
      }
      const n = await importEntries(data);
      await reload();
      setMsg(`${t.imported}: ${n}`);
    } catch { setMsg("✗ JSON"); }
  }
  async function wipe() {
    if (prompt(t.confirmDelete) !== "DELETE") return;
    await clearEntries(); await reload();
  }
  function addTag() {
    const label = newTag.trim();
    if (!label) return;
    const m = label.match(/^(\p{Extended_Pictographic}️?)\s*(.*)$/u);
    setPrefs({ tags: [...prefs.tags, { id: `c-${crypto.randomUUID().slice(0, 8)}`, icon: m?.[1] ?? "•", label: (m?.[2] || label).toLowerCase(), group: "custom" }] });
    setNewTag("");
  }

  return (
    <>
      <header className="head"><h1>{t.settings}</h1></header>

      <section className="card">
        <h2>{t.reminders}</h2>
        <p className="hint">{t.remindersHint}</p>
        <div className="times">
          {prefs.reminderTimes.map((time, i) => (
            <div key={i} className="time">
              <input type="time" value={time} aria-label={`${t.reminders} ${i + 1}`} onChange={(e) => e.target.value && setTime(i, e.target.value)} />
              {prefs.reminderTimes.length > 1 && (
                <button className="icon-btn" aria-label={t.remove} onClick={() => setPrefs({ reminderTimes: prefs.reminderTimes.filter((_, j) => j !== i) })}>×</button>
              )}
            </div>
          ))}
          {prefs.reminderTimes.length < 6 && (
            <button className="btn ghost small" onClick={() => setPrefs({ reminderTimes: [...prefs.reminderTimes, "12:30"] })}>+ {t.addTime}</button>
          )}
        </div>
        <label className="check">
          <input type="checkbox" checked={prefs.skipIfLogged} onChange={(e) => setPrefs({ skipIfLogged: e.target.checked })} />
          <span>{t.skipIfLogged}</span>
        </label>
        <div className="actions start">
          {push === "on" ? (
            <>
              <button className="btn ghost" disabled={busy} onClick={turnOff}>{t.disable}</button>
              <button className="btn" disabled={busy} onClick={() => testPush().catch(() => setMsg(t.pushServerDown))}>{t.test}</button>
            </>
          ) : push === "off" ? (
            <button className="btn primary" disabled={busy} onClick={turnOn}>{t.enable}</button>
          ) : null}
        </div>
        {push === "unsupported" && <p className="note">{t.pushUnsupported}</p>}
        {push === "ios-needs-install" && <p className="note">{t.pushIosInstall}</p>}
        {push === "denied" && <p className="note">{t.pushDenied}</p>}
        {msg && <p className="note" role="status">{msg}</p>}
      </section>

      <section className="card">
        <h2>{t.install}</h2>
        {isStandalone() ? <p className="muted">✓ {t.installed}</p> : (
          <>
            <p className="hint">{t.installHint}</p>
            {canInstall ? (
              <button className="btn primary" onClick={async () => { await window.__installPrompt?.prompt(); window.__installPrompt = null; setCanInstall(false); }}>{t.install}</button>
            ) : isIos() ? <p className="note">{t.installIos}</p> : null}
          </>
        )}
      </section>

      <section className="card">
        <h2>{t.language} · {t.theme}</h2>
        <div className="seg">
          {(["en", "id"] as Lang[]).map((l) => <button key={l} className={prefs.lang === l ? "on" : ""} onClick={() => setPrefs({ lang: l })}>{l === "en" ? "English" : "Bahasa Indonesia"}</button>)}
        </div>
        <div className="seg mt">
          {(["auto", "light", "dark"] as const).map((th) => (
            <button key={th} className={prefs.theme === th ? "on" : ""} onClick={() => setPrefs({ theme: th })}>
              {{ auto: t.themeAuto, light: t.themeLight, dark: t.themeDark }[th]}
            </button>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>{t.tags}</h2>
        <div className="chips">
          {prefs.tags.map((tag) => (
            <span key={tag.id} className="chip static">
              {tag.icon} {word(prefs.lang, tag.label)}
              <button className="chip-x" aria-label={`${t.remove} ${tag.label}`} onClick={() => setPrefs({ tags: prefs.tags.filter((x) => x.id !== tag.id) })}>×</button>
            </span>
          ))}
        </div>
        <form className="inline-form" onSubmit={(e) => { e.preventDefault(); addTag(); }}>
          <input value={newTag} maxLength={30} placeholder="🎸 guitar" aria-label={t.addTag} onChange={(e) => setNewTag(e.target.value)} />
          <button className="btn" type="submit">{t.addTag}</button>
        </form>
      </section>

      <section className="card">
        <h2>{t.data}</h2>
        <p className="hint">{t.dataHint} ({entries.length} {t.entries})</p>
        <div className="actions start wrap">
          <button className="btn" onClick={exportJson}>{t.exportJson}</button>
          <button className="btn" onClick={exportCsv}>{t.exportCsv}</button>
          <button className="btn" onClick={() => file.current?.click()}>{t.importJson}</button>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importJson(f); e.target.value = ""; }} />
          <button className="btn danger" onClick={wipe}>{t.deleteAll}</button>
        </div>
      </section>

      <p className="about">{t.about}</p>
    </>
  );
}
