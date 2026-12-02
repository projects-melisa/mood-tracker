import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CheckIn from "../../../src/views/CheckIn";
import { at, freezeClock, unfreezeClock } from "../helpers";
import { fake, fn } from "./fakeLib";
import { renderWithStore, t } from "./render";

vi.mock("../../../src/lib/data", async () => (await import("./fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("./fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("./fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("./fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("./fakeLib")).pushModule());

beforeEach(() => { fake.reset(); freezeClock("2026-12-02T12:00"); });
afterEach(unfreezeClock);

async function open(user: ReturnType<typeof userEvent.setup>) {
  renderWithStore(<CheckIn />);
  await user.click(screen.getByRole("radio", { name: t.good }));
  return screen.getByLabelText(t.when) as HTMLInputElement;
}

describe("Check-in for a time in the past (P1)", () => {
  it("offers a date and time on a new check-in, set to now and not later than now", async () => {
    const field = await open(userEvent.setup());
    expect(field.type).toBe("datetime-local");
    expect(field.value).toBe("2026-12-02T12:00");
    expect(field.max).toBe("2026-12-02T12:00");
  });

  it("saves the entry with the chosen past time", async () => {
    const user = userEvent.setup();
    const field = await open(user);
    fireEvent.change(field, { target: { value: "2026-11-28T21:30" } });
    await user.click(screen.getByRole("button", { name: t.save }));
    expect(fn.saveEntry).toHaveBeenCalledTimes(1);
    expect(fn.saveEntry.mock.calls[0][0].ts).toBe(at("2026-11-28T21:30"));
  });

  it("keeps saving with the current time when the time is left alone", async () => {
    const user = userEvent.setup();
    await open(user);
    await user.click(screen.getByRole("button", { name: t.save }));
    expect(fn.saveEntry.mock.calls[0][0].ts).toBe(at("2026-12-02T12:00"));
  });

  it("rejects a time in the future and keeps what was typed", async () => {
    const user = userEvent.setup();
    const field = await open(user);
    fireEvent.change(field, { target: { value: "2026-12-03T08:00" } });
    await user.type(screen.getByRole("textbox", { name: t.note }), "later");
    await user.click(screen.getByRole("button", { name: t.save }));
    expect(fn.saveEntry).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(t.futureError);
    expect(screen.getByRole("textbox", { name: t.note })).toHaveValue("later");
  });

  it("'Set to now' puts the time back", async () => {
    const user = userEvent.setup();
    const field = await open(user);
    fireEvent.change(field, { target: { value: "2026-11-28T21:30" } });
    await user.click(screen.getByRole("button", { name: t.whenNow }));
    expect(field.value).toBe("2026-12-02T12:00");
  });

  it("the entry shows under the day it was logged for", async () => {
    const user = userEvent.setup();
    const field = await open(user);
    fireEvent.change(field, { target: { value: "2026-11-28T21:30" } });
    await user.click(screen.getByRole("button", { name: t.save }));
    const saved = fake.entries.get().entries[0];
    const { dayKey } = await import("../../../src/lib/db");
    expect(dayKey(saved.ts)).toBe("2026-11-28");
  });
});
