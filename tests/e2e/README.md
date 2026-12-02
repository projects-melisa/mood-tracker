# e2e: Rasa in a real Chrome

Scripts that drive Chrome over the DevTools protocol (no extra package) against the production build (`dist/`), the local API and the
Supabase project `ahwjgotjsmiiegetmpsy`. Nine scenarios: local mode, offline, sign-in/consent/upload/second device, pause sync,
withdraw consent, delete account, v1 data, reminders (real Web Push), PWA.

## Before you run
- macOS with Google Chrome (`CHROME_PATH` for another binary). The run starts its own Chrome with a temporary profile; your profile is not touched.
- `.env.local` of this project (`SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `CRON_SECRET`, …). Its values are never printed.
- `npm run build` with the same `.env.local`. The run refuses to start when `dist/` points at another Supabase project, contains more than
  one, or is older than `src/`/`public/` (`E2E_ALLOW_STALE_BUILD=1` overrides the last one on purpose).
- **Do not run it at the same time as `npm run test:it`, or a second e2e run.** Both use `@rasa.test` users in the same project. This run
  only deletes its own users (`e2e-<run id>-…@rasa.test`), but scenario 08 runs the reminder cron, which claims the due reminders of every
  user in the project, so it stops unless its user is the only one there.
- The project is meant to become production: run the whole suite only before launch, or against a development project.

## Run
```
npm run build
E2E_OUT=<folder> node tests/e2e/run.mjs            # all scenarios; evidence in <folder>
E2E_OUT=<folder> node tests/e2e/run.mjs 04 08      # only scenarios whose file name starts with 04 or 08
E2E_HEADED=1 …                                      # a visible Chrome window
E2E_PORT=4181 …                                     # another port for the app (default 4180; a busy port is an error)
```
The API of the run starts on a random free port and is stopped at the end. The run exits with 0 (all passed), 1 (a scenario failed) or 2
(it could not start or the cleanup is incomplete). Ctrl-C stops Chrome and the servers and removes this run's users.

## Leftover test users
The run removes its own users (`e2e-<run id>-…@rasa.test`) at the end, also after a failure or a first Ctrl-C (a second Ctrl-C gives up at
once and prints the run id). If a run was killed (second Ctrl-C, `kill -9`, power loss), its users stay. Remove them with
`RASA_IT_TARGET=dev node tests/integration/cleanup.ts`: it deletes **every** `*@rasa.test` user and prints the remaining counts, so do not run it while
`npm run test:it` or another e2e run is going. A finished run prints `cleanup: 0 users of this run … left` and writes the counts to `e2e-results.json`.

## What is kept out of the output
Sign-in codes, link tokens, keys and the cron secret are redacted from everything printed or written (`lib/redact.mjs`), also in the failure
paths; page addresses are written without their query; code fields are drawn as dots in screenshots.

## Checking the tooling without Supabase
`node tests/e2e/selftest.mjs` (add `E2E_SELFTEST_CHROME=1` to also start Chrome: the screenshot mask under the production CSP, and one Web Push subscription). It creates no user and sends no request to Supabase.
