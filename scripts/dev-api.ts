// Serves api/index.ts locally on :8787 (Vite proxies /api here). Reads .env.local when present.
import { serve } from "@hono/node-server";
import api from "../api/index.ts";

try { process.loadEnvFile(".env.local"); } catch { /* no .env.local: authenticated routes answer server_misconfigured */ }

const port = Number(process.env.PORT ?? 8787);
// 127.0.0.1 only: this process holds the project's real keys from .env.local and must not be reachable from the LAN.
serve({ fetch: api.fetch, port, hostname: "127.0.0.1" }, () => console.log(`rasa api on http://127.0.0.1:${port}`));
