import { useStore } from "../store";
import { Dialog } from "./Dialog";

// Verify these before every release (RESEARCH.md §3.6): Healing119 is run by the Ministry of Health.
const HEALING119_TEL = "tel:119,8"; // 119, then extension 8
const HEALING119_WEB = "https://healing119.id";
const EMERGENCY_TEL = "tel:112";
const ABROAD = "https://findahelpline.com";

/** "Need help now?": free local crisis lines. Needs no account, no entries and no network to open. */
export default function Help({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useStore();
  return (
    <Dialog open={open} title={t.helpTitle} description={<p>{t.helpIntro}</p>} onClose={onClose}>
      <section className="help-service" aria-labelledby="help-119">
        <h3 id="help-119">{t.helpHealingName}</h3>
        <p>{t.helpHealingBody}</p>
        <a className="btn primary" href={HEALING119_TEL}>{t.helpHealingCall}</a>
        <p className="hint">{t.helpHealingHint}</p>
        <a className="link" href={HEALING119_WEB} target="_blank" rel="noopener noreferrer">{t.helpWhatsapp}</a>
      </section>
      <section className="help-service" aria-labelledby="help-112">
        <h3 id="help-112">{t.help112Name}</h3>
        <p>{t.help112Body}</p>
        <a className="btn danger-solid" href={EMERGENCY_TEL}>{t.help112Call}</a>
      </section>
      <p><a className="link" href={ABROAD} target="_blank" rel="noopener noreferrer">{t.helpAbroad}</a></p>
      <p className="hint">{t.helpNote}</p>
      <div className="actions">
        <button className="btn" onClick={onClose}>{t.close}</button>
      </div>
    </Dialog>
  );
}
