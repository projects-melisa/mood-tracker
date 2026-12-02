import type { Lang } from "../i18n";
import { usePrefs } from "../lib/prefs";
import { useStore } from "../store";
import { renderMarkdown } from "./markdown";
import en from "./privacy/privacy-notice.en.md?raw";
import id from "./privacy/privacy-notice.id.md?raw";

const NOTICE: Record<Lang, string> = { en, id };

/** The privacy notice (PR-09). It ships inside the bundle, so it opens before sign-in and offline. */
export default function Privacy() {
  const { t, lang, goBack } = useStore();
  const [, setPrefs] = usePrefs();

  return (
    <>
      <header className="head row-between">
        <button className="btn ghost small" onClick={goBack}>← {t.back}</button>
        <div className="seg small">
          {(["en", "id"] as Lang[]).map((l) => (
            <button key={l} lang={l} aria-pressed={lang === l} className={lang === l ? "on" : ""} onClick={() => setPrefs({ lang: l })}>
              {l === "en" ? "English" : "Bahasa Indonesia"}
            </button>
          ))}
        </div>
      </header>
      <article className="card prose" lang={lang}>{renderMarkdown(NOTICE[lang])}</article>
      <p className="about">{t.privacyOffline}</p>
    </>
  );
}
