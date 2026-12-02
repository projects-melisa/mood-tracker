import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { capitalize, word } from "../../../src/i18n";
import EntryRow from "../../../src/views/EntryRow";
import { at, entry } from "../helpers";
import { fake, fn } from "./fakeLib";
import { renderWithStore, t } from "./render";

vi.mock("../../../src/lib/data", async () => (await import("./fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("./fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("./fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("./fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("./fakeLib")).pushModule());

beforeEach(() => fake.reset());
afterEach(() => vi.restoreAllMocks());

const e = entry(at("2026-11-20T10:00"), { id: "row-1", mood: 4, emotions: ["calm"], tags: ["work"], note: "fine" });
const row = () => <ul><EntryRow e={e} /></ul>;

describe("EntryRow", () => {
  it("shows the mood, emotions, activities and note", () => {
    renderWithStore(row());
    expect(screen.getByText(capitalize(t.good))).toBeInTheDocument();
    expect(screen.getByText(new RegExp(word("calm")))).toBeInTheDocument();
    expect(screen.getByText("fine")).toBeInTheDocument();
  });

  it("delete asks in a dialog (not confirm()) and deletes only after confirming", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm");
    renderWithStore(row());
    await user.click(screen.getByRole("button", { name: t.delete }));
    const d = await screen.findByRole("alertdialog", { name: t.deleteEntryTitle });
    expect(fn.deleteEntry).not.toHaveBeenCalled();
    await user.click(within(d).getByRole("button", { name: t.delete }));
    await waitFor(() => expect(fn.deleteEntry).toHaveBeenCalledWith("row-1"));
    expect(confirm).not.toHaveBeenCalled();
  });

  it("cancelling the dialog keeps the entry", async () => {
    const user = userEvent.setup();
    renderWithStore(row());
    await user.click(screen.getByRole("button", { name: t.delete }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: t.cancel }));
    expect(fn.deleteEntry).not.toHaveBeenCalled();
  });

  it("long unbroken notes wrap instead of overflowing", () => {
    const long = entry(at("2026-11-20T10:00"), { id: "long", note: "x".repeat(500) });
    renderWithStore(<ul><EntryRow e={long} /></ul>);
    expect(screen.getByText("x".repeat(500))).toHaveClass("entry-note");
  });
});
