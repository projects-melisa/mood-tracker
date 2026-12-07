import { fireEvent, screen, waitFor, within } from "@testing-library/react";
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
import { DataError } from "../../../src/lib/data";
import { PushError } from "../../../src/lib/push";
import Settings from "../../../src/views/Settings";
import { at, entry } from "../helpers";
import { captureDownloads } from "./downloads";

afterEach(() => vi.restoreAllMocks());
const ta = stringsFor("account");

describe("Settings: text that depends on the mode (PR-10)", () => {
  it("local mode says check-ins are stored only on this device", () => {
    renderWithStore(<Settings />);
    expect(screen.getByText(t.dataHint)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.deleteAll })).toBeInTheDocument();
  });

  it("account mode does not say that, and the wipe button says what it removes", () => {
    fake.signIn();
    renderWithStore(<Settings />);
    expect(screen.getByText(ta.dataHint)).toBeInTheDocument();
    expect(screen.queryByText(/only on this device/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: ta.deleteAll })).toBeInTheDocument();
  });

  it("links to the privacy notice and keeps the not-a-medical-device note", async () => {
    const { go } = renderWithStore(<Settings />);
    const links = screen.getAllByRole("link", { name: t.privacyLink });
    await userEvent.click(links[links.length - 1]);
    expect(go).toHaveBeenCalledWith("privacy");
    expect(screen.getByText(t.about)).toBeInTheDocument();
  });

  it("contains the account card", () => {
    renderWithStore(<Settings />);
    expect(screen.getByRole("heading", { name: t.accountTitle })).toBeInTheDocument();
  });
});

