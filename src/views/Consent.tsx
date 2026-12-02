import { useEffect, useId, useRef, useState } from "react";
import { giveConsent, useAuth } from "../lib/auth";
import { useStore } from "../store";
import { accountMessage } from "./errors";
import PrivacyLink from "./PrivacyLink";

/**
 * Shown after the first sign-in, and again when the consent version goes up. Nothing is sent to the
 * server before "Agree and sync" (PR-01); "Keep on this device only" keeps the whole app usable (PR-03).
 */
export default function Consent({ onDone }: { onDone: (result: "agreed" | "declined") => void }) {
  const { t, lang } = useStore();
  const auth = useAuth();
  const [age, setAge] = useState(false);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  // This screen replaces the page, so focus would otherwise be left on something that is gone.
  useEffect(() => { heading.current?.focus(); }, []);
  const [agreeBefore, agreeAfter] = t.consentAgree.split("{link}");

  async function accept() {
    setBusy(true); setError(null);
    try {
      await giveConsent({ locale: lang, ageConfirmed: age });
      onDone("agreed");
    } catch (e) {
      setError(accountMessage(t, e));
    } finally {
      setBusy(false);
    }
  }

  const rows: [string, string][] = [
    [t.consentWhatLabel, t.consentWhat], [t.consentWhyLabel, t.consentWhy], [t.consentWhereLabel, t.consentWhere],
    [t.consentHowLongLabel, t.consentHowLong], [t.consentControlLabel, t.consentControl],
  ];

  return (
    <section className="card consent" aria-labelledby={titleId}>
      <h1 id={titleId} ref={heading} tabIndex={-1} className="consent-title">{t.consentTitle}</h1>
      {auth.consent === "outdated" && <p className="note">{t.consentOutdated}</p>}
      <p>{t.consentIntro}</p>
      <dl className="consent-list">
        {rows.map(([label, text]) => (
          <div key={label}><dt>{label}</dt><dd>{text}</dd></div>
        ))}
      </dl>
      <p className="hint">{t.consentNotMedical} <PrivacyLink /></p>

      <label className="check">
        <input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} />
        <span>{t.consentAge}</span>
      </label>
      <label className="check">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        <span>{agreeBefore}<PrivacyLink />{agreeAfter}</span>
      </label>

      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="actions start wrap">
        <button className="btn primary" disabled={!age || !agree || busy} onClick={() => void accept()}>{busy ? t.consentSaving : t.consentAccept}</button>
        <button className="btn" disabled={busy} onClick={() => onDone("declined")}>{t.consentDecline}</button>
      </div>
    </section>
  );
}
