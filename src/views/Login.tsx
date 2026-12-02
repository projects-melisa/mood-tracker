import { useId, useState, type FormEvent } from "react";
import { tpl } from "../i18n";
import { requestCode, verifyCode } from "../lib/auth";
import { useStore } from "../store";
import { authMessage } from "./errors";
import PrivacyLink from "./PrivacyLink";

type Step = { kind: "email" } | { kind: "code"; email: string };

/** Email, then the 6-digit code from that email. Opening the link in the email signs in without this form. */
export default function Login() {
  const { t } = useStore();
  const [step, setStep] = useState<Step>({ kind: "email" });
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errId = useId();

  async function run(action: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await action(); } catch (e) { setError(authMessage(t, e)); } finally { setBusy(false); }
  }

  const sendCode = (to: string) => run(async () => { await requestCode(to); setStep({ kind: "code", email: to }); setCode(""); });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (step.kind === "email") void sendCode(email.trim());
    else if (code.length === 6) void run(() => verifyCode(step.email, code));
  }

  return (
    <form onSubmit={submit} noValidate className="login">
      {step.kind === "email" ? (
        <label className="field">
          <span className="legend">{t.emailLabel}</span>
          <input type="email" inputMode="email" autoComplete="email" value={email} aria-invalid={error ? true : undefined}
            aria-describedby={error ? errId : undefined} onChange={(e) => setEmail(e.target.value)} />
        </label>
      ) : (
        <>
          <p className="note" role="status">{tpl(t.codeSent, { email: step.email })}</p>
          <label className="field">
            <span className="legend">{t.codeLabel}</span>
            <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
              aria-invalid={error ? true : undefined} aria-describedby={error ? errId : undefined}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
          </label>
        </>
      )}

      {error && <p id={errId} className="form-error" role="alert">{error}</p>}

      <div className="actions start wrap">
        {step.kind === "email" ? (
          <button type="submit" className="btn primary" disabled={busy || !email.trim()}>{busy ? t.sendingCode : t.sendCode}</button>
        ) : (
          <>
            <button type="submit" className="btn primary" disabled={busy || code.length !== 6}>{busy ? t.signingIn : t.signIn}</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => void sendCode(step.email)}>{t.resendCode}</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => { setStep({ kind: "email" }); setError(null); }}>{t.otherEmail}</button>
          </>
        )}
      </div>
      <p className="hint">{t.loginEmailNote} <PrivacyLink /></p>
    </form>
  );
}