describe("Settings: deleting data uses a dialog, never confirm() or prompt()", () => {
  it("asks first, wipes only after the typed word, and calls neither native dialog", async () => {
    const user = userEvent.setup();
    const prompt = vi.spyOn(window, "prompt"), confirm = vi.spyOn(window, "confirm");
    fake.setEntries([entry(at("2026-11-20T10:00"))]);
    renderWithStore(<Settings />);
    await user.click(screen.getByRole("button", { name: t.deleteAll }));
    const d = await screen.findByRole("alertdialog", { name: t.wipeTitle });
    expect(d).toHaveTextContent(t.wipeBody);
    expect(fn.wipeDevice).not.toHaveBeenCalled();
    await user.type(within(d).getByRole("textbox", { name: tpl(t.typeToConfirm, { word: t.deleteWord }) }), t.deleteWord);
    await user.click(within(d).getByRole("button", { name: t.deleteAll }));
    expect(fn.wipeDevice).toHaveBeenCalledTimes(1);
    expect(prompt).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("a failing wipe says so in the dialog, keeps it open and does not leak a rejection", async () => {
    const user = userEvent.setup();
    fn.wipeDevice.mockRejectedValueOnce(new DataError("storage_full"));
    renderWithStore(<Settings />);
    await user.click(screen.getByRole("button", { name: t.deleteAll }));
    const d = await screen.findByRole("alertdialog", { name: t.wipeTitle });
    await user.type(within(d).getByRole("textbox"), t.deleteWord);
    await user.click(within(d).getByRole("button", { name: t.deleteAll }));
    expect(await within(d).findByRole("alert")).toHaveTextContent(t.dataErr.storage_full);
    expect(within(d).getByRole("button", { name: t.deleteAll })).toBeEnabled();
  });

  it("cancelling wipes nothing", async () => {
    renderWithStore(<Settings />);
    await userEvent.click(screen.getByRole("button", { name: t.deleteAll }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: t.cancel }));
    expect(fn.wipeDevice).not.toHaveBeenCalled();
  });
});

describe("Settings: export and import", () => {
  it("exports the v2 JSON from the data layer", async () => {
    const files = captureDownloads();
    fake.setEntries([entry(at("2026-11-20T10:00"), { mood: 4, note: "hi" })]);
    renderWithStore(<Settings />);
    await userEvent.click(screen.getByRole("button", { name: t.exportJson }));
    await waitFor(() => expect(files).toHaveLength(1));
    const json = JSON.parse(await files[0].text());
    expect(json).toMatchObject({ app: "rasa", version: 2 });
    expect(json.entries).toHaveLength(1);
    expect(files[0].name).toMatch(/^rasa-\d{4}-\d{2}-\d{2}\.json$/);
  });

  it("exports a CSV with one row per check-in, quoting commas and quotes in notes", async () => {
    const files = captureDownloads();
    fake.setEntries([entry(at("2026-11-20T10:00"), { mood: 2, energy: 1, emotions: ["tired"], tags: ["work"], note: 'long, "hard" day' })]);
    renderWithStore(<Settings />);
    await userEvent.click(screen.getByRole("button", { name: t.exportCsv }));
    await waitFor(() => expect(files).toHaveLength(1));
    const lines = (await files[0].text()).split("\n");
    // In Indonesian, like the rest of the app: a CSV is read by people in a spreadsheet. The JSON export keeps the stored keys.
    expect(lines[0]).toBe("tanggal,jam,mood,label_mood,energi,emosi,aktivitas,catatan");
    expect(lines[1]).toBe('2026-11-20,10:00,2,kurang baik,rendah,lelah,kerja,"long, ""hard"" day"');
  });

  const upload = (json: string) => {
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File([json], "x.json", { type: "application/json" })] } });
  };

  it("imports a file and reports how many entries were imported and skipped", async () => {
    fn.importFile.mockResolvedValueOnce({ imported: 3, skipped: 1, tagsAdded: 2 });
    renderWithStore(<Settings />);
    upload(JSON.stringify({ app: "rasa", version: 1, entries: [] }));
    const status = await screen.findByText(tpl(t.importDone, { imported: 3, skipped: 1 }), { exact: false });
    expect(status).toHaveTextContent(tpl(t.importTags, { n: 2 }));
    expect(fn.importFile).toHaveBeenCalledWith({ app: "rasa", version: 1, entries: [] });
  });

  it("a file that is not JSON gets the 'not a Rasa export' message", async () => {
    renderWithStore(<Settings />);
    upload("not json {");
    expect(await screen.findByRole("alert")).toHaveTextContent(t.dataErr.invalid_file);
    expect(fn.importFile).not.toHaveBeenCalled();
  });

  it("maps data-layer error codes to messages", async () => {
    fn.importFile.mockRejectedValueOnce(new DataError("storage_full"));
    renderWithStore(<Settings />);
    upload("[]");
    expect(await screen.findByRole("alert")).toHaveTextContent(t.dataErr.storage_full);
  });
});

describe("Settings: reminders", () => {
  it("offers reminders without an account (D26)", async () => {
    fn.pushState.mockResolvedValue("off");
    renderWithStore(<Settings />);
    expect(await screen.findByRole("button", { name: t.enable })).toBeInTheDocument();
    expect(screen.getByText(t.remindersHint)).toBeInTheDocument();
  });

  it("turns reminders on with a click and no arguments (times come from this device's prefs)", async () => {
    fn.pushState.mockResolvedValue("off");
    renderWithStore(<Settings />);
    await userEvent.click(await screen.findByRole("button", { name: t.enable }));
    expect(fn.enablePush).toHaveBeenCalledWith();
    expect(await screen.findByText(t.pushOn)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.disable })).toBeInTheDocument();
  });

  for (const code of ["denied", "subscription_limit", "rate_limited", "offline", "server", "endpoint_not_allowed"] as const) {
    it(`shows the message for push error "${code}"`, async () => {
      fn.pushState.mockResolvedValue("off");
      fn.enablePush.mockRejectedValueOnce(new PushError(code));
      renderWithStore(<Settings />);
      await userEvent.click(await screen.findByRole("button", { name: t.enable }));
      expect(await screen.findByRole("alert")).toHaveTextContent(t.pushErr[code]);
    });
  }

  it("turns off and sends a test when on, and says where to look when nothing shows", async () => {
    fn.pushState.mockResolvedValue("on");
    renderWithStore(<Settings />);
    expect(await screen.findByText(t.pushTroubleshoot)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: t.test }));
    expect(fn.testPush).toHaveBeenCalled();
    expect(await screen.findByText(t.pushTestSent)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: t.disable }));
    expect(fn.disablePush).toHaveBeenCalled();
  });

  it("editing the times goes through setPrefs (the lib syncs them), not through the push module", async () => {
    renderWithStore(<Settings />);
    await userEvent.click(screen.getByRole("button", { name: new RegExp(t.addTime) }));
    expect(fn.setPrefs).toHaveBeenCalledWith({ reminderTimes: ["20:00", "12:30"] });
  });
});

