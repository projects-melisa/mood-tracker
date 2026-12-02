import { useStore } from "../store";

/** Link to the privacy notice. It is a real link (works with a middle click) but opens the in-app page. */
export default function PrivacyLink() {
  const { t, go } = useStore();
  return (
    <a className="link" href="/?tab=privacy" onClick={(e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      go("privacy");
    }}>{t.privacyLink}</a>
  );
}
