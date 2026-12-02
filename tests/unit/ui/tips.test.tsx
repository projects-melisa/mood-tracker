import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { STRINGS } from "../../../src/i18n";
import CheckIn from "../../../src/views/CheckIn";
import { fake } from "./fakeLib";
import { renderWithStore, t } from "./render";

vi.mock("../../../src/lib/data", async () => (await import("./fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("./fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("./fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("./fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("./fakeLib")).pushModule());

beforeEach(() => fake.reset());

async function checkIn(user: ReturnType<typeof userEvent.setup>, moodName: string, emotions: string[] = []) {
  await user.click(screen.getByRole("radio", { name: moodName }));
  for (const e of emotions) await user.click(screen.getByRole("button", { name: new RegExp(`^${e}$`, "i") }));
  await user.click(screen.getByRole("button", { name: t.save }));
}
const tips = () => screen.queryByRole("region", { name: t.tipsTitle });

describe("Strategy suggestions after a hard check-in (P1)", () => {
  it("shows red-quadrant ideas after saving an anxious entry, and they can be dismissed", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);
    await checkIn(user, t.bad, ["anxious"]);
    const box = await screen.findByRole("region", { name: t.tipsTitle });
    for (const tip of t.tips.red) expect(within(box).getByText(tip.title)).toBeInTheDocument();
    await user.click(within(box).getByRole("button", { name: t.tipsDismiss }));
    expect(tips()).not.toBeInTheDocument();
  });

  it("shows blue-quadrant ideas after saving a sad entry", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);
    await checkIn(user, t.bad, ["sad"]);
    const box = await screen.findByRole("region", { name: t.tipsTitle });
    for (const tip of t.tips.blue) expect(within(box).getByText(tip.title)).toBeInTheDocument();
    expect(within(box).queryByText(t.tips.red[0].title)).not.toBeInTheDocument();
  });

  it("offers ideas for a low mood with no emotion picked", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);
    await checkIn(user, t.awful);
    expect(await screen.findByRole("region", { name: t.tipsTitle })).toBeInTheDocument();
  });

  it("announces the ideas by moving focus to their heading", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);
    await checkIn(user, t.bad, ["sad"]);
    expect(await screen.findByRole("heading", { name: t.tipsTitle })).toHaveFocus();
  });

  it("shows nothing after a pleasant entry", async () => {
    const user = userEvent.setup();
    renderWithStore(<CheckIn />);
    await checkIn(user, t.great, ["joyful"]);
    await screen.findByText(`✓ ${t.saved}`);
    expect(tips()).not.toBeInTheDocument();
  });

  it("points to the help panel from the suggestions", async () => {
    const user = userEvent.setup();
    const { openHelp } = renderWithStore(<CheckIn />);
    await checkIn(user, t.bad, ["sad"]);
    await user.click(within(await screen.findByRole("region", { name: t.tipsTitle })).getByRole("button", { name: t.helpNow }));
    expect(openHelp).toHaveBeenCalled();
  });

  it("makes no claim of proof in either language", () => {
    for (const lang of ["en", "id"] as const) {
      const s = STRINGS[lang];
      const text = [s.tipsTitle, s.tipsIntro, s.tipsMore, ...[...s.tips.red, ...s.tips.blue].flatMap((x) => [x.title, x.body])].join(" ");
      expect(text).not.toMatch(/proven|terbukti/i);
    }
  });
});
