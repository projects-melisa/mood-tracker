import { countCheckins, tpl } from "../i18n";
import { useEntries } from "../lib/data";
import { useStore } from "../store";
import Login from "./Login";

/**
 * The first screen for anyone not signed in (D30): Rasa needs an account. Signing in is not consent to sync; that question still
 * comes after, and "keep on this device only" still works. Check-ins already on this device are never touched here; the person
 * decides about them after signing in.
 */
export default function SignIn() {
  const { t } = useStore();
  const { ready, entries } = useEntries();
  return (
    <div className="signin">
      <header className="head signin-head">
        <p className="eyebrow">{t.signInEyebrow}</p>
        <h1>{t.signInTitle}</h1>
        <p className="sub">{t.signInLead}</p>
      </header>
      {ready && entries.length > 0 && (
        <p className="note signin-local">{tpl(t.signInLocalNote, { count: countCheckins(t, entries.length) })}</p>
      )}
      <section className="card signin-card" aria-label={t.signIn}>
        <Login />
      </section>
    </div>
  );
}
