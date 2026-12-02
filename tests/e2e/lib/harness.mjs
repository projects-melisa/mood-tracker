// Records steps, checks and evidence for one scenario. A failed check is recorded and the scenario goes on (soft assert);
// an exception inside `step` is recorded as a failed step and stops the scenario, because what follows would be meaningless.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { redact, redactJson } from "./redact.mjs";

// Set through the CSSOM (element.style.setProperty), not with a <style> element or a style attribute: the app's CSP (style-src 'self')
// blocks those, and a screenshot helper must not cause a violation that the scenarios then report.
export const MASK_CODE_INPUT = `(() => { for (const el of document.querySelectorAll("input[autocomplete=one-time-code], input[type=password]")) el.style.setProperty("-webkit-text-security", "disc", "important"); })()`;

export class Scenario {
  constructor(id, title, outRoot) {
    this.id = id; this.title = title; this.dir = join(outRoot, id); rmSync(this.dir, { recursive: true, force: true }); mkdirSync(this.dir, { recursive: true });
    this.steps = []; this.notes = []; this.bugs = []; this.evidence = []; this.started = Date.now(); this.aborted = null;
  }
  /** A named step with a hard outcome: the callback throws on failure. */
  async step(name, fn) {
    if (this.aborted) return;
    const t0 = Date.now();
    try {
      const detail = await fn();
      this.steps.push({ name, ok: true, ms: Date.now() - t0, detail: detail === undefined ? undefined : redact(detail) });
    } catch (e) {
      this.steps.push({ name, ok: false, ms: Date.now() - t0, detail: redact(e.message) });
      this.aborted = redact(`step "${name}" failed: ${e.message}`);
      try { await this.onFail?.(); } catch { /* evidence is best effort */ }
    }
  }
  /** A soft check inside a step or between steps. */
  check(name, cond, detail) {
    this.steps.push({ name, ok: Boolean(cond), detail: detail === undefined ? undefined : redact(detail), check: true });
    return Boolean(cond);
  }
  note(text) { this.notes.push(redact(text)); }
  bug(id, severity, text) { this.bugs.push({ id, severity, text: redact(text) }); }
  file(name) { return join(this.dir, name); }
  async shot(page, name) {
    // The sign-in code field is shown as dots in every screenshot, so a screenshot taken while a code is typed (or after a failure) does not show it.
    await page.eval(MASK_CODE_INPUT).catch(() => undefined);
    try { await page.screenshot(this.file(`${name}.png`)); this.evidence.push(`${this.id}/${name}.png`); } catch (e) { this.note(`screenshot ${name} failed: ${e.message}`); }
  }
  json(name, data) { writeFileSync(this.file(name), redactJson(data)); this.evidence.push(`${this.id}/${name}`); }
  /** Text evidence (a page dump): redacted before it touches the disk. */
  text(name, content) { writeFileSync(this.file(name), redact(content)); this.evidence.push(`${this.id}/${name}`); }
  get ok() { return !this.aborted && this.steps.every((s) => s.ok); }
  result() {
    return { id: this.id, title: this.title, ok: this.ok, aborted: this.aborted, ms: Date.now() - this.started, steps: this.steps, notes: this.notes, bugs: this.bugs, evidence: this.evidence };
  }
  save() { writeFileSync(join(this.dir, "result.json"), redactJson(this.result())); }
}

/** Requests that touch user data on the Supabase project, with their paths only (no query values, tokens or bodies). */
export const dataRequests = (reqs) => reqs.filter((r) => r.origin.endsWith(".supabase.co") && /\/rest\/v1\//.test(r.path));
export const entriesRequests = (reqs) => reqs.filter((r) => r.origin.endsWith(".supabase.co") && /\/rest\/v1\/(entries|rpc\/sync_entries)/.test(r.path));
