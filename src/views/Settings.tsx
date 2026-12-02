import { useEffect, useRef, useState } from "react";
import { tpl, word, type Lang } from "../i18n";
import { useAuth } from "../lib/auth";
import { importFile, useEntries, wipeDevice } from "../lib/data";
import { usePrefs } from "../lib/prefs";
import { disablePush, enablePush, isIos, isStandalone, pushState, testPush, type PushState } from "../lib/push";
import { useStore } from "../store";
import Account from "./Account";
import { ConfirmDialog } from "./Dialog";
import { dataMessage, pushMessage } from "./errors";
import { saveExport } from "./exportFiles";
import PrivacyLink from "./PrivacyLink";

export default function Settings() {
  const { t, lang } = useStore();
  const [prefs, setPrefs] = usePrefs();
  const { entries } = useEntries();
  const auth = useAuth();
  const [push, setPush] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [reminderMsg, setReminderMsg] = useState<string | null>(null);
  const [reminderError, setReminderError] = useState<string | null>(null);
  const [dataMsg, setDataMsg] = useState<string | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [canInstall, setCanInstall] = useState(Boolean(window.__installPrompt));
  const [wiping, setWiping] = useState(false);
  const [wipeError, setWipeError] = useState<string | null>(null);
  const [newTag, setNewTag] = useState("");
  const file = useRef<HTMLInputElement>(null);

  // Reminders depend on the account, so look again after signing in or out.
  useEffect(() => {
    let live = true;
    pushState().then((s) => { if (live) setPush(s); }).catch((e) => { if (live) setReminderError(pushMessage(t, e)); });
    return () => { live = false; };
  }, [auth.status, auth.consent, t]);
  useEffect(() => {
    const on = () => setCanInstall(true);
    addEventListener("rasa:installable", on);
    return () => removeEventListener("rasa:installable", on);
  }, []);

  async function turnOn() {
    setBusy(true); setReminderMsg(null); setReminderError(null);
    try { await enablePush(); setPush("on"); setReminderMsg(t.pushOn); }
    catch (e) {
      setReminderError(pushMessage(t, e));
      setPush(await pushState().catch(() => null));
    }
    finally { setBusy(false); }
  }
  async function turnOff() {
    setBusy(true); setReminderMsg(null); setReminderError(null);
    try { await disablePush(); setPush("off"); } catch (e) { setReminderError(pushMessage(t, e)); }
    finally { setBusy(false); }
  }
  async function sendTest() {
    setReminderError(null);
    try { await testPush(); } catch (e) { setReminderError(pushMessage(t, e)); }
  }

  const setTime = (i: number, v: string) => setPrefs({ reminderTimes: prefs.reminderTimes.map((x, j) => (j === i ? v : x)) });

  async function exportAs(kind: "json" | "csv") {
    setDataError(null);
    try { await saveExport(kind); } catch (e) { setDataError(dataMessage(t, e)); }
  }
  async function importJson(f: File) {
    setDataMsg(null); setDataError(null);
    let data: unknown;
    try { data = JSON.parse(await f.text()); } catch { setDataError(t.dataErr.invalid_file); return; }
    try {
      const r = await importFile(data);
      setDataMsg(`${tpl(t.importDone, { imported: r.imported, skipped: r.skipped })}${r.tagsAdded ? ` ${tpl(t.importTags, { n: r.tagsAdded })}` : ""}`);
    } catch (e) { setDataError(dataMessage(t, e)); }
  }
  async function wipe() {
    setWipeError(null);
    try { await wipeDevice(); setWiping(false); } catch (e) { setWipeError(dataMessage(t, e)); }
  }
  async function showInstall() {
    const ev = window.__installPrompt;
    if (!ev) return;
    try { await ev.prompt.call(ev); } catch { /* the browser refused to show it a second time: treat it as used */ }
    window.__installPrompt = null;
    setCanInstall(false);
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

      <Account />

      <section className="card">
        <h2>{t.reminders}</h2>
        <p className="hint">{t.remindersHint}</p>
        <div className="times">
          {prefs.reminderTimes.map((time, i) => (
            <div key={i} className="time">
              <input type="time" value={time} aria-label={`${t.reminders} ${i + 1}`} onChange={(e) => e.target.value && setTime(i, e.target.value)} />
              {prefs.reminderTimes.length > 1 && (
                <button className="icon-btn" aria-label={`${t.remove} ${time}`} onClick={() => setPrefs({ reminderTimes: prefs.reminderTimes.filter((_, j) => j !== i) })}>×</button>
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
              <button className="btn ghost" disabled={busy} onClick={() => void turnOff()}>{t.disable}</button>
              <button className="btn" disabled={busy} onClick={() => void sendTest()}>{t.test}</button>
            </>
          ) : push === "off" ? (
            <button className="btn primary" disabled={busy} onClick={() => void turnOn()}>{t.enable}</button>
          ) : null}
        </div>
        {push === "unsupported" && <p className="note">{t.pushUnsupported}</p>}
        {push === "ios-needs-install" && <p className="note">{t.pushIosInstall}</p>}
        {push === "needs-account" && <p className="note">{t.pushNeedsAccount}</p>}
        {push === "denied" && <p className="note">{t.pushDenied}</p>}
        {/* Status regions are in the page before their text appears, so it is announced (WCAG 4.1.3). */}
        <div role="status">{reminderMsg && <p className="note">{reminderMsg}</p>}</div>
        {reminderError && <p className="form-error" role="alert">{reminderError}</p>}
      </section>

      <section className="card">
        <h2>{t.install}</h2>
        {isStandalone() ? <p className="muted">✓ {t.installed}</p> : (
          <>
            <p className="hint">{t.installHint}</p>
            {canInstall ? (
              <button className="btn primary" onClick={() => void showInstall()}>{t.install}</button>
            ) : isIos() ? <p className="note">{t.installIos}</p> : null}
          </>
        )}
      </section>

      <section className="card">
        <h2>{t.language} · {t.theme}</h2>
        <div className="seg">
          {(["en", "id"] as Lang[]).map((l) => <button key={l} lang={l} aria-pressed={prefs.lang === l} className={prefs.lang === l ? "on" : ""} onClick={() => setPrefs({ lang: l })}>{l === "en" ? "English" : "Bahasa Indonesia"}</button>)}
        </div>
        <div className="seg mt">
          {(["auto", "light", "dark"] as const).map((th) => (
            <button key={th} aria-pressed={prefs.theme === th} className={prefs.theme === th ? "on" : ""} onClick={() => setPrefs({ theme: th })}>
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
              {tag.icon} {word(lang, tag.label)}
              <button className="chip-x" aria-label={`${t.remove} ${word(lang, tag.label)}`} onClick={() => setPrefs({ tags: prefs.tags.filter((x) => x.id !== tag.id) })}>×</button>
            </span>
          ))}
        </div>
        <form className="inline-form" onSubmit={(e) => { e.preventDefault(); addTag(); }}>
          <input value={newTag} maxLength={30} placeholder={t.tagPlaceholder} aria-label={t.addTag} onChange={(e) => setNewTag(e.target.value)} />
          <button className="btn" type="submit">{t.addTag}</button>
        </form>
      </section>

      <section className="card">
        <h2>{t.data}</h2>
        <p className="hint">{t.dataHint}</p>
        <p className="hint">{entries.length} {t.entries}</p>
        <div className="actions start wrap">
          <button className="btn" onClick={() => void exportAs("json")}>{t.exportJson}</button>
          <button className="btn" onClick={() => void exportAs("csv")}>{t.exportCsv}</button>
          <button className="btn" onClick={() => file.current?.click()}>{t.importJson}</button>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importJson(f); e.target.value = ""; }} />
          <button className="btn danger" onClick={() => setWiping(true)}>{t.deleteAll}</button>
        </div>
        <div role="status">{dataMsg && <p className="note">{dataMsg}</p>}</div>
        {dataError && <p className="form-error" role="alert">{dataError}</p>}
      </section>

      <p className="about">{t.about}</p>
      <p className="about"><PrivacyLink /></p>

      <ConfirmDialog open={wiping} danger title={t.wipeTitle} body={t.wipeBody} confirmLabel={t.deleteAll} cancelLabel={t.cancel}
        confirmWord={t.deleteWord} typeLabel={tpl(t.typeToConfirm, { word: t.deleteWord })} error={wipeError} onClose={() => { setWiping(false); setWipeError(null); }} onConfirm={wipe} />
    </>
  );
}
