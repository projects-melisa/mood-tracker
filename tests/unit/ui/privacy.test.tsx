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
import Privacy from "../../../src/views/Privacy";

describe("Privacy notice page (PR-09)", () => {
  it("opens with nobody signed in and no entries", () => {
    expect(fake.auth.get().status).toBe("signed-out");
    renderWithStore(<Privacy />);
    expect(screen.getByRole("heading", { level: 1, name: "Rasa privacy notice" })).toBeInTheDocument();
  });

  it("renders the English notice: sections, a table, and the health-data statement", () => {
    renderWithStore(<Privacy />);
    expect(screen.getByRole("heading", { name: "What we store and why" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Your rights" })).toBeInTheDocument();
    const table = screen.getAllByRole("table")[0];
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["What", "Why", "Legal basis"]);
    expect(screen.getAllByText(/health data/).length).toBeGreaterThan(0);
  });

  it("renders the Indonesian notice for an Indonesian user", () => {
    fake.prefs.set((p) => ({ ...p, lang: "id" }));
    renderWithStore(<Privacy />);
    expect(screen.getByRole("heading", { level: 1, name: "Pemberitahuan privasi Rasa" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Hak-hakmu" })).toBeInTheDocument();
  });

  it("does not show the consent-screen draft that follows the notice in the source file", () => {
    renderWithStore(<Privacy />);
    expect(screen.queryByText(/Agree and sync/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Withdraw-consent dialog/)).not.toBeInTheDocument();
  });

  it("has a language switch and a way back", async () => {
    const user = userEvent.setup();
    const { goBack } = renderWithStore(<Privacy />);
    await user.click(screen.getByRole("button", { name: "Bahasa Indonesia" }));
    expect(fn.setPrefs).toHaveBeenCalledWith({ lang: "id" });
    await user.click(screen.getByRole("button", { name: new RegExp(stringsFor("id", "local").back) }));
    expect(goBack).toHaveBeenCalled();
  });

  it("places no markup from the notice into the page as HTML", () => {
    const { container } = renderWithStore(<Privacy />);
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).not.toContain("<!--");
    expect(container.textContent).not.toContain("**");
  });
});
