// Serves api/index.ts locally on :8787 (Vite proxies /api here). Reads .env.local when present.
import { serve } from "@hono/node-server";
import api from "../api/index.ts";

try { process.loadEnvFile(".env.local"); } catch { /* no .env.local: authenticated routes answer server_misconfigured */ }

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: api.fetch, port }, () => console.log(`rasa api on http://localhost:${port}`));
