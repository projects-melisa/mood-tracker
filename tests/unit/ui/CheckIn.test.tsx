import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { word } from "../../../src/i18n";
import { clearReminders } from "../../../src/lib/notify";
import CheckIn from "../../../src/views/CheckIn";
import { at, entry } from "../helpers";
import { fake, fn } from "./fakeLib";
import { renderWithStore, t } from "./render";

vi.mock("../../../src/lib/data", async () => (await import("./fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("./fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("./fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("./fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("./fakeLib")).pushModule());
vi.mock("../../../src/lib/notify", async (actual) => ({ ...(await actual<typeof import("../../../src/lib/notify")>()), clearReminders: vi.fn(async () => undefined) }));

// Selectors use roles and visible labels only, so markup changes (a11y fixes) do not break them.
const mood = (name: string) => screen.getByRole("radio", { name });
const save = () => screen.getByRole("button", { name: t.save });
const lastSaved = () => fn.saveEntry.mock.calls.at(-1)![0];

beforeEach(() => { fake.reset(); vi.mocked(clearReminders).mockClear(); });

describe("CheckIn: new entry", () => {
  it("shows the five moods and no details or save button until one is picked", () => {
    renderWithStore(<CheckIn />);
    expect(screen.getAllByRole("radio")).toHaveLength(5);
    expect(screen.queryByRole("button", { name: t.save })).not.toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: t.energy })).not.toBeInTheDocument();
  });

  it("the mood scale is one real radio group, so arrow keys move through it", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);
    const radios = screen.getAllByRole("radio") as HTMLInputElement[];
    expect(radios.every((r) => r.type === "radio" && r.name === radios[0].name)).toBe(true);
    expect(screen.getByRole("radiogroup", { name: t.howFeel })).toBeInTheDocument();
    mood(t.okay).focus();
    await user.keyboard("{ArrowRight}");
    expect(mood(t.good)).toBeChecked();
  });

  it("pick a mood -> save -> saveEntry gets the entry and the form resets", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);
    const before = Date.now();

    await user.click(mood(t.good));
    expect(mood(t.good)).toBeChecked();
    await user.click(save());

    await waitFor(() => expect(fn.saveEntry).toHaveBeenCalledTimes(1));
    const e = lastSaved();
    expect(e).toMatchObject({ mood: 4, energy: null, emotions: [], tags: [], note: "" });
    expect(e.id).toBeUndefined(); // the data layer assigns the id
    expect(e.ts).toBeGreaterThanOrEqual(before);
    expect(e.ts).toBeLessThanOrEqual(Date.now());

    expect(await screen.findByRole("status")).toHaveTextContent(t.saved);
    expect(screen.queryByRole("button", { name: t.save })).not.toBeInTheDocument(); // back to the empty state
    expect(screen.getAllByRole("radio").every((r) => !(r as HTMLInputElement).checked)).toBe(true);
  });

  it("two taps are enough: a mood, then Save", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);
    await user.click(mood(t.great));
    await user.click(save());
    await waitFor(() => expect(fn.saveEntry).toHaveBeenCalledTimes(1));
  });

  it("saves energy, an emotion, an activity tag and a trimmed note", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);

    await user.click(mood(t.great));
    await user.click(screen.getByRole("radio", { name: t.energyHigh }));
    await user.click(screen.getByRole("button", { name: word("excited") }));
    await user.click(screen.getByRole("button", { name: new RegExp(word("exercise")) }));
    await user.type(screen.getByRole("textbox", { name: t.note }), "  ran 5k  ");
    await user.click(save());

    await waitFor(() => expect(fn.saveEntry).toHaveBeenCalledTimes(1));
    expect(lastSaved()).toMatchObject({ mood: 5, energy: 3, emotions: ["excited"], tags: ["exercise"], note: "ran 5k" });
  });

  it("toggles an emotion off and an energy level off again", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);
    await user.click(mood(t.okay));
    const calm = screen.getByRole("button", { name: word("calm") });
    await user.click(calm);
    expect(calm).toHaveAttribute("aria-pressed", "true");
    await user.click(calm);
    expect(calm).toHaveAttribute("aria-pressed", "false");
    const low = screen.getByRole("radio", { name: t.energyLow });
    await user.click(low);
    expect(low).toBeChecked();
    await user.click(low);
    expect(low).not.toBeChecked();
    await user.click(save());
    await waitFor(() => expect(fn.saveEntry).toHaveBeenCalledTimes(1));
    expect(lastSaved()).toMatchObject({ energy: null, emotions: [] });
  });

  it("offers only the emotion words of the matching quadrant", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);
    await user.click(mood(t.great));
    await user.click(screen.getByRole("radio", { name: t.energyHigh })); // pleasant + high energy = yellow
    expect(screen.getByRole("button", { name: word("excited") })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: word("sad") })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: word("calm") })).not.toBeInTheDocument();
  });

  it("two check-ins are two saveEntry calls", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);
    for (const m of [t.bad, t.good]) {
      await user.click(mood(m));
      await user.click(save());
      await waitFor(() => expect(screen.queryByRole("button", { name: t.save })).not.toBeInTheDocument());
    }
    expect(fn.saveEntry.mock.calls.map(([e]) => e.mood)).toEqual([2, 4]);
  });

  it("shows emotion words in Indonesian when the language is Indonesian", async () => {
    fake.prefs.set((p) => ({ ...p, lang: "id" }));
    renderWithStore(<CheckIn />);
    await userEvent.click(screen.getByRole("radio", { name: "sangat baik" }));
    expect(screen.getByRole("button", { name: "bersemangat" })).toBeInTheDocument();
  });

  it("keeps the form and shows a message when saving fails", async () => {
    fn.saveEntry.mockRejectedValueOnce(new Error("quota"));
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);
    await user.click(mood(t.good));
    await user.type(screen.getByRole("textbox", { name: t.note }), "keep me");
    await user.click(save());
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: t.note })).toHaveValue("keep me");
    expect(clearReminders).not.toHaveBeenCalled();
  });

  it("clears reminders left in the tray and the app badge once a check-in is saved", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);
    await user.click(mood(t.good));
    expect(clearReminders).not.toHaveBeenCalled();
    await user.click(save());
    await waitFor(() => expect(clearReminders).toHaveBeenCalledTimes(1));
  });
});