describe("Settings: a failing push check does not leak a rejection", () => {
  it("shows a message when the reminder state cannot be read", async () => {
    fn.pushState.mockRejectedValueOnce(new Error("idb"));
    renderWithStore(<Settings />);
    expect(await screen.findByRole("alert")).toHaveTextContent(t.pushErr.server);
  });
});

describe("Settings: language, theme, activities", () => {
  it("switches the theme as pressed buttons, and offers no language choice", async () => {
    renderWithStore(<Settings />);
    expect(screen.getByRole("button", { name: t.themeAuto })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: t.themeDark }));
    expect(fn.setPrefs).toHaveBeenCalledWith({ theme: "dark" });
    expect(screen.queryByRole("button", { name: "English" })).not.toBeInTheDocument();
  });

  it("adds a custom activity from 'emoji label' text", async () => {
    renderWithStore(<Settings />);
    await userEvent.type(screen.getByRole("textbox", { name: t.addTag }), "🎸 Guitar");
    await userEvent.click(screen.getByRole("button", { name: t.addTag }));
    const patch = fn.setPrefs.mock.calls.at(-1)![0] as { tags: { icon: string; label: string; group: string }[] };
    expect(patch.tags.at(-1)).toMatchObject({ icon: "🎸", label: "guitar", group: "custom" });
  });
});

describe("Settings: installing without the browser's prompt", () => {
  const realUa = navigator.userAgent;
  afterEach(() => { Object.defineProperty(navigator, "userAgent", { value: realUa, configurable: true }); fake.platform.set({ ios: false, standalone: false }); });

  it("on Android, says where in the browser menu to find it", () => {
    Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36", configurable: true });
    renderWithStore(<Settings />);
    expect(screen.getByText(t.installAndroid)).toBeInTheDocument();
  });

  it("on iPhone, the Safari steps", () => {
    fake.platform.set({ ios: true, standalone: false });
    renderWithStore(<Settings />);
    expect(screen.getByText(t.installIos)).toBeInTheDocument();
  });

  it("elsewhere, where to look and what to try when the browser cannot install", () => {
    renderWithStore(<Settings />);
    expect(screen.getByText(t.installOther)).toBeInTheDocument();
  });
});

describe("Settings: reminders on Android", () => {
  const realUa = navigator.userAgent;
  afterEach(() => { Object.defineProperty(navigator, "userAgent", { value: realUa, configurable: true }); });

  it("with reminders on, says how to make them pop up on screen instead of only reaching the tray", async () => {
    Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36", configurable: true });
    fn.pushState.mockResolvedValue("on");
    renderWithStore(<Settings />);
    expect(await screen.findByText(t.pushAndroidPopup)).toBeInTheDocument();
  });

  it("not on other systems", async () => {
    fn.pushState.mockResolvedValue("on");
    renderWithStore(<Settings />);
    await screen.findByText(t.pushTroubleshoot);
    expect(screen.queryByText(t.pushAndroidPopup)).not.toBeInTheDocument();
  });
});
