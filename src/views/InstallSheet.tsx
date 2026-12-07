import { useEffect, useState } from "react";
import { useStore } from "../store";
import { Icon } from "./Icon";
import { useInstall } from "./useInstall";

const SNOOZE_KEY = "rasa.install-snoozed";
const SNOOZE_MS = 14 * 24 * 3600_000;
const snoozed = () => {
  try { return Date.now() - Number(localStorage.getItem(SNOOZE_KEY) ?? 0) < SNOOZE_MS; } catch { return false; }
};

/**
 * Asks once in a while to add Rasa to the home screen, where it opens in one tap, works offline and can send reminders
 * (on iPhone, reminders only work there). A sheet above the tab bar, not a dialog: the check-in stays usable underneath.
 */
export default function InstallSheet({ hidden, beforeSignIn = false }: { hidden: boolean; beforeSignIn?: boolean }) {
  const { t } = useStore();
  const { installed, canPrompt, ios, android, install } = useInstall();
  const [dismissed, setDismissed] = useState(snoozed);
  // Wait a moment after the app opens, so the sheet does not land on top of the first look at the screen.
  const [settled, setSettled] = useState(false);
  useEffect(() => { const id = setTimeout(() => setSettled(true), 1200); return () => clearTimeout(id); }, []);

  if (installed || dismissed || hidden || !settled || !(canPrompt || ios || android)) return null;

  const later = () => {
    try { localStorage.setItem(SNOOZE_KEY, String(Date.now())); } catch { /* private mode: it comes back next launch */ }
    setDismissed(true);
  };

  return (
    <aside className="install-sheet no-print" aria-labelledby="install-title">
      <img className="install-icon" src="/icons/icon-192.png" alt="" width={44} height={44} />
      <div className="install-text">
        <h2 id="install-title">{t.installTitle}</h2>
        {canPrompt ? <p>{t.installBody}</p> : ios ? (
          <ol className="install-steps">
            <li><Icon name="share" />{t.installStepShare}</li>
            <li><Icon name="plusSquare" />{t.installStepAdd}</li>
          </ol>
        ) : (
          <ol className="install-steps">
            <li><Icon name="menu" />{t.installStepMenu}</li>
            <li><Icon name="plusSquare" />{t.installStepInstall}</li>
          </ol>
        )}
        {/* On iPhone the app on the home screen does not share Safari's sign-in. */}
        {beforeSignIn && ios && !canPrompt && <p className="install-note">{t.installSignInFirst}</p>}
        <div className="install-actions">
          {canPrompt && <button className="btn primary small" onClick={() => void install()}>{t.install}</button>}
          <button className="btn ghost small" onClick={later}>{t.notNow}</button>
        </div>
      </div>
      <button className="icon-btn install-close" onClick={later} aria-label={t.close}><Icon name="close" /></button>
    </aside>
  );
}
