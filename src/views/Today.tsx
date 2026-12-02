import { LOCALE } from "../i18n";
import { useEntries } from "../lib/data";
import { dayKey } from "../lib/db";
import { stats } from "../stats";
import { useStore } from "../store";
import CheckIn from "./CheckIn";
import EntryRow from "./EntryRow";

export default function Today() {
  const { t, openHelp } = useStore();
  const { ready, entries } = useEntries();
  const h = new Date().getHours();
  const greet = h < 11 ? t.greetMorning : h < 17 ? t.greetAfternoon : t.greetEvening;
  const today = dayKey(Date.now());
  const todays = entries.filter((e) => dayKey(e.ts) === today).reverse();
  const s = stats(entries);

  return (
    <>
      <header className="head">
        <h1>{greet}</h1>
        <p className="sub">
          <time dateTime={today}>{new Date().toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" })}</time>
          {entries.length > 0 && <> · <strong>{s.streak}</strong> {t.streak} · <strong>{entries.length}</strong> {t.entries}</>}
        </p>
      </header>

      {s.lowStretch && (
        <aside className="card support" role="note">
          <h2>{t.supportTitle}</h2>
          <p>{t.supportBody}</p>
          <button className="btn primary" onClick={openHelp}>{t.supportLink}</button>
        </aside>
      )}

      <CheckIn />

      <section className="card">
        <h2>{t.todayEntries}</h2>
        {!ready ? <p className="muted">{t.loading}</p> : todays.length === 0 ? <p className="muted">{t.none}</p> : <ul className="entries">{todays.map((e) => <EntryRow key={e.id} e={e} />)}</ul>}
      </section>
    </>
  );
}
