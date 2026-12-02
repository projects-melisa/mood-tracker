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
import LocalDataDialog from "../../../src/views/LocalData";

describe("'Upload N check-ins?' (PR-06)", () => {
  beforeEach(() => { fake.signIn({ localDecision: "pending" }); fn.localDataCount.mockResolvedValue(132); });

  it("asks with the number of check-ins and does nothing until the user answers", async () => {
    renderWithStore(<LocalDataDialog open onClose={() => {}} />);
    expect(await screen.findByRole("dialog", { name: "Upload 132 check-ins from this device to your account?" })).toBeInTheDocument();
    expect(fn.uploadLocalData).not.toHaveBeenCalled();
  });

  it("says '1 check-in' for one", async () => {
    fn.localDataCount.mockResolvedValue(1);
    renderWithStore(<LocalDataDialog open onClose={() => {}} />);
    expect(await screen.findByRole("dialog", { name: tpl(t.uploadTitle, { count: "1 check-in" }) })).toBeInTheDocument();
  });

  it("Upload queues the data and closes", async () => {
    const onClose = vi.fn();
    renderWithStore(<LocalDataDialog open onClose={onClose} />);
    await screen.findByRole("dialog");
    await userEvent.click(screen.getByRole("button", { name: t.upload }));
    expect(fn.uploadLocalData).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("Not now closes without uploading or discarding anything", async () => {
    const onClose = vi.fn();
    renderWithStore(<LocalDataDialog open onClose={onClose} />);
    await screen.findByRole("dialog");
    await userEvent.click(screen.getByRole("button", { name: t.notNow }));
    expect(onClose).toHaveBeenCalled();
    expect(fn.uploadLocalData).not.toHaveBeenCalled();
    expect(fn.discardLocalData).not.toHaveBeenCalled();
  });

  it("'Don't upload' offers an export, then removes the device data only after a second confirmation", async () => {
    const user = userEvent.setup();
    renderWithStore(<LocalDataDialog open onClose={() => {}} />);
    await screen.findByRole("dialog");
    await user.click(screen.getByRole("button", { name: t.dontUpload }));
    expect(fn.discardLocalData).not.toHaveBeenCalled();
    const d = await screen.findByRole("alertdialog", { name: t.discardTitle });
    expect(within(d).getByRole("button", { name: t.exportCopy })).toBeInTheDocument();
    await user.click(within(d).getByRole("button", { name: t.discardConfirm }));
    expect(fn.discardLocalData).toHaveBeenCalledTimes(1);
  });

  it("shows the error text when the upload fails and keeps the dialog open", async () => {
    const { AccountError } = await import("../../../src/lib/auth");
    fn.uploadLocalData.mockRejectedValueOnce(new AccountError("offline"));
    const onClose = vi.fn();
    renderWithStore(<LocalDataDialog open onClose={onClose} />);
    await screen.findByRole("dialog");
    await userEvent.click(screen.getByRole("button", { name: t.upload }));
    expect(await screen.findByRole("alert")).toHaveTextContent(t.accountErr.offline);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("another account's data on this device: nothing is uploaded, export then remove or leave", async () => {
    fake.signIn({ localDecision: "foreign" });
    renderWithStore(<LocalDataDialog open onClose={() => {}} />);
    const d = await screen.findByRole("alertdialog", { name: t.foreignTitle });
    expect(within(d).queryByRole("button", { name: t.upload })).not.toBeInTheDocument();
    expect(within(d).getByRole("button", { name: t.exportCopy })).toBeInTheDocument();
    await userEvent.click(within(d).getByRole("button", { name: t.discardConfirm }));
    expect(fn.discardLocalData).toHaveBeenCalled();
  });

  it("Indonesian wording", async () => {
    fake.prefs.set((p) => ({ ...p, lang: "id" }));
    fn.localDataCount.mockResolvedValue(132);
    renderWithStore(<LocalDataDialog open onClose={() => {}} />);
    expect(await screen.findByRole("dialog", { name: "Unggah 132 check-in dari perangkat ini ke akunmu?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: stringsFor("id", "local").notNow })).toBeInTheDocument();
  });
});
