import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fake, fn } from "./fakeLib";
import { renderWithStore, t } from "./render";

vi.mock("../../../src/lib/data", async () => (await import("./fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("./fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("./fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("./fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("./fakeLib")).pushModule());

beforeEach(() => fake.reset());

import { stringsFor } from "../../../src/i18n";
import { AccountError } from "../../../src/lib/auth";
import Consent from "../../../src/views/Consent";

const age = () => screen.getByRole("checkbox", { name: t.consentAge });
const agree = () => screen.getByRole("checkbox", { name: /Saya setuju Rasa menyimpan dan menyinkronkan/ });
const accept = () => screen.getByRole("button", { name: t.consentAccept });

describe("Consent screen (PR-03, PR-04, PR-08)", () => {
  it("starts with both boxes unticked and the agree button disabled", () => {
    renderWithStore(<Consent onDone={() => {}} />);
    expect(age()).not.toBeChecked();
    expect(agree()).not.toBeChecked();
    expect(accept()).toBeDisabled();
  });

  it("moves focus to the heading when the screen appears, so keyboard and screen reader users start there", () => {
    renderWithStore(<Consent onDone={() => {}} />);
    expect(screen.getByRole("heading", { name: t.consentTitle })).toHaveFocus();
  });

  it("the agree button needs the age box AND the consent box", async () => {
    const user = userEvent.setup();
    renderWithStore(<Consent onDone={() => {}} />);
    await user.click(agree());
    expect(accept()).toBeDisabled();
    await user.click(age());
    expect(accept()).toBeEnabled();
    await user.click(agree());
    expect(accept()).toBeDisabled();
  });

  it("lists what, why, where, how long and the user's control, and says Rasa is not a medical device", () => {
    renderWithStore(<Consent onDone={() => {}} />);
    for (const label of [t.consentWhatLabel, t.consentWhyLabel, t.consentWhereLabel, t.consentHowLongLabel, t.consentControlLabel]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText(t.consentNotMedical)).toBeInTheDocument();
  });

  it("links to the privacy notice", async () => {
    const { go } = renderWithStore(<Consent onDone={() => {}} />);
    // two links: one in the text, one in the agree label; both open the same page
    const links = screen.getAllByRole("link", { name: t.privacyLink });
    expect(links.length).toBeGreaterThanOrEqual(1);
    await userEvent.click(links[0]);
    expect(go).toHaveBeenCalledWith("privacy");
  });

  it("agreeing calls giveConsent with the language and the age statement, then finishes", async () => {
    const user = userEvent.setup();
    const onDone = vi.fn();
    renderWithStore(<Consent onDone={onDone} />);
    await user.click(age()); await user.click(agree()); await user.click(accept());
    expect(fn.giveConsent).toHaveBeenCalledWith({ locale: "id", ageConfirmed: true });
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("agreed"));
  });

  it("'Keep on this device only' never calls the server and still finishes (PR-03)", async () => {
    const onDone = vi.fn();
    renderWithStore(<Consent onDone={onDone} />);
    await userEvent.click(screen.getByRole("button", { name: t.consentDecline }));
    expect(fn.giveConsent).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledWith("declined");
  });

  for (const code of ["offline", "server", "age_not_confirmed"] as const) {
    it(`shows the message for "${code}" and stays on the screen`, async () => {
      const user = userEvent.setup();
      const onDone = vi.fn();
      fn.giveConsent.mockRejectedValueOnce(new AccountError(code));
      renderWithStore(<Consent onDone={onDone} />);
      await user.click(age()); await user.click(agree()); await user.click(accept());
      expect(await screen.findByRole("alert")).toHaveTextContent(t.accountErr[code]);
      expect(onDone).not.toHaveBeenCalled();
      expect(accept()).toBeEnabled(); // can retry
    });
  }

  it("explains a changed notice when consent is out of date (PR-07)", () => {
    fake.signIn({ consent: "outdated" });
    renderWithStore(<Consent onDone={() => {}} />);
    expect(screen.getByText(t.consentOutdated)).toBeInTheDocument();
  });

  it("is in Indonesian for an Indonesian user, with the consent text of the notice", async () => {
    fake.prefs.set((p) => ({ ...p, lang: "id" }));
    const id = stringsFor("local");
    renderWithStore(<Consent onDone={() => {}} />);
    expect(screen.getByRole("heading", { name: id.consentTitle })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: id.consentAge }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Saya setuju Rasa menyimpan/ }));
    await userEvent.click(screen.getByRole("button", { name: id.consentAccept }));
    expect(fn.giveConsent).toHaveBeenCalledWith({ locale: "id", ageConfirmed: true });
  });
});
