import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { allEntries, clearEntries, putEntry } from "../../src/db";
import CheckIn from "../../src/views/CheckIn";
import { at, entry } from "./helpers";
import { renderWithStore, t } from "./render";

// Selectors use roles and visible labels only, so markup changes (a11y fixes) do not break them.
const mood = (name: string) => screen.getByRole("radio", { name });
const save = () => screen.getByRole("button", { name: t.save });

beforeEach(async () => { await clearEntries(); });

describe("CheckIn: new entry", () => {
  it("shows the five moods and no details or save button until one is picked", () => {
    renderWithStore(<CheckIn />);
    expect(screen.getAllByRole("radio")).toHaveLength(5);
    expect(screen.queryByRole("button", { name: t.save })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: t.energy })).not.toBeInTheDocument();
  });

  it("pick a mood -> save -> the entry is in IndexedDB and the form resets", async () => {
    const user = userEvent.setup();
    const { reload } = renderWithStore(<CheckIn />);
    const before = Date.now();

    await user.click(mood(t.good));
    expect(mood(t.good)).toBeChecked();
    await user.click(save());

    await waitFor(async () => expect(await allEntries()).toHaveLength(1));
    const [e] = await allEntries();
    expect(e).toMatchObject({ mood: 4, energy: null, emotions: [], tags: [], note: "" });
    expect(e.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(e.ts).toBeGreaterThanOrEqual(before);
    expect(e.ts).toBeLessThanOrEqual(Date.now());

    expect(reload).toHaveBeenCalled();
    expect(await screen.findByRole("status")).toHaveTextContent(t.saved);
    expect(screen.queryByRole("button", { name: t.save })).not.toBeInTheDocument(); // back to the empty state
    expect(screen.getAllByRole("radio").every((r) => r.getAttribute("aria-checked") === "false")).toBe(true);
  });

  it("saves energy, an emotion, an activity tag and a trimmed note", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);

    await user.click(mood(t.great));
    await user.click(screen.getByRole("radio", { name: t.energyHigh }));
    await user.click(screen.getByRole("button", { name: "excited" }));
    await user.click(screen.getByRole("button", { name: /exercise/ }));
    await user.type(screen.getByRole("textbox", { name: t.note }), "  ran 5k  ");
    await user.click(save());

    await waitFor(async () => expect(await allEntries()).toHaveLength(1));
    expect((await allEntries())[0]).toMatchObject({ mood: 5, energy: 3, emotions: ["excited"], tags: ["exercise"], note: "ran 5k" });
  });

  it("toggles an emotion off and an energy level off again", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);
    await user.click(mood(t.okay));
    const calm = screen.getByRole("button", { name: "calm" });
    await user.click(calm);
    expect(calm).toHaveAttribute("aria-pressed", "true");
    await user.click(calm);
    expect(calm).toHaveAttribute("aria-pressed", "false");
    const low = screen.getByRole("radio", { name: t.energyLow });
    await user.click(low);
    await user.click(low);
    await user.click(save());
    await waitFor(async () => expect(await allEntries()).toHaveLength(1));
    expect((await allEntries())[0]).toMatchObject({ energy: null, emotions: [] });
  });

  it("offers only the emotion words of the matching quadrant", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);
    await user.click(mood(t.great));
    await user.click(screen.getByRole("radio", { name: t.energyHigh })); // pleasant + high energy = yellow
    expect(screen.getByRole("button", { name: "excited" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "sad" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "calm" })).not.toBeInTheDocument();
  });

  it("two check-ins make two entries", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);
    for (const m of [t.bad, t.good]) {
      await user.click(mood(m));
      await user.click(save());
      await waitFor(() => expect(screen.queryByRole("button", { name: t.save })).not.toBeInTheDocument());
    }
    expect((await allEntries()).map((e) => e.mood).sort()).toEqual([2, 4]);
  });
});

describe("CheckIn: editing", () => {
  const original = entry(at("2026-11-20T10:00"), { id: "edit-me", mood: 2, energy: 1, emotions: ["tired"], tags: ["work"], note: "meh" });

  it("prefills the form and saves over the same id, keeping the original time", async () => {
    const user = userEvent.setup();
    await putEntry(original);
    renderWithStore(<CheckIn />, { editing: original });

    expect(mood(t.bad)).toBeChecked();
    expect(screen.getByRole("textbox", { name: t.note })).toHaveValue("meh");
    expect(screen.getByRole("button", { name: "tired" })).toHaveAttribute("aria-pressed", "true");

    await user.click(mood(t.good));
    await user.clear(screen.getByRole("textbox", { name: t.note }));
    await user.type(screen.getByRole("textbox", { name: t.note }), "better");
    await user.click(screen.getByRole("button", { name: t.update }));

    await waitFor(async () => expect((await allEntries())[0].mood).toBe(4));
    const all = await allEntries();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id: "edit-me", ts: original.ts, note: "better" });
  });

  it("cancel leaves the stored entry untouched", async () => {
    const user = userEvent.setup();
    await putEntry(original);
    renderWithStore(<CheckIn />, { editing: original });
    await user.click(mood(t.great));
    await user.click(screen.getByRole("button", { name: t.cancel }));
    expect(await allEntries()).toEqual([original]);
    expect(within(document.body).queryByRole("button", { name: t.update })).not.toBeInTheDocument();
  });
});
