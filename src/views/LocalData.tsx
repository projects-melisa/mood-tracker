import { useEffect, useState } from "react";
import { countCheckins, tpl } from "../i18n";
import { discardLocalData, localDataCount, uploadLocalData, useAuth } from "../lib/auth";
import { useStore } from "../store";
import { Dialog, ConfirmDialog } from "./Dialog";
import { accountMessage } from "./errors";
import { saveExport } from "./exportFiles";

/**
 * What to do with check-ins that were on this device before signing in (ARCHITECTURE.md §2.6, PR-06).
 * Nothing is uploaded until the user says so. Data that belongs to another account is never merged.
 */
export default function LocalDataDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useStore();
  const auth = useAuth();
  const [count, setCount] = useState<number | null>(null);
  const [step, setStep] = useState<"choose" | "discard">("choose");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep("choose"); setError(null);
    let live = true;
    void localDataCount().then((n) => { if (live) setCount(n); }).catch(() => { if (live) setCount(0); });
    return () => { live = false; };
  }, [open]);

  async function attempt(action: () => Promise<unknown>, then: () => void) {
    setBusy(true); setError(null);
    try { await action(); then(); } catch (e) { setError(accountMessage(t, e)); } finally { setBusy(false); }
  }
  const exportCopy = () => attempt(() => saveExport("json"), () => {});

  const exportButton = (
    <button type="button" className="btn" disabled={busy} onClick={() => void exportCopy()}>{t.exportCopy}</button>
  );

  if (auth.localDecision === "foreign") {
    return (
      <ConfirmDialog open={open} danger title={t.foreignTitle} body={t.foreignBody} confirmLabel={t.discardConfirm} cancelLabel={t.notNow}
        error={error} onClose={onClose} onConfirm={() => attempt(discardLocalData, onClose)}>
        <div className="actions start">{exportButton}</div>
      </ConfirmDialog>
    );
  }

  if (step === "discard") {
    return (
      <ConfirmDialog open={open} danger title={t.discardTitle} body={t.discardBody} confirmLabel={t.discardConfirm} cancelLabel={t.cancel}
        error={error} onClose={() => setStep("choose")} onConfirm={() => attempt(discardLocalData, onClose)}>
        <div className="actions start">{exportButton}</div>
      </ConfirmDialog>
    );
  }

  if (count === null) return null;
  return (
    <Dialog open={open} title={tpl(t.uploadTitle, { count: countCheckins(t, count) })} description={t.uploadBody} dismissible={!busy} onClose={onClose}>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="actions dialog-actions wrap">
        <button className="btn ghost" disabled={busy} onClick={onClose}>{t.notNow}</button>
        <button className="btn ghost" disabled={busy} onClick={() => setStep("discard")}>{t.dontUpload}</button>
        <button className="btn primary" disabled={busy} data-autofocus onClick={() => void attempt(uploadLocalData, onClose)}>{t.upload}</button>
      </div>
    </Dialog>
  );
}
