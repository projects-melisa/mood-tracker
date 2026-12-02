import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { registerSW } from "./push";
import "./styles.css";

// Keep Chrome/Edge/Android's install prompt so Settings can offer an "Install app" button.
export type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
declare global { interface Window { __installPrompt?: InstallEvent | null } }
addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  window.__installPrompt = e as InstallEvent;
  dispatchEvent(new Event("rasa:installable"));
});
addEventListener("appinstalled", () => { window.__installPrompt = null; });

// In dev the service worker is still registered, so push can be tested on localhost.
void registerSW();

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
