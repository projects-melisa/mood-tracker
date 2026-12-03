import { useEffect, useId, useState, type FormEvent } from "react";
import { countCheckins, LOCALE, tpl } from "../i18n";
import { AccountError, PASSWORD_MIN, changePassword, deleteAccount, forgetServerData, localDataCount, signOut, useAuth } from "../lib/auth";
import { useEntries } from "../lib/data";
import { setSyncPaused, syncNow, useSyncStatus } from "../lib/sync";
import { useStore } from "../store";
import { ConfirmDialog } from "./Dialog";
import { accountMessage, authMessage, genericMessage } from "./errors";
import { saveExport } from "./exportFiles";
import LocalDataDialog from "./LocalData";
import Login, { PasswordField } from "./Login";
import PrivacyLink from "./PrivacyLink";

function ago(ts: number) {
  const minutes = Math.round((ts - Date.now()) / 60_000);
  const rtf = new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto" });
  if (Math.abs(minutes) < 60) return rtf.format(minutes, "minute");
  if (Math.abs(minutes) < 60 * 24) return rtf.format(Math.round(minutes / 60), "hour");
  return rtf.format(Math.round(minutes / 1440), "day");
}

export default function Account() {
  const { t } = useStore();
  const auth = useAuth();
  return (
    <section className="card account" aria-labelledby="account-title">
      <h2 id="account-title">{t.accountTitle}</h2>
      {auth.status === "unconfigured" && <p className="muted">{t.accountUnconfigured}</p>}
      {auth.status === "loading" && <p className="muted">{t.loading}</p>}
      {auth.status === "signed-out" && (<><p className="hint">{t.accountIntro}</p><Login /></>)}
      {auth.status === "signed-in" && <SignedIn />}
      {/* Signed out, the sign-in form carries the link under its email note; one link per card. */}
      {(auth.status === "unconfigured" || auth.status === "loading") && <p className="hint mt"><PrivacyLink /></p>}
    </section>
  );
}

type DialogName = "signout" | "withdraw" | "delete" | "local" | null;

