import { useStore } from "../store";
import { Icon } from "./Icon";

/** "Kembali" from a page you step into (privacy notice, summary) to the tab you came from. */
export default function BackButton() {
  const { t, goBack } = useStore();
  return (
    <button className="btn ghost small with-icon" onClick={goBack}>
      <Icon name="back" />
      {t.back}
    </button>
  );
}
