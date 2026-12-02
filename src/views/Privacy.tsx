import { useStore } from "../store";
import BackButton from "./BackButton";
import { renderMarkdown } from "./markdown";
import notice from "./privacy/privacy-notice.id.md?raw";

/** The privacy notice (PR-09). It ships inside the bundle, so it opens before sign-in and offline. */
export default function Privacy() {
  const { t } = useStore();

  return (
    <>
      <header className="head">
        <BackButton />
      </header>
      <article className="card prose">{renderMarkdown(notice)}</article>
      <p className="about">{t.privacyOffline}</p>
    </>
  );
}
