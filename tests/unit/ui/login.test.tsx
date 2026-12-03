import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fake, fn } from "./fakeLib";
import { renderWithStore, t } from "./render";

vi.mock("../../../src/lib/data", async () => (await import("./fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("./fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("./fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("./fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("./fakeLib")).pushModule());

beforeEach(() => fake.reset());

import { stringsFor, tpl } from "../../../src/i18n";
import { AuthFlowError, PASSWORD_MIN, type AuthErrorCode } from "../../../src/lib/auth";
import Login from "../../../src/views/Login";

const email = () => screen.getByRole("textbox", { name: t.emailLabel });
const password = () => screen.getByLabelText(t.passwordLabel);
const submit = (name = t.signIn) => screen.getByRole("button", { name });
/** The email route is one tap behind the Google button. */
function renderLogin() {
  const r = renderWithStore(<Login />);
  fireEvent.click(screen.getByRole("button", { name: t.signInEmailInstead }));
  return r;
}
async function fill(user: ReturnType<typeof userEvent.setup>, address = "ada@example.com", pw = "benang biru tua") {
  await user.type(email(), address);
  await user.type(password(), pw);
}

describe("Login: email and password (D29)", () => {
  it("shows the email and password fields and a privacy link before anyone is signed in (PR-09)", async () => {
    const { go } = renderLogin();
    expect(email()).toBeInTheDocument();
    expect(password()).toHaveAttribute("type", "password");
    await userEvent.click(screen.getByRole("link", { name: t.privacyLink }));
    expect(go).toHaveBeenCalledWith("privacy");
  });

  it("says that Rasa sends no email to the address", () => {
    renderLogin();
    expect(screen.getByText(t.loginEmailNote, { exact: false })).toBeInTheDocument();
  });

  it("signs in with what was typed; the button waits for both fields", async () => {
    const user = userEvent.setup();
    renderLogin();
    expect(submit()).toBeDisabled();
    await user.type(email(), "ada@example.com");
    expect(submit()).toBeDisabled();
    await user.type(password(), "benang biru tua");
    await user.click(submit());
    expect(fn.signInWithPassword).toHaveBeenCalledWith("ada@example.com", "benang biru tua");
    expect(fn.registerWithPassword).not.toHaveBeenCalled();
  });

  it("asks a password manager for the saved login when signing in, and for a new password when creating an account", async () => {
    renderLogin();
    expect(email()).toHaveAttribute("autocomplete", "username");
    expect(password()).toHaveAttribute("autocomplete", "current-password");
    await userEvent.click(screen.getByRole("button", { name: t.toRegister }));
    expect(email()).toHaveAttribute("autocomplete", "email");
    expect(password()).toHaveAttribute("autocomplete", "new-password");
  });

  it("creating an account names the minimum length and says plainly a lost password cannot be reset yet", async () => {
    const user = userEvent.setup();
    renderLogin();
    await user.click(screen.getByRole("button", { name: t.toRegister }));
    const rule = screen.getByText(tpl(t.passwordRule, { n: PASSWORD_MIN }));
    expect(screen.getByText(t.registerNote)).toBeInTheDocument();
    expect(password().getAttribute("aria-describedby")?.split(" ")).toContain(rule.parentElement!.id);
    await fill(user);
    await user.click(submit(t.createAccount));
    expect(fn.registerWithPassword).toHaveBeenCalledWith("ada@example.com", "benang biru tua");
    expect(fn.signInWithPassword).not.toHaveBeenCalled();
  });

  it("switches back to signing in, keeping what was typed", async () => {
    const user = userEvent.setup();
    renderLogin();
    await fill(user);
    await user.click(screen.getByRole("button", { name: t.toRegister }));
    await user.click(screen.getByRole("button", { name: t.toSignIn }));
    expect(email()).toHaveValue("ada@example.com");
    expect(submit()).toBeEnabled();
  });

  it("shows the password on request, and hides it again", async () => {
    const user = userEvent.setup();
    renderLogin();
    const reveal = screen.getByRole("button", { name: new RegExp(`^${t.showPassword}`) });
    expect(reveal).toHaveAttribute("aria-pressed", "false");
    await user.click(reveal);
    expect(password()).toHaveAttribute("type", "text");
    expect(reveal).toHaveAttribute("aria-pressed", "true");
    await user.click(reveal);
    expect(password()).toHaveAttribute("type", "password");
  });

  const codes: AuthErrorCode[] = ["invalid_email", "rate_limited", "offline", "unconfigured", "invalid_credentials", "email_taken", "weak_password", "unknown"];
  for (const code of codes) {
    it(`shows a readable message for the error "${code}" and keeps what was typed`, async () => {
      const user = userEvent.setup();
      fn.signInWithPassword.mockRejectedValueOnce(new AuthFlowError(code));
      renderLogin();
      await fill(user);
      await user.click(submit());
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(t.authErr[code]);
      expect(email()).toHaveValue("ada@example.com");
      expect(password()).toHaveValue("benang biru tua");
      expect(password().getAttribute("aria-describedby")).toContain(alert.id);
      expect(password()).toHaveAttribute("aria-invalid", "true");
    });
  }

  it("an unexpected error becomes the generic message, never a raw error string", async () => {
    const user = userEvent.setup();
    fn.signInWithPassword.mockRejectedValueOnce(new Error("boom: stack trace"));
    renderLogin();
    await fill(user);
    await user.click(submit());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(t.authErr.unknown);
    expect(alert).not.toHaveTextContent("boom");
  });

  it("speaks Indonesian", () => {
    renderLogin();
    expect(screen.getByRole("textbox", { name: stringsFor("local").emailLabel })).toBeInTheDocument();
    expect(screen.getByLabelText(stringsFor("local").passwordLabel)).toBeInTheDocument();
  });
});

describe("Login: Google first", () => {
  it("leads with Google, with email one tap behind it, and says what Google shares", () => {
    renderWithStore(<Login />);
    const buttons = screen.getAllByRole("button");
    expect(buttons[0]).toHaveAccessibleName(t.signInGoogle);
    expect(screen.queryByRole("textbox", { name: t.emailLabel })).not.toBeInTheDocument();
    expect(screen.getByText(t.loginGoogleNote, { exact: false })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: t.privacyLink })).toHaveLength(1);
  });

  it("goes to Google on one tap and shows that it is on its way", async () => {
    fn.signInWithGoogle.mockImplementationOnce(async () => {});
    renderWithStore(<Login />);
    await userEvent.click(screen.getByRole("button", { name: t.signInGoogle }));
    expect(fn.signInWithGoogle).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("button", { name: t.signingInGoogle })).toBeDisabled();
  });

  it.each(["provider_disabled", "offline", "unknown"] as const)("shows a readable message when Google sign-in fails with %s, and can be tried again", async (code) => {
    fn.signInWithGoogle.mockRejectedValueOnce(new AuthFlowError(code));
    renderWithStore(<Login />);
    await userEvent.click(screen.getByRole("button", { name: t.signInGoogle }));
    expect(await screen.findByRole("alert")).toHaveTextContent(t.authErr[code]);
    expect(screen.getByRole("button", { name: t.signInGoogle })).toBeEnabled();
  });

  it("moves focus to the email field when the email route is chosen", async () => {
    renderWithStore(<Login />);
    await userEvent.click(screen.getByRole("button", { name: t.signInEmailInstead }));
    expect(email()).toHaveFocus();
    expect(screen.queryByRole("button", { name: t.signInEmailInstead })).not.toBeInTheDocument();
  });
});
