import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fake } from "./fakeLib";
import { renderWithStore } from "./render";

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
    expect(screen.getByRole("heading", { level: 1, name: "Pemberitahuan privasi Rasa" })).toBeInTheDocument();
  });

  it("renders the notice in Indonesian: sections, a table, and the health-data statement", () => {
    renderWithStore(<Privacy />);
    expect(screen.getByRole("heading", { name: "Data yang kami simpan dan alasannya" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Hak-hakmu" })).toBeInTheDocument();
    expect(screen.getAllByRole("table").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/data kesehatan/).length).toBeGreaterThan(0);
  });

  it("offers no language switch: the app is Indonesian only", () => {
    renderWithStore(<Privacy />);
    expect(screen.queryByRole("button", { name: "English" })).not.toBeInTheDocument();
  });

  it("does not show the consent-screen draft that follows the notice in the source file", () => {
    renderWithStore(<Privacy />);
    expect(screen.queryByText(/Agree and sync/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Withdraw-consent dialog/)).not.toBeInTheDocument();
  });

  it("has a way back", async () => {
    const user = userEvent.setup();
    const { goBack } = renderWithStore(<Privacy />);
    await user.click(screen.getByRole("button", { name: new RegExp(stringsFor("local").back) }));
    expect(goBack).toHaveBeenCalled();
  });

  it("places no markup from the notice into the page as HTML", () => {
    const { container } = renderWithStore(<Privacy />);
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).not.toContain("<!--");
    expect(container.textContent).not.toContain("**");
  });
});
