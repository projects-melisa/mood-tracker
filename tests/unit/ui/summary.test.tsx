import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STRINGS, tpl, word } from "../../../src/i18n";
import { emotionCounts, stats } from "../../../src/stats";
import Insights from "../../../src/views/Insights";
import Summary from "../../../src/views/Summary";
import { at, entry, freezeClock, unfreezeClock } from "../helpers";
import { fake } from "./fakeLib";
import { renderWithStore, t } from "./render";

vi.mock("../../../src/lib/data", async () => (await import("./fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("./fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("./fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("./fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("./fakeLib")).pushModule());

// Now is 2026-12-02 12:00. The last seven calendar days run from 26 November to today.
const FIXTURE = [
  entry(at("2026-12-02T09:00"), { mood: 4, emotions: ["calm"], tags: ["work"], note: "secret note A" }),
  entry(at("2026-12-01T20:00"), { mood: 2, emotions: ["anxious", "sad"], tags: ["work"] }),
  entry(at("2026-12-01T08:00"), { mood: 3 }),
  entry(at("2026-11-30T18:00"), { mood: 5, emotions: ["joyful"], tags: ["exercise"], note: "secret note B" }),
  entry(at("2026-11-26T10:00"), { mood: 1, emotions: ["sad"] }),
  entry(at("2026-11-10T10:00"), { mood: 5, emotions: ["proud"], note: "old note" }),
  // Just outside the calendar windows but inside a rolling 7 x 24 h / 30 x 24 h window: both views must leave them out.
  entry(at("2026-11-25T18:00"), { mood: 1 }),
  entry(at("2026-11-02T18:00"), { mood: 1 }),
];

beforeEach(() => { fake.reset(); freezeClock("2026-12-02T12:00"); fake.setEntries(FIXTURE); window.print = vi.fn(); });
afterEach(unfreezeClock);

const stat = (label: string) => screen.getByText(label).closest("div")!.querySelector("dd")!.textContent!;
const one = (n: number) => n.toFixed(1);

describe("Printable summary (P1)", () => {
  it("Insights shows the 7 and 30 day averages as the mood word they round to, not as a number", () => {
    renderWithStore(<Insights />);
    const word = (avg: number) => { const k = (["awful", "bad", "okay", "good", "great"] as const)[Math.round(avg) - 1]; return t[k][0].toUpperCase() + t[k].slice(1); };
    const dd = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling ?? screen.getByText(label, { selector: "dt" }).parentElement!.querySelector("dd")!;
    expect(dd(t.avg7)).toHaveTextContent(new RegExp(`^${word(stats(FIXTURE).avg7)}$`));
    expect(dd(t.avg30)).toHaveTextContent(new RegExp(`^${word(stats(FIXTURE).avg30)}$`));
    expect(dd(t.avg7).textContent).not.toMatch(/\d/);
  });

  it("is reachable from Insights", async () => {
    const { go } = renderWithStore(<Insights />);
    await userEvent.click(screen.getByRole("button", { name: t.summaryOpen }));
    expect(go).toHaveBeenCalledWith("summary");
  });

  it("the numbers for the last 7 days equal what stats() reports for the same check-ins", () => {
    renderWithStore(<Summary />);
    const week = FIXTURE.filter((e) => e.ts >= at("2026-11-26T00:00"));
    expect(week).toHaveLength(5);
    expect(stat(t.summaryCheckins)).toBe("5");
    expect(stat(t.summaryDays)).toBe(String(stats(week).days.size));
    expect(stat(t.summaryAverage)).toContain("3.0");
    expect(stats(FIXTURE).avg7).toBeCloseTo(3, 10); // Insights shows the same number
    expect(stat(t.summaryAverage)).toContain(one(stats(FIXTURE).avg7));
  });

  it("the 30-day range matches stats().avg30 and counts the older entry", async () => {
    renderWithStore(<Summary />);
    await userEvent.click(screen.getByRole("button", { name: t.range30 }));
    expect(stat(t.summaryCheckins)).toBe(String(FIXTURE.length - 1)); // 2 November is outside the 30 days
    expect(stat(t.summaryAverage)).toContain("3.0");
    expect(stat(t.summaryAverage)).toContain(one(stats(FIXTURE).avg30));
  });

  it("a chosen date range only counts check-ins on those days, ends included", async () => {
    renderWithStore(<Summary />);
    await userEvent.click(screen.getByRole("button", { name: t.rangeCustom }));
    fireEvent.change(screen.getByLabelText(t.rangeFrom), { target: { value: "2026-11-30" } });
    fireEvent.change(screen.getByLabelText(t.rangeTo), { target: { value: "2026-12-01" } });
    const inRange = FIXTURE.filter((e) => e.ts >= at("2026-11-30T00:00") && e.ts < at("2026-12-02T00:00"));
    expect(inRange).toHaveLength(3);
    expect(stat(t.summaryCheckins)).toBe("3");
    expect(stat(t.summaryAverage)).toContain(one(stats(inRange).avg30));
  });

  it("explains an impossible range instead of showing numbers", async () => {
    renderWithStore(<Summary />);
    await userEvent.click(screen.getByRole("button", { name: t.rangeCustom }));
    fireEvent.change(screen.getByLabelText(t.rangeFrom), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText(t.rangeTo), { target: { value: "2026-11-01" } });
    expect(screen.getByRole("alert")).toHaveTextContent(t.rangeInvalid);
    expect(screen.queryByText(t.summaryCheckins)).not.toBeInTheDocument();
  });

  it("feelings and areas match emotionCounts() for the period", () => {
    renderWithStore(<Summary />);
    const week = FIXTURE.filter((e) => e.ts >= at("2026-11-26T00:00"));
    const emo = emotionCounts(week);
    const list = screen.getByRole("heading", { name: t.summaryTopEmotions }).parentElement!;
    expect(within(list).getAllByRole("listitem")).toHaveLength(emo.top.length);
    expect(within(list).getByText(new RegExp(word("sad"), "i")).textContent).toMatch(/2/);
    const quads = screen.getByRole("heading", { name: t.summaryQuadrants }).parentElement!;
    expect(within(quads).getByText(t.quad.red).closest("li")!.textContent).toContain(String(emo.quadrants.red));
  });

  it("leaves notes out unless they are chosen", async () => {
    renderWithStore(<Summary />);
    expect(screen.queryByText("secret note A")).not.toBeInTheDocument();
    expect(screen.queryByText("secret note B")).not.toBeInTheDocument();
    const box = screen.getByRole("checkbox", { name: t.includeNotes });
    expect(box).not.toBeChecked();
    await userEvent.click(box);
    expect(screen.getByText("secret note A")).toBeInTheDocument();
    expect(screen.getByText("secret note B")).toBeInTheDocument();
    expect(screen.queryByText("old note")).not.toBeInTheDocument(); // outside the range
  });

  it("prints through the browser's print dialog", async () => {
    renderWithStore(<Summary />);
    await userEvent.click(screen.getByRole("button", { name: t.printSummary }));
    expect(window.print).toHaveBeenCalledTimes(1);
  });

  it("says so when the period has no check-ins", async () => {
    fake.setEntries([]);
    renderWithStore(<Summary />);
    expect(screen.getByText(t.summaryNone)).toBeInTheDocument();
  });

  it("carries the not-a-medical-record footer, in Indonesian when that is the language", () => {
    fake.prefs.set((p) => ({ ...p, lang: "id" }));
    renderWithStore(<Summary />);
    expect(screen.getByText(/bukan rekam medis/)).toBeInTheDocument();
    expect(screen.getByText(STRINGS.summaryCheckins)).toBeInTheDocument();
    expect(tpl(STRINGS.summaryFooter, { date: "x" })).toMatch(/Rasa/);
  });
});

describe("Printable summary: print stylesheet", () => {
  it("prints only the summary sheet: navigation, help button and controls are hidden", async () => {
    const css = (await import("node:fs")).readFileSync(`${__dirname}/../../../src/styles.css`, "utf8");
    const print = css.slice(css.indexOf("@media print"));
    expect(print).toMatch(/\.tabbar/);
    expect(print).toMatch(/\.no-print/);
    expect(print).toMatch(/display:\s*none/);
  });
});
