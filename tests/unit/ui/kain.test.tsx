// Today's habit loop: the cloth (Kainmu), the line under the greeting, the reward after saving, and logging a forgotten yesterday.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tpl } from "../../../src/i18n";
import { dayKey } from "../../../src/lib/db";
import { KAIN_DAYS, nextMilestone } from "../../../src/views/Kain";
import Today from "../../../src/views/Today";
import { at, DAY, entry, freezeClock, unfreezeClock } from "../helpers";
import { fake, fn } from "./fakeLib";
import { renderWithStore, t } from "./render";

vi.mock("../../../src/lib/data", async () => (await import("./fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("./fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("./fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("./fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("./fakeLib")).pushModule());

const NOW = "2026-12-03T12:00";
/** One check-in on each of the `n` days that end `endDaysAgo` days before today, at 09:00. */
const run = (n: number, endDaysAgo = 1, mood: 1 | 2 | 3 | 4 | 5 = 4) =>
  Array.from({ length: n }, (_, i) => entry(at("2026-12-03T09:00") - (endDaysAgo + i) * DAY, { mood }));
const cloth = () => screen.getByRole("img", { name: /Kain 28 hari terakhir/ });
const kain = () => screen.getByRole("region", { name: t.kainTitle });
const pick = (name: string) => userEvent.click(screen.getByRole("radio", { name }));
const save = () => userEvent.click(screen.getByRole("button", { name: t.save }));

beforeEach(() => { fake.reset(); freezeClock(NOW); });
afterEach(() => unfreezeClock());

describe("Kainmu", () => {
  it("shows four weeks of threads as one image whose name says how many days have a check-in", () => {
    fake.setEntries([...run(3), entry(at("2026-11-20T10:00"))]);
    renderWithStore(<Today />);
    expect(cloth()).toHaveAccessibleName(tpl(t.kainAlt, { days: KAIN_DAYS, n: 4 }));
    expect(cloth().children).toHaveLength(KAIN_DAYS);
    // An empty day is a plain thread, today without a check-in is open, never a mark of failure.
    expect(cloth().querySelectorAll(".thread.filled")).toHaveLength(4);
    expect(cloth().lastElementChild).toHaveClass("open");
    expect(cloth().querySelectorAll(".thread.plain")).toHaveLength(KAIN_DAYS - 5);
  });

  it("invites a first check-in when there is none yet, with no streak goal and no buttons", () => {
    renderWithStore(<Today />);
    expect(within(kain()).getByText(t.kainStart)).toBeInTheDocument();
    expect(within(kain()).queryByText(/menuju/)).not.toBeInTheDocument();
    expect(within(kain()).queryByRole("button")).not.toBeInTheDocument();
  });

  it("while the streak runs and today is still open, says today's check-in makes it one longer, and names the next goal", () => {
    fake.setEntries(run(5));
    renderWithStore(<Today />);
    expect(within(kain()).getByText(tpl(t.kainKeep, { n: 6 }))).toBeInTheDocument();
    expect(within(kain()).getByText(tpl(t.kainNext, { left: 2, goal: 7 }))).toBeInTheDocument();
    expect(screen.getByText(tpl(t.headKeep, { n: 5 }))).toBeInTheDocument();
  });

  it("once today is recorded, says so and stops asking", () => {
    fake.setEntries([...run(2), entry(at("2026-12-03T08:00"))]);
    renderWithStore(<Today />);
    expect(within(kain()).getByText(t.kainDone)).toBeInTheDocument();
    expect(screen.getByText(tpl(t.headDone, { n: 3 }))).toBeInTheDocument();
  });

  it("after a break, leads with the days recorded (which never go down), speaks kindly, and offers to log yesterday", () => {
    fake.setEntries(run(4, 3));
    renderWithStore(<Today />);
    const terms = within(kain()).getAllByRole("term").map((d) => d.textContent);
    expect(terms).toEqual([t.kainRecorded, t.streak]);
    expect(within(kain()).getByText(t.kainBackYesterday)).toBeInTheDocument();
    expect(within(kain()).getByRole("button", { name: t.kainBackfill })).toBeInTheDocument();
    expect(screen.getByText(t.headReturn)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/gagal|putus|hilang|sayang sekali/i);
  });

  it("does not offer to log yesterday when yesterday has a check-in, or when there was nothing before it", () => {
    fake.setEntries(run(1));
    const { unmount } = renderWithStore(<Today />);
    expect(screen.queryByRole("button", { name: t.kainBackfill })).not.toBeInTheDocument();
    unmount();
    fake.setEntries([entry(at("2026-12-03T08:00"))]);
    renderWithStore(<Today />);
    expect(screen.queryByRole("button", { name: t.kainBackfill })).not.toBeInTheDocument();
  });

  it("offers a reminder only where this device could have one and has none", async () => {
    fake.setEntries(run(2));
    const { go } = renderWithStore(<Today />);
    await userEvent.click(await within(kain()).findByRole("button", { name: t.kainRemind }));
    expect(go).toHaveBeenCalledWith("settings");
  });

  it.each(["on", "unsupported", "denied"] as const)("offers no reminder when push is %s", async (state) => {
    fake.push.set(state);
    fake.setEntries(run(2));
    renderWithStore(<Today />);
    await waitFor(() => expect(fn.pushState).toHaveBeenCalled());
    expect(within(kain()).queryByRole("button", { name: t.kainRemind })).not.toBeInTheDocument();
  });

  it("names the milestones in order, then every hundred days", () => {
    expect([0, 2, 3, 6, 7, 13, 20, 29, 49, 99, 199, 364, 365, 420].map(nextMilestone))
      .toEqual([3, 3, 7, 7, 14, 14, 21, 30, 50, 100, 200, 365, 400, 500]);
  });
});

describe("logging a forgotten yesterday", () => {
  it("sets the check-in to yesterday evening, says so, and saves it there; the streak joins up again", async () => {
    fake.setEntries(run(3, 2));
    renderWithStore(<Today />);
    await userEvent.click(screen.getByRole("button", { name: t.kainBackfill }));
    expect(screen.getByText(/^Untuk Rabu/)).toBeInTheDocument();
    await pick(t.good);
    await save();
    await waitFor(() => expect(fn.saveEntry).toHaveBeenCalledTimes(1));
    const saved = fn.saveEntry.mock.calls[0][0];
    expect(dayKey(saved.ts)).toBe("2026-12-02");
    expect(new Date(saved.ts).getHours()).toBe(20);
    expect(await screen.findByRole("status")).toHaveTextContent(t.rewardPast);
    expect(await within(kain()).findByText(tpl(t.kainKeep, { n: 5 }))).toBeInTheDocument();
  });

  it("can be put back to now before choosing a mood", async () => {
    fake.setEntries(run(3, 2));
    renderWithStore(<Today />);
    await userEvent.click(screen.getByRole("button", { name: t.kainBackfill }));
    await userEvent.click(screen.getByRole("button", { name: t.whenNow }));
    await pick(t.good);
    await save();
    await waitFor(() => expect(fn.saveEntry).toHaveBeenCalledTimes(1));
    expect(dayKey(fn.saveEntry.mock.calls[0][0].ts)).toBe("2026-12-03");
  });
});

describe("the reward after saving", () => {
  const status = () => screen.findByRole("status");

  it("greets the very first check-in", async () => {
    renderWithStore(<Today />);
    await pick(t.okay); await save();
    expect(await status()).toHaveTextContent(`${t.saved} ${t.rewardFirst}`);
  });

  it("names a streak milestone", async () => {
    fake.setEntries(run(6));
    renderWithStore(<Today />);
    await pick(t.good); await save();
    expect(await status()).toHaveTextContent(tpl(t.rewardMilestone, { n: 7 }));
  });

  it("acknowledges a hard check-in instead of celebrating it, even on a milestone", async () => {
    fake.setEntries(run(6));
    renderWithStore(<Today />);
    await pick(t.awful); await save();
    const text = (await status()).textContent ?? "";
    expect(t.rewardHard.some((line) => text.includes(line))).toBe(true);
    expect(text).not.toContain(tpl(t.rewardMilestone, { n: 7 }));
  });

  it.each([
    ["the first check-in ever", [] as ReturnType<typeof run>],
    ["a second check-in today", [entry(at("2026-12-03T08:00"))]],
  ])("acknowledges a hard check-in on %s too", async (_name, before) => {
    fake.setEntries(before);
    renderWithStore(<Today />);
    await pick(t.bad); await save();
    const text = (await status()).textContent ?? "";
    expect(t.rewardHard.some((line) => text.includes(line))).toBe(true);
  });

  it("on an ordinary day, says one line from a small set", async () => {
    fake.setEntries(run(1));
    renderWithStore(<Today />);
    await pick(t.good); await save();
    const text = (await status()).textContent ?? "";
    expect(t.rewardPool.some((line) => text.includes(line))).toBe(true);
  });

  it("a second check-in on the same day joins today's thread", async () => {
    fake.setEntries([...run(1), entry(at("2026-12-03T08:00"))]);
    renderWithStore(<Today />);
    await pick(t.good); await save();
    expect(await status()).toHaveTextContent(t.rewardAgain);
  });

  it("weaves today's thread in when it appears while the screen is open", async () => {
    fake.setEntries(run(2));
    renderWithStore(<Today />);
    expect(cloth().lastElementChild).toHaveClass("open");
    await pick(t.good); await save();
    await waitFor(() => expect(cloth().lastElementChild).toHaveClass("filled", "just"));
  });
});
