import { useEffect, useState } from "react";
import { isIos, isStandalone } from "../lib/push";

/**
 * Whether Rasa can be added to the home screen here, and how.
 * Chrome, Edge and Android hand over an install prompt (kept by src/main.tsx); iPhone and iPad have none,
 * so there the person adds it by hand from Safari's Share menu.
 */
/** Android browsers that hold back the install prompt (another browser, an emulator, Chrome still deciding) still have it in their menu. */
const isAndroid = () => /android/i.test(navigator.userAgent);

export function useInstall() {
  const [canPrompt, setCanPrompt] = useState(Boolean(window.__installPrompt));
  const [installed, setInstalled] = useState(isStandalone);
  useEffect(() => {
    const ready = () => setCanPrompt(true);
    const done = () => { setInstalled(true); setCanPrompt(false); };
    addEventListener("rasa:installable", ready);
    addEventListener("appinstalled", done);
    return () => { removeEventListener("rasa:installable", ready); removeEventListener("appinstalled", done); };
  }, []);

  async function install() {
    const ev = window.__installPrompt;
    if (!ev) return;
    try {
      await ev.prompt.call(ev);
      if ((await ev.userChoice).outcome === "accepted") setInstalled(true);
    } catch { /* the browser refused to show it a second time: treat it as used */ }
    window.__installPrompt = null;
    setCanPrompt(false);
  }

  return { installed, canPrompt, ios: isIos(), android: isAndroid(), install };
}
