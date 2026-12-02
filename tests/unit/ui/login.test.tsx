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

import { stringsFor, tpl } from "../../../src/i18n";
import { AuthFlowError, type AuthErrorCode } from "../../../src/lib/auth";
import Login from "../../../src/views/Login";
import { OTP_LENGTH } from "../../../src/lib/internal";

const email = () => screen.getByRole("textbox", { name: t.emailLabel });
const codeLabel = tpl(t.codeLabel, { n: OTP_LENGTH });
const sendCode = () => screen.getByRole("button", { name: t.sendCode });

describe("Login: email, then an 8-digit code", () => {
  it("shows the email form and a privacy link before anyone is signed in (PR-09)", async () => {
    const { go } = renderWithStore(<Login />);
    expect(email()).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: t.privacyLink }));
    expect(go).toHaveBeenCalledWith("privacy");
  });

  it("asks for a code, then shows the code step naming the address", async () => {
    const user = userEvent.setup();
    renderWithStore(<Login />);
    await user.type(email(), "ada@example.com");
    await user.click(sendCode());
    expect(fn.requestCode).toHaveBeenCalledWith("ada@example.com");
    expect(await screen.findByText(/ada@example\.com/)).toBeInTheDocument();
    const code = screen.getByRole("textbox", { name: codeLabel });
    expect(code).toHaveAttribute("autocomplete", "one-time-code");
    expect(code).toHaveAttribute("inputmode", "numeric");
    expect(code).not.toHaveAttribute("maxlength"); // a maxlength would cut a pasted "1234 5678" short (WCAG 3.3.8); onChange caps the digits instead
    expect(code).toHaveFocus(); // the email field is gone, so focus must not fall back to the page
  });

  it("the field, its pattern and the text all follow the one OTP_LENGTH from the lib", async () => {
    const user = userEvent.setup();
    renderWithStore(<Login />);
    await user.type(email(), "ada@example.com");
    await user.click(sendCode());
    const code = await screen.findByRole("textbox", { name: codeLabel });
    await user.type(code, "1".repeat(OTP_LENGTH + 3));
    expect(code).toHaveValue("1".repeat(OTP_LENGTH)); // capped in onChange, not by a maxlength attribute (that would break pasting "1234 5678")
    expect(code).toHaveAttribute("pattern", `[0-9]{${OTP_LENGTH}}`);
    expect(OTP_LENGTH).toBe(8); // D19: if t06 changes the length, this fails on purpose and so do the texts below');
    for (const s of [stringsFor("en", "local"), stringsFor("id", "local")]) {
      expect(tpl(s.codeLabel, { n: OTP_LENGTH })).toContain(String(OTP_LENGTH));
      expect(tpl(s.codeSent, { email: "a@b.c", n: OTP_LENGTH })).toContain(String(OTP_LENGTH));
      expect(s.codeLabel + s.codeSent).not.toMatch(/\d/); // the length only comes in through {n}
    }
  });

  it("signs in with all eight digits; the button waits for them and non-digits are ignored", async () => {
    const user = userEvent.setup();
    renderWithStore(<Login />);
    await user.type(email(), "ada@example.com");
    await user.click(sendCode());
    const code = await screen.findByRole("textbox", { name: codeLabel });
    const signIn = screen.getByRole("button", { name: t.signIn });
    expect(signIn).toBeDisabled();
    await user.type(code, "12 34-5");
    expect(code).toHaveValue("12345");
    expect(signIn).toBeDisabled();
    await user.type(code, "6789");
    expect(code).toHaveValue("12345678");
    expect(signIn).toBeEnabled();
    await user.click(signIn);
    expect(fn.verifyCode).toHaveBeenCalledWith("ada@example.com", "12345678");
  });

  it("lets the user go back to change the email, or ask for a new code", async () => {
    const user = userEvent.setup();
    renderWithStore(<Login />);
    await user.type(email(), "ada@example.com");
    await user.click(sendCode());
    await user.click(await screen.findByRole("button", { name: t.resendCode }));
    expect(fn.requestCode).toHaveBeenCalledTimes(2);
    await user.click(screen.getByRole("button", { name: t.otherEmail }));
    expect(email()).toBeInTheDocument();
  });

  const codes: AuthErrorCode[] = ["invalid_email", "rate_limited", "invalid_code", "expired", "offline", "unconfigured", "unknown"];
  for (const code of codes) {
    it(`shows a readable message for the error "${code}" when asking for a code`, async () => {
      fn.requestCode.mockRejectedValueOnce(new AuthFlowError(code));
      renderWithStore(<Login />);
      await userEvent.type(email(), "ada@example.com");
      await userEvent.click(sendCode());
      expect(await screen.findByRole("alert")).toHaveTextContent(t.authErr[code]);
      expect(email()).toHaveValue("ada@example.com"); // nothing the user typed is lost
    });
  }

  it("shows the message for a wrong or expired code and keeps the code step open", async () => {
    const user = userEvent.setup();
    renderWithStore(<Login />);
    await user.type(email(), "ada@example.com");
    await user.click(sendCode());
    const code = await screen.findByRole("textbox", { name: codeLabel });
    fn.verifyCode.mockRejectedValueOnce(new AuthFlowError("invalid_code"));
    await user.type(code, "00000000");
    await user.click(screen.getByRole("button", { name: t.signIn }));
    expect(await screen.findByRole("alert")).toHaveTextContent(t.authErr.invalid_code);
    expect(screen.getByRole("textbox", { name: codeLabel })).toBeInTheDocument();
  });

  it("an unexpected error becomes the generic message, never a raw error string", async () => {
    fn.requestCode.mockRejectedValueOnce(new Error("boom: stack trace"));
    renderWithStore(<Login />);
    await userEvent.type(email(), "ada@example.com");
    await userEvent.click(sendCode());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(t.authErr.unknown);
    expect(alert).not.toHaveTextContent("boom");
  });

  it("speaks Indonesian when the language is Indonesian", () => {
    fake.prefs.set((p) => ({ ...p, lang: "id" }));
    renderWithStore(<Login />);
    expect(screen.getByRole("textbox", { name: stringsFor("id", "local").emailLabel })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: stringsFor("id", "local").privacyLink })).toBeInTheDocument();
  });
});
