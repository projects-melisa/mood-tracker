import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMOTION_DEFS, STRINGS, tpl, word } from "../../../src/i18n";
import { EMOTIONS } from "../../../src/moods";
import CheckIn from "../../../src/views/CheckIn";
import { fake } from "./fakeLib";
import { renderWithStore, t } from "./render";

vi.mock("../../../src/lib/data", async () => (await import("./fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("./fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("./fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("./fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("./fakeLib")).pushModule());

beforeEach(() => fake.reset());

describe("Emotion word definitions (P1)", () => {
  it("every word in EMOTIONS has a definition in English and Indonesian", () => {
    const words = Object.values(EMOTIONS).flat();
    expect(words).toHaveLength(40);
    for (const lang of ["en", "id"] as const) {
      for (const w of words) expect(EMOTION_DEFS[lang][w], `${lang}: ${w}`).toMatch(/\S{3,}/);
    }
  });

  it("opens from a button next to the word with the keyboard, and the button says what it is for", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);
    await user.click(screen.getByRole("radio", { name: t.bad }));
    const info = screen.getByRole("button", { name: tpl(t.defButton, { word: word("en", "anxious") }) });
    expect(info).toHaveAttribute("aria-expanded", "false");
    info.focus();
    await user.keyboard("{Enter}");
    expect(info).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(EMOTION_DEFS.en.anxious)).toBeVisible();
    expect(info).toHaveAttribute("aria-controls", screen.getByText(EMOTION_DEFS.en.anxious).closest("[id]")!.id);
    await user.keyboard("{Enter}");
    expect(screen.queryByText(EMOTION_DEFS.en.anxious)).not.toBeInTheDocument();
  });

  it("is announced to screen readers when it opens, and opening it does not pick the emotion", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);
    await user.click(screen.getByRole("radio", { name: t.bad }));
    await user.click(screen.getByRole("button", { name: tpl(t.defButton, { word: word("en", "sad") }) }));
    const live = screen.getByText(EMOTION_DEFS.en.sad).closest("[aria-live]");
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(screen.getByRole("button", { name: /^sad$/i })).toHaveAttribute("aria-pressed", "false");
  });

  it("shows the Indonesian definition in Indonesian", async () => {
    fake.prefs.set((p) => ({ ...p, lang: "id" }));
    const id = STRINGS.id;
    renderWithStore(<CheckIn />);
    await userEvent.click(screen.getByRole("radio", { name: id.bad }));
    await userEvent.click(screen.getByRole("button", { name: tpl(id.defButton, { word: word("id", "anxious") }) }));
    expect(screen.getByText(EMOTION_DEFS.id.anxious)).toBeInTheDocument();
  });
});
