import { tpl, LOCALE } from "../i18n";
import { useEntries } from "../lib/data";
import { dayKey } from "../lib/db";
import { stats } from "../stats";
import { useStore } from "../store";
import CheckIn from "./CheckIn";
import EntryRow from "./EntryRow";
import Kain from "./Kain";

export default function Today() {
  const { t, openHelp } = useStore();
  const { ready, entries } = useEntries();
  const h = new Date().getHours();
  const greet = h < 11 ? t.greetMorning : h < 15 ? t.greetMidday : h < 18 ? t.greetAfternoon : t.greetEvening;
  const today = dayKey(Date.now());
  const todays = entries.filter((e) => dayKey(e.ts) === today).reverse();
  const s = stats(entries);
  const doneToday = todays.length > 0;

  return (
    <>
      <header className="head">
        <p className="eyebrow"><time dateTime={today}>{new Date().toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" })}</time></p>
        <h1>{greet}</h1>
        {entries.length > 0 && (
          <p className="sub">
            {doneToday ? tpl(t.headDone, { n: s.streak }) : s.streak > 0 ? tpl(t.headKeep, { n: s.streak }) : t.headReturn}
          </p>
        )}
      </header>

      {s.lowStretch && (
        <aside className="card support" role="note">
          <h2>{t.supportTitle}</h2>
          <p>{t.supportBody}</p>
          <button className="btn primary" onClick={openHelp}>{t.supportLink}</button>
        </aside>
      )}

      <CheckIn />

      {ready && <Kain entries={entries} />}

      <section className="card today-list">
        <h2>{t.todayEntries}</h2>
        {!ready ? <p className="muted">{t.loading}</p> : todays.length === 0 ? <p className="muted">{t.none}</p> : <ul className="entries">{todays.map((e) => <EntryRow key={e.id} e={e} />)}</ul>}
      </section>
    </>
  );
}
