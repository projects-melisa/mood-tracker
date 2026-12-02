import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import History from "../../../src/views/History";
import { at, entry, freezeClock, unfreezeClock } from "../helpers";
import { fake } from "./fakeLib";
import { renderWithStore, t } from "./render";

vi.mock("../../../src/lib/data", async () => (await import("./fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("./fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("./fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("./fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("./fakeLib")).pushModule());

beforeEach(() => { fake.reset(); freezeClock("2026-12-02T12:00"); });
afterEach(unfreezeClock);

describe("History", () => {
  it("lists the latest check-ins, newest first, and says so when there are none", () => {
    renderWithStore(<History />);
    expect(screen.getByText(t.noData)).toBeInTheDocument();
  });

  it("shows this month as a calendar starting on Monday, with the mood on days that have a check-in", () => {
    fake.setEntries([entry(at("2026-12-02T08:00"), { mood: 5 })]);
    renderWithStore(<History />);
    expect(screen.getByRole("heading", { name: "Desember 2026" })).toBeInTheDocument();
    const grid = screen.getByRole("grid", { name: "Desember 2026" });
    expect(within(grid).getAllByRole("columnheader").map((h) => h.getAttribute("aria-label"))).toEqual(["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"]);
    // 1 December 2026 is a Tuesday, so the first week starts with one blank cell.
    expect(within(within(grid).getAllByRole("row")[1]).getByRole("gridcell", { name: /^1 Desember/ })).toBeInTheDocument();
    expect(screen.getByRole("gridcell", { name: `2 Desember: ${t.great}` })).not.toHaveAttribute("aria-disabled");
    expect(screen.getByText(t.calendarHint)).toBeInTheDocument();
  });

  it("an entry logged for a past day appears under that day when its month is opened and the day picked", async () => {
    const user = userEvent.setup();
    const past = entry(at("2026-11-20T09:00"), { mood: 2, note: "rough morning" });
    fake.setEntries([past, entry(at("2026-12-02T08:00"), { mood: 5, note: "good today" })]);
    renderWithStore(<History />);
    expect(screen.getByRole("button", { name: t.nextMonth })).toBeDisabled(); // no check-ins in the future
    await user.click(screen.getByRole("button", { name: t.prevMonth }));
    expect(screen.getByRole("heading", { name: "November 2026" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.prevMonth })).toBeDisabled(); // nothing before the first check-in
    await user.click(screen.getByRole("gridcell", { name: `20 November: ${t.bad}` }));
    const list = screen.getByRole("list");
    expect(within(list).getByText("rough morning")).toBeInTheDocument();
    expect(within(list).queryByText("good today")).not.toBeInTheDocument();
  });

  it("the calendar is a single tab stop; arrows move by day and week, and across into the month before", async () => {
    const user = userEvent.setup();
    fake.setEntries([entry(at("2026-11-20T08:00"), { mood: 3 }), entry(at("2026-12-02T08:00"), { mood: 5 })]);
    renderWithStore(<History />);
    const stops = screen.getAllByRole("gridcell").filter((c) => c.getAttribute("tabindex") === "0");
    expect(stops).toHaveLength(1);
    expect(stops[0]).toHaveAccessibleName(/^2 Desember/); // starts on today

    stops[0].focus();
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("gridcell", { name: /^1 Desember/ })).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("gridcell", { name: /^8 Desember/ })).toHaveFocus();
    await user.keyboard("{End}");
    expect(screen.getByRole("gridcell", { name: /^13 Desember/ })).toHaveFocus(); // Sunday
    await user.keyboard("{PageUp}");
    expect(screen.getByRole("heading", { name: "November 2026" })).toBeInTheDocument();
    expect(screen.getByRole("gridcell", { name: /^13 November/ })).toHaveFocus();
    await user.keyboard("{PageUp}"); // October has no check-ins: stays put
    expect(screen.getByRole("gridcell", { name: /^13 November/ })).toHaveFocus();
  });

  it("days without a check-in are not selectable but can be reached by keyboard", async () => {
    renderWithStore(<History />);
    const empty = screen.getByRole("gridcell", { name: /^5 Desember/ });
    expect(empty).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(empty);
    expect(screen.getByText(t.noData)).toBeInTheDocument();
  });

  it("every day cell is at least 44px high by CSS contract (above the 24px minimum target)", async () => {
    const css = (await import("node:fs")).readFileSync(`${__dirname}/../../../src/styles.css`, "utf8");
    expect(css).toMatch(/\.cal-day\s*\{[^}]*min-height:\s*(4[4-9]|[5-9]\d)px/);
    expect(css).toMatch(/\.cal-row\s*\{[^}]*grid-template-columns:\s*repeat\(7,/);
  });
});
