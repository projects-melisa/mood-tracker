// Runs the local API (scripts/dev-api.ts) and the Vite dev server together, both on this machine only.
// `npm run dev -- --lan` also exposes Vite on the network (e.g. to try the app on a phone); the API stays on 127.0.0.1.
import { spawn } from "node:child_process";

const run = (cmd, args) => spawn(cmd, args, { stdio: "inherit", shell: process.platform === "win32" });
const lan = process.argv.includes("--lan");
const procs = [run("node", ["--watch", "scripts/dev-api.ts"]), run("npx", ["vite", ...(lan ? ["--host"] : [])])];
const stop = () => { for (const p of procs) p.kill(); process.exit(); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
for (const p of procs) p.on("exit", (code) => { if (code) stop(); });
