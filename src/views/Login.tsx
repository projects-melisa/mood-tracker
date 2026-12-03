import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { tpl } from "../i18n";
import { PASSWORD_MAX, PASSWORD_MIN, registerWithPassword, signInWithGoogle, signInWithPassword } from "../lib/auth";
import { useStore } from "../store";
import { authMessage } from "./errors";
import PrivacyLink from "./PrivacyLink";

type Mode = "choose" | "signin" | "register";

/** Google's "G" in its own colours, as Google's sign-in branding asks. Decorative: the button says "Masuk dengan Google". */
function GoogleMark() {
  return (
    <svg className="google-mark" viewBox="0 0 48 48" width="20" height="20" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/** A password field with a button that shows what was typed, so a long password can be checked before it is sent. */
export function PasswordField(props: {
  label: string; value: string; onChange: (v: string) => void; autoComplete: "current-password" | "new-password";
  hintId?: string; errorId?: string; invalid?: boolean;
}) {
  const { t } = useStore();
  const [shown, setShown] = useState(false);
  const id = useId();
  const described = [props.hintId, props.invalid ? props.errorId : undefined].filter(Boolean).join(" ") || undefined;
  // The button is outside the label, so the field's name stays the label alone; its own name starts with what it shows (2.5.3).
  return (
    <div className="field">
      <label className="legend" htmlFor={id}>{props.label}</label>
      <span className="password-row">
        <input id={id} type={shown ? "text" : "password"} autoComplete={props.autoComplete} value={props.value}
          maxLength={PASSWORD_MAX} spellCheck={false} autoCapitalize="none" aria-invalid={props.invalid ? true : undefined}
          aria-describedby={described} onChange={(e) => props.onChange(e.target.value)} />
        <button type="button" className="btn ghost small reveal" aria-pressed={shown} aria-label={`${t.showPassword} ${props.label.toLocaleLowerCase("id-ID")}`}
          onClick={() => setShown(!shown)}>{t.showPassword}</button>
      </span>
    </div>
  );
}

/**
 * Google first: one tap to Google's own sign-in page, which sends the person back signed in. An email and a password kept by
 * Rasa (D29) are the other way in, one tap further; nothing is emailed, so the form says plainly that a lost password cannot
 * be reset yet.
 */
export default function Login() {
  const { t } = useStore();
  const [mode, setMode] = useState<Mode>("choose");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"google" | "password" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const errId = useId(), ruleId = useId();
  const emailInput = useRef<HTMLInputElement>(null);
  const register = mode === "register";

  // The field that just appeared takes focus, so the person is not left on a button that is gone.
  useEffect(() => { if (mode !== "choose") emailInput.current?.focus(); }, [mode]);

  async function run(kind: "google" | "password", action: () => Promise<void>) {
    setBusy(kind); setError(null);
    try { await action(); } catch (e) { setError(authMessage(t, e)); } finally { setBusy(null); }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || mode === "choose") return;
    void run("password", () => (register ? registerWithPassword : signInWithPassword)(email, password));
  }

  // While the browser is on its way to Google the button stays busy; if it comes back with an error, it is shown here.
  const google = () => run("google", async () => { await signInWithGoogle(); await new Promise(() => undefined); });
  const switchTo = (next: Mode) => { setMode(next); setError(null); };

  return (
    <form onSubmit={submit} noValidate className="login">
      <button type="button" className="btn google" disabled={busy !== null} onClick={() => void google()}>
        <GoogleMark />{busy === "google" ? t.signingInGoogle : t.signInGoogle}
      </button>

      {mode === "choose" ? (
        <button type="button" className="link login-alt" onClick={() => switchTo("signin")}>{t.signInEmailInstead}</button>
      ) : (
        <>
          <label className="field">
            <span className="legend">{t.emailLabel}</span>
            <input ref={emailInput} type="email" inputMode="email" autoComplete={register ? "email" : "username"} value={email}
              spellCheck={false} autoCapitalize="none" aria-invalid={error ? true : undefined} aria-describedby={error ? errId : undefined}
              onChange={(e) => setEmail(e.target.value)} />
          </label>
          <PasswordField label={t.passwordLabel} value={password} onChange={setPassword} invalid={Boolean(error)} errorId={errId}
            autoComplete={register ? "new-password" : "current-password"} hintId={register ? ruleId : undefined} />
          {register && (
            <div id={ruleId} className="hint-block">
              <p className="hint">{tpl(t.passwordRule, { n: PASSWORD_MIN })}</p>
              <p className="hint">{t.registerNote}</p>
            </div>
          )}
        </>
      )}

      {error && <p id={errId} className="form-error" role="alert">{error}</p>}

      {mode !== "choose" && (
        <div className="actions start wrap">
          <button type="submit" className="btn primary" disabled={busy !== null || !email.trim() || !password}>
            {busy === "password" ? (register ? t.creatingAccount : t.signingIn) : register ? t.createAccount : t.signIn}
          </button>
          <button type="button" className="link login-alt" disabled={busy !== null} onClick={() => switchTo(register ? "signin" : "register")}>
            {register ? t.toSignIn : t.toRegister}
          </button>
        </div>
      )}
      <p className="hint">{mode === "choose" ? t.loginGoogleNote : t.loginEmailNote} <PrivacyLink /></p>
    </form>
  );
}
