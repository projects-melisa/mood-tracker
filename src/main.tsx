import "@fontsource-variable/atkinson-hyperlegible-next/wght.css";
import "@fontsource/young-serif/400.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { completeLinkSignIn } from "./lib/auth";
import { announceAuthLink } from "./lib/internal";
import { takeQuickFromUrl } from "./lib/notify";
import { registerSW, startPushDeviceSync } from "./lib/push";
import { startSync } from "./lib/sync";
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
// A device with reminders on keeps the server's copy of its reminder times, time zone and last check-in date current.
startPushDeviceSync();

// Opened by tapping a check-in reminder: the banner asks for the mood, and the address is cleaned before anything reads it.
takeQuickFromUrl();

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);

// A sign-in link opens the app with a one-time token in the address. The result is kept for takeAuthLinkResult() and
// announced as an event, because it can be ready before the UI listens.
void completeLinkSignIn().then((result) => {
  if (result !== "none") announceAuthLink(result);
});
startSync();
