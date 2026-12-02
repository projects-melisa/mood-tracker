import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { tpl } from "../i18n";
import { requestCode, verifyCode } from "../lib/auth";
import { OTP_LENGTH } from "../lib/internal";
import { useStore } from "../store";
import { authMessage } from "./errors";
import PrivacyLink from "./PrivacyLink";

type Step = { kind: "email" } | { kind: "code"; email: string };

/** Email, then the code from that email (OTP_LENGTH digits). Opening the link in the email signs in without this form. */
export default function Login() {
  const { t } = useStore();
  const [step, setStep] = useState<Step>({ kind: "email" });
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errId = useId(), sentId = useId();
  const codeInput = useRef<HTMLInputElement>(null);

  // The email field disappears when the code step starts, so focus goes to the code field instead of the page.
  useEffect(() => { if (step.kind === "code") codeInput.current?.focus(); }, [step.kind]);

  async function run(action: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await action(); } catch (e) { setError(authMessage(t, e)); } finally { setBusy(false); }
  }

  const sendCode = (to: string) => run(async () => { await requestCode(to); setStep({ kind: "code", email: to }); setCode(""); });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (step.kind === "email") void sendCode(email.trim());
    else if (code.length === OTP_LENGTH) void run(() => verifyCode(step.email, code));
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
          <p id={sentId} className="note" role="status">{tpl(t.codeSent, { email: step.email, n: OTP_LENGTH })}</p>
          <label className="field">
            <span className="legend">{tpl(t.codeLabel, { n: OTP_LENGTH })}</span>
            {/* No maxLength: the browser would cut a pasted "1234 5678" or "1234-5678" before the separators are removed below (WCAG 3.3.8). */}
            <input ref={codeInput} type="text" inputMode="numeric" autoComplete="one-time-code" pattern={`[0-9]{${OTP_LENGTH}}`} value={code}
              aria-invalid={error ? true : undefined} aria-describedby={error ? `${sentId} ${errId}` : sentId}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, OTP_LENGTH))}
              onPaste={(e) => {
                // A new code pasted over a full field replaces it, instead of being cut off at the old one.
                const digits = e.clipboardData.getData("text").replace(/\D/g, "");
                if (digits.length === OTP_LENGTH) { e.preventDefault(); setCode(digits); }
              }} />
          </label>
        </>
      )}

      {error && <p id={errId} className="form-error" role="alert">{error}</p>}

      <div className="actions start wrap">
        {step.kind === "email" ? (
          <button type="submit" className="btn primary" disabled={busy || !email.trim()}>{busy ? t.sendingCode : t.sendCode}</button>
        ) : (
          <>
            <button type="submit" className="btn primary" disabled={busy || code.length !== OTP_LENGTH}>{busy ? t.signingIn : t.signIn}</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => void sendCode(step.email)}>{t.resendCode}</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => { setStep({ kind: "email" }); setError(null); }}>{t.otherEmail}</button>
          </>
        )}
      </div>
      <p className="hint">{t.loginEmailNote} <PrivacyLink /></p>
    </form>
  );
}
