// The screens that gained a wrapper so CSS can lay them out in columns without moving anything in the DOM.
// Below the column breakpoint the wrappers are display: contents (screenCss.test.ts), so the order asserted here is also what a phone and a screen reader get.
import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Mood } from "../../../src/moods";
import Insights from "../../../src/views/Insights";
import Settings from "../../../src/views/Settings";
import Summary from "../../../src/views/Summary";
import { at, entry } from "../helpers";
import { fake } from "./fakeLib";
import { renderWithStore, t } from "./render";

vi.mock("../../../src/lib/data", async () => (await import("./fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("./fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("./fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("./fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("./fakeLib")).pushModule());

beforeEach(() => fake.reset());

describe("Settings columns", () => {
  it("has two column wrappers directly under the page: heading first, footnotes last, in the order they are read", () => {
    const { container } = renderWithStore(<Settings />);
    const parts = [...container.children].map((el) => el.className || el.tagName.toLowerCase());
    expect(parts).toEqual(["head", "col", "col", "about", "about"]);
  });

  it("keeps Account, Reminders, Install and Theme in the first column, and Activities and Data in the second", () => {
    const { container } = renderWithStore(<Settings />);
    const [left, right] = [...container.querySelectorAll<HTMLElement>(":scope > .col")];
    for (const name of [t.reminders, t.install, t.theme]) expect(within(left).getByRole("heading", { name })).toBeInTheDocument();
    for (const name of [t.tags, t.data]) expect(within(right).getByRole("heading", { name })).toBeInTheDocument();
    for (const name of [t.tags, t.data]) expect(within(left).queryByRole("heading", { name })).toBeNull();
    // The account card comes first of all, before Reminders.
    const first = left.firstElementChild!;
    expect(first.compareDocumentPosition(within(left).getByRole("heading", { name: t.reminders })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("splits the one phone order in the middle, so the two columns together read exactly like the single column below 1280px", () => {
    const { container } = renderWithStore(<Settings />);
    const order = [...container.querySelectorAll<HTMLElement>(":scope > .col h2")].map((h) => h.textContent);
    expect(order).toEqual([t.accountTitle, t.reminders, t.install, t.theme, t.tags, t.data]);
  });

  it("has every card in a column and none loose between the heading and the footnotes", () => {
    const { container } = renderWithStore(<Settings />);
    expect(container.querySelectorAll(":scope > .card, :scope > section")).toHaveLength(0);
  });
});

describe("Insights columns", () => {
  const week = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((d) => entry(at("2026-11-20T09:00") + d * 86_400_000, { mood: ((d % 5) + 1) as Mood, tags: d % 2 ? ["work"] : ["sport"], emotions: ["calm"] }));

  it("keeps the heading and the three numbers loose, then two column wrappers, in the order the cards were always read", () => {
    fake.setEntries(week);
    const { container } = renderWithStore(<Insights />);
    const parts = [...container.children].map((el) => el.className.split(" ")[0] || el.tagName.toLowerCase());
    expect(parts).toEqual(["head", "card", "col", "col"]);
    const heads = [...container.querySelectorAll(":scope > .col")].map((c) => [...c.querySelectorAll("h2")].map((h) => h.textContent));
    // One DOM order at every width: the same sequence a phone shows. Trend and weekday on the left, associations and emotions on the right.
    expect(heads).toEqual([[t.trend, t.byWeekday], [t.lifts, t.drags, t.quadrants, t.topEmotions]]);
  });

  it("has no card outside a column apart from the three numbers", () => {
    fake.setEntries(week);
    const { container } = renderWithStore(<Insights />);
    expect([...container.querySelectorAll(":scope > .card")].map((c) => c.className)).toEqual(["card stat-strip"]);
  });

  it("leaves the empty state as the heading and one message card, with no wrapper", () => {
    fake.setEntries([]);
    const { container } = renderWithStore(<Insights />);
    expect([...container.children].map((el) => el.className.split(" ")[0])).toEqual(["head", "card"]);
  });
});

describe("Insights weekday bars show their value", () => {
  it("prints each day's average next to its label, hidden from assistive technology (the aria-label already says it)", () => {
    // Fri 20 Nov and Sat 21 Nov 2026: two days with data, five without.
    fake.setEntries([entry(at("2026-11-20T09:00"), { mood: 4 }), entry(at("2026-11-21T09:00"), { mood: 2 })]);
    const { container } = renderWithStore(<Insights />);
    const cols = [...container.querySelectorAll<HTMLElement>(".bar-col")];
    expect(cols).toHaveLength(7);
    const vals = cols.map((c) => c.querySelector<HTMLElement>(".bar-val")!);
    for (const v of vals) {
      expect(v).not.toBeNull();
      expect(v).toHaveAttribute("aria-hidden", "true");
    }
    expect(vals.map((v) => v.textContent).filter(Boolean).sort()).toEqual(["2.0", "4.0"]);
    // Empty on the five days without a check-in, not a dash: the bar is empty too, and the aria-label says there is nothing.
    expect(vals.filter((v) => v.textContent === "")).toHaveLength(5);
  });

  it("puts the value between the bar and the day label, and leaves the item's accessible name as it was", () => {
    fake.setEntries([entry(at("2026-11-20T09:00"), { mood: 4 })]);
    const { container } = renderWithStore(<Insights />);
    const col = [...container.querySelectorAll<HTMLElement>(".bar-col")].find((c) => c.querySelector(".bar-val")?.textContent === "4.0")!;
    expect([...col.children].map((el) => el.className)).toEqual(["bar-track", "bar-val", "bar-label"]);
    expect(col).toHaveAccessibleName(/4,0|4\.0/);
    expect(screen.getAllByRole("listitem").filter((li) => li.classList.contains("bar-col"))).toHaveLength(7);
  });
});

describe("Summary layout", () => {
  it("wraps the controls and the sheet in one layout element, controls first", () => {
    fake.setEntries([entry(at("2026-12-02T09:00"), { mood: 4 })]);
    const { container } = renderWithStore(<Summary />);
    const layout = container.querySelector(".summary-layout")!;
    expect(layout).not.toBeNull();
    expect(container.children).toHaveLength(1);
    const kids = [...layout.children];
    expect(kids[0]).toHaveClass("no-print");
    expect(kids[0]).toContainElement(screen.getByRole("button", { name: t.printSummary }));
    expect(kids.at(-1)?.tagName).toBe("ARTICLE");
    expect(kids.at(-1)).toHaveClass("summary-sheet");
  });

  it("keeps the sheet's own heading as the only h1 on the page, and Back before Print", () => {
    const { container } = renderWithStore(<Summary />);
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    const back = container.querySelector(".no-print .head button")!;
    expect(back.compareDocumentPosition(screen.getByRole("button", { name: t.printSummary })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