function SignedIn() {
  const { t, openConsent } = useStore();
  const auth = useAuth();
  const sync = useSyncStatus();
  const { entries } = useEntries();
  const [dialog, setDialog] = useState<DialogName>(null);
  const [error, setError] = useState<string | null>(null);
  const wipeId = useId();
  const [wipe, setWipe] = useState(true);
  const [pendingWarning, setPendingWarning] = useState(false);
  const [localCount, setLocalCount] = useState<number | null>(null);

  const given = auth.consent === "given";
  const hasLocalQuestion = auth.localDecision !== "none";
  // `paused` is the engine's own flag. "disabled" alone also means signed out, no consent, or an unanswered upload question.
  const paused = sync.paused;
  const [syncError, setSyncError] = useState<string | null>(null);
  const syncAction = (action: () => Promise<unknown>) => {
    setSyncError(null);
    void action().catch(() => setSyncError(genericMessage(t)));
  };
  // The sync queue only counts what is waiting to go up. Without consent, or while the device-data question is open,
  // nothing has been queued and nothing is on the server, so every check-in on the device counts as "not saved".
  const unsaved = given && !hasLocalQuestion ? sync.pending : entries.length;

  useEffect(() => {
    if (auth.localDecision !== "pending") return;
    let live = true;
    void localDataCount().then((n) => { if (live) setLocalCount(n); }).catch(() => {});
    return () => { live = false; };
  }, [auth.localDecision]);

  const close = () => { setDialog(null); setError(null); setPendingWarning(false); };
  const open = (d: DialogName) => { setError(null); setWipe(true); setDialog(d); };

  async function doSignOut(discardPending: boolean) {
    setError(null);
    try {
      await signOut({ wipeDevice: wipe, discardPending });
      close();
    } catch (e) {
      if (e instanceof AccountError && e.code === "pending_changes") setPendingWarning(true);
      else setError(accountMessage(t, e));
    }
  }

  async function guarded(action: () => Promise<unknown>) {
    setError(null);
    try { await action(); close(); } catch (e) { setError(accountMessage(t, e)); }
  }

  async function exportCopy() {
    setError(null);
    try { await saveExport("json"); } catch (e) { setError(accountMessage(t, e)); }
  }
  const exportButton = (
    <div className="actions start">
      <button type="button" className="btn" onClick={() => void exportCopy()}>{pendingWarning ? t.exportFirst : t.exportCopy}</button>
    </div>
  );

  return (
    <>
      <p><strong>{tpl(t.signedInAs, { email: auth.email ?? "" })}</strong></p>

      <div className="stack">
        {!given ? (
          <>
            <p>{t.syncOffNoConsent}</p>
            <div className="actions start"><button className="btn primary" onClick={openConsent}>{t.turnOnSync}</button></div>
          </>
        ) : (
          <>
            <p role="status">
              {paused ? t.syncPaused
                : sync.state === "syncing" ? t.syncSyncing
                : sync.state === "offline" ? t.syncOffline
                : sync.state === "error" ? t.syncError
                : hasLocalQuestion ? t.syncDisabled
                : sync.state === "disabled" ? t.syncDisabled
                : t.syncIdle}
            </p>
            {sync.state === "error" && sync.errorCode && <p className="note">{t.syncErr[sync.errorCode]}</p>}
            {sync.lastSyncedAt && <p className="hint">{tpl(t.lastSynced, { time: ago(sync.lastSyncedAt) })}</p>}
            {sync.pending > 0 && <p className="note">{tpl(t.pendingSync, { count: countCheckins(t, sync.pending) })}</p>}
            {paused && <p className="hint">{t.pauseHint}</p>}
            <div className="actions start wrap">
              {!hasLocalQuestion && !paused && <button className="btn" disabled={sync.state === "syncing"} onClick={() => syncAction(syncNow)}>{t.syncNow}</button>}
              {!hasLocalQuestion && (
                <button className="btn" onClick={() => syncAction(() => setSyncPaused(!paused))}>{paused ? t.resumeSync : t.pauseSync}</button>
              )}
            </div>
            {syncError && <p className="form-error" role="alert">{syncError}</p>}
          </>
        )}

        {hasLocalQuestion && (
          <div className="note">
            <p>{auth.localDecision === "foreign" ? t.foreignTitle : localCount !== null ? tpl(t.localDataNote, { count: countCheckins(t, localCount) }) : t.loading}</p>
            <div className="actions start"><button className="btn small" onClick={() => open("local")}>{t.handleLocalData}</button></div>
          </div>
        )}
      </div>

      {auth.passwordAccount && <ChangePassword />}

      <div className="actions start wrap mt">
        <button className="btn" onClick={() => open("signout")}>{t.signOut}</button>
        {auth.consent !== "none" && <button className="btn danger" onClick={() => open("withdraw")}>{t.withdraw}</button>}
        <button className="btn danger" onClick={() => open("delete")}>{t.deleteAccount}</button>
      </div>

      <ConfirmDialog open={dialog === "signout" && !pendingWarning} title={t.signOutTitle} body={t.signOutBody} confirmLabel={t.signOut} cancelLabel={t.cancel}
        error={error} onClose={close} onConfirm={() => doSignOut(false)}>
        <div className="check">
          <input id={`${wipeId}-box`} type="checkbox" checked={wipe} aria-describedby={`${wipeId}-hint`} onChange={(e) => setWipe(e.target.checked)} />
          <div>
            <label htmlFor={`${wipeId}-box`}>{t.wipeOnSignOut}</label>
            <small id={`${wipeId}-hint`} className="hint block">{t.wipeOnSignOutHint}</small>
          </div>
        </div>
      </ConfirmDialog>

      <ConfirmDialog open={dialog === "signout" && pendingWarning} danger title={t.pendingTitle} body={tpl(t.pendingBody, { count: countCheckins(t, unsaved) })}
        confirmLabel={t.signOutAnyway} cancelLabel={t.cancel} error={error} onClose={close} onConfirm={() => doSignOut(true)}>
        {exportButton}
      </ConfirmDialog>

      <ConfirmDialog open={dialog === "withdraw"} danger title={t.withdrawTitle} body={t.withdrawBody} confirmLabel={t.withdrawConfirm} cancelLabel={t.cancel}
        error={error} onClose={close} onConfirm={() => guarded(forgetServerData)} />

      <ConfirmDialog open={dialog === "delete"} danger title={t.deleteAccountTitle} body={t.deleteAccountBody} confirmLabel={t.deleteAccount} cancelLabel={t.cancel}
        confirmWord={t.deleteWord} typeLabel={tpl(t.typeToConfirm, { word: t.deleteWord })} error={error} onClose={close} onConfirm={() => guarded(deleteAccount)}>
        {exportButton}
      </ConfirmDialog>

      <LocalDataDialog open={dialog === "local"} onClose={close} />
    </>
  );
}

/** Only for an account signed in with a password kept by Rasa (D29). Google accounts change nothing here. */
function ChangePassword() {
  const { t } = useStore();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const errId = useId(), ruleId = useId();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null); setDone(false);
    try { await changePassword(current, next); setDone(true); setCurrent(""); setNext(""); }
    catch (err) { setError(authMessage(t, err)); }
    finally { setBusy(false); }
  }

  return (
    <form className="inline-form stacked mt" onSubmit={(e) => void submit(e)} noValidate aria-labelledby={`${ruleId}-title`}>
      <h3 id={`${ruleId}-title`} className="subhead">{t.changePassword}</h3>
      <PasswordField label={t.currentPasswordLabel} value={current} onChange={setCurrent} autoComplete="current-password" invalid={Boolean(error)} errorId={errId} />
      <PasswordField label={t.newPasswordLabel} value={next} onChange={setNext} autoComplete="new-password" hintId={ruleId} invalid={Boolean(error)} errorId={errId} />
      <p id={ruleId} className="hint">{tpl(t.passwordRule, { n: PASSWORD_MIN })}</p>
      <button className="btn" type="submit" disabled={busy || !current || !next}>{busy ? t.savingPassword : t.savePassword}</button>
      {error && <p id={errId} className="form-error" role="alert">{error}</p>}
      {/* Already in the page when the text arrives, so a screen reader announces it (WCAG 4.1.3). */}
      <div role="status">{done && <p className="note">{t.passwordChanged}</p>}</div>
    </form>
  );
}
