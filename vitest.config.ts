import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Three projects so the time zone is explicit and DST cases are reproducible:
//   unit   jsdom, TZ=Asia/Jakarta (no DST, the default audience)
//   dst    jsdom, TZ=Europe/Berlin (DST), files in tests/unit/dst/
//   server node, files in tests/server/ and tests/contract/ (API function tests, web-push mocked)
//   integration node, tests/integration/ against the Supabase dev project; runs only with RASA_IT=1 (npm run test:it)
// Any other file can opt into node with a `// @vitest-environment node` docblock.
const shared = { plugins: [react()] };

export default defineConfig({
  test: {
    passWithNoTests: true,
    projects: [
      {
        ...shared,
        test: {
          name: "unit",
          environment: "jsdom",
          env: { TZ: "Asia/Jakarta" },
          include: ["tests/unit/**/*.test.{ts,tsx}"],
          exclude: ["tests/unit/dst/**"],
          setupFiles: ["tests/setup.ts"],
        },
      },
      {
        ...shared,
        test: {
          name: "dst",
          environment: "jsdom",
          env: { TZ: "Europe/Berlin" },
          include: ["tests/unit/dst/**/*.test.{ts,tsx}"],
          setupFiles: ["tests/setup.ts"],
        },
      },
      {
        ...shared,
        test: {
          name: "server",
          environment: "node",
          include: ["tests/server/**/*.test.ts", "tests/contract/**/*.test.ts"],
        },
      },
      {
        ...shared,
        test: {
          name: "integration",
          environment: "node",
          include: process.env.RASA_IT ? ["tests/integration/**/*.test.ts"] : [],
          testTimeout: 30_000,
          hookTimeout: 60_000,
          fileParallelism: false,
        },
      },
    ],
  },
});
