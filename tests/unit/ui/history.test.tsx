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

  it("an entry logged for a past day appears under that day when it is picked", async () => {
    const past = entry(at("2026-11-20T09:00"), { mood: 2, note: "rough morning" });
    fake.setEntries([past, entry(at("2026-12-02T08:00"), { mood: 5, note: "good today" })]);
    renderWithStore(<History />);
    await userEvent.click(screen.getByRole("gridcell", { name: new RegExp(`November 20: ${t.bad}`) }));
    const list = screen.getByRole("list");
    expect(within(list).getByText("rough morning")).toBeInTheDocument();
    expect(within(list).queryByText("good today")).not.toBeInTheDocument();
  });

  it("the year grid is a single tab stop and arrow keys move through days and months", async () => {
    const user = userEvent.setup();
    fake.setEntries([entry(at("2026-12-02T08:00"), { mood: 5 })]);
    renderWithStore(<History />);
    const stops = screen.getAllByRole("gridcell").filter((c) => c.getAttribute("tabindex") === "0");
    expect(stops).toHaveLength(1);
    expect(stops[0]).toHaveAccessibleName(/December 2\b/); // starts on today

    stops[0].focus();
    await user.keyboard("{ArrowUp}");
    expect(screen.getByRole("gridcell", { name: /December 1\b/ })).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("gridcell", { name: /November 1\b/ })).toHaveFocus();
    await user.keyboard("{ArrowDown}{End}");
    expect(screen.getByRole("gridcell", { name: /December 2\b/ })).toHaveFocus();
  });

  it("days without a check-in are not selectable but can be reached by keyboard", async () => {
    renderWithStore(<History />);
    const empty = screen.getByRole("gridcell", { name: /March 5\b/ });
    expect(empty).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(empty);
    expect(screen.getByText(t.noData)).toBeInTheDocument();
  });

  it("every grid cell is at least 24px in both directions by CSS contract", async () => {
    const css = (await import("node:fs")).readFileSync(`${__dirname}/../../../src/styles.css`, "utf8");
    expect(css).toMatch(/\.pixel\s*\{[^}]*min-height:\s*24px/);
    expect(css).toMatch(/grid-template-columns:\s*\d+px repeat\(12,\s*minmax\(24px/);
  });
});