describe("CheckIn: editing", () => {
  const original = entry(at("2026-11-20T10:00"), { id: "edit-me", mood: 2, energy: 1, emotions: ["tired"], tags: ["work"], note: "meh" });

  it("prefills the form and saves over the same id, keeping the original time", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />, { editing: original });

    expect(mood(t.bad)).toBeChecked();
    expect(screen.getByRole("textbox", { name: t.note })).toHaveValue("meh");
    expect(screen.getByRole("button", { name: word("tired") })).toHaveAttribute("aria-pressed", "true");

    await user.click(mood(t.good));
    await user.clear(screen.getByRole("textbox", { name: t.note }));
    await user.type(screen.getByRole("textbox", { name: t.note }), "better");
    await user.click(screen.getByRole("button", { name: t.update }));

    await waitFor(() => expect(fn.saveEntry).toHaveBeenCalledTimes(1));
    expect(lastSaved()).toMatchObject({ id: "edit-me", ts: original.ts, mood: 4, note: "better" });
  });

  it("cancel does not save anything", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />, { editing: original });
    await user.click(mood(t.great));
    await user.click(screen.getByRole("button", { name: t.cancel }));
    expect(fn.saveEntry).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: t.update })).not.toBeInTheDocument();
  });
});

describe("CheckIn: activities", () => {
  it("asks what you were doing or who you were with, and says the choice is optional and what it is for", async () => {
    renderWithStore(<CheckIn />);
    await userEvent.click(mood(t.good));
    const group = screen.getByRole("group", { name: t.whatDoing });
    expect(group).toHaveTextContent(t.whatDoingHint);
    expect(t.whatDoingHint).toMatch(/^Opsional\./);
  });
});
