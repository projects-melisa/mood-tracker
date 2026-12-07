import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STRINGS, tpl, word } from "../../../src/i18n";
import { emotionCounts, stats } from "../../../src/stats";
import Insights from "../../../src/views/Insights";
import Summary from "../../../src/views/Summary";
import { at, entry, freezeClock, unfreezeClock } from "../helpers";
import { fake, fn } from "./fakeLib";
import { renderWithStore, t } from "./render";

vi.mock("../../../src/lib/data", async () => (await import("./fakeLib")).dataModule());
vi.mock("../../../src/lib/prefs", async () => (await import("./fakeLib")).prefsModule());
vi.mock("../../../src/lib/auth", async () => (await import("./fakeLib")).authModule());
vi.mock("../../../src/lib/sync", async () => (await import("./fakeLib")).syncModule());
vi.mock("../../../src/lib/push", async () => (await import("./fakeLib")).pushModule());

// The PDF chunk and the share sheet are stand-ins here; report-model, report-pdf and report-deliver test the real ones.
const pdfMock = vi.hoisted(() => ({
  buildReport: vi.fn((input: unknown) => ({ input })),
  makeReportPdf: vi.fn(async () => new File(["%PDF-"], "rasa-laporan-2026-11-26_2026-12-02.pdf", { type: "application/pdf" })),
  deliver: vi.fn(async (): Promise<string> => "downloaded"),
  share: vi.fn(async (): Promise<string> => "shared"),
  download: vi.fn((): string => "downloaded"),
}));
vi.mock("../../../src/report", () => ({ buildReport: pdfMock.buildReport, makeReportPdf: pdfMock.makeReportPdf }));
vi.mock("../../../src/report/deliver", async (orig) => ({
  ...(await orig<typeof import("../../../src/report/deliver")>()),
  deliver: pdfMock.deliver, share: pdfMock.share, download: pdfMock.download,
}));

// Now is 2026-12-02 12:00. The last seven calendar days run from 26 November to today.
const FIXTURE = [
  entry(at("2026-12-02T09:00"), { mood: 4, emotions: ["calm"], tags: ["work"], note: "secret note A" }),
  entry(at("2026-12-01T20:00"), { mood: 2, emotions: ["anxious", "sad"], tags: ["work"] }),
  entry(at("2026-12-01T08:00"), { mood: 3 }),
  entry(at("2026-11-30T18:00"), { mood: 5, emotions: ["joyful"], tags: ["exercise"], note: "secret note B" }),
  entry(at("2026-11-26T10:00"), { mood: 1, emotions: ["sad"] }),
  entry(at("2026-11-10T10:00"), { mood: 5, emotions: ["proud"], note: "old note" }),
  // Just outside the calendar windows but inside a rolling 7 x 24 h / 30 x 24 h window: both views must leave them out.
  entry(at("2026-11-25T18:00"), { mood: 1 }),
  entry(at("2026-11-02T18:00"), { mood: 1 }),
];

beforeEach(() => {
  fake.reset(); freezeClock("2026-12-02T12:00"); fake.setEntries(FIXTURE); window.print = vi.fn();
  Object.values(pdfMock).forEach((m) => m.mockClear());
});
afterEach(unfreezeClock);

const stat = (label: string) => screen.getByText(label).closest("div")!.querySelector("dd")!.textContent!;
const one = (n: number) => n.toFixed(1);

describe("Printable summary (P1)", () => {
  it("Insights shows the 7 and 30 day averages as the mood word they round to, not as a number", () => {
    renderWithStore(<Insights />);
    const word = (avg: number) => { const k = (["awful", "bad", "okay", "good", "great"] as const)[Math.round(avg) - 1]; return t[k][0].toUpperCase() + t[k].slice(1); };
    const dd = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling ?? screen.getByText(label, { selector: "dt" }).parentElement!.querySelector("dd")!;
    expect(dd(t.avg7)).toHaveTextContent(new RegExp(`^${word(stats(FIXTURE).avg7)}$`));
    expect(dd(t.avg30)).toHaveTextContent(new RegExp(`^${word(stats(FIXTURE).avg30)}$`));
    expect(dd(t.avg7).textContent).not.toMatch(/\d/);
  });

  it("is reachable from Insights", async () => {
    const { go } = renderWithStore(<Insights />);
    await userEvent.click(screen.getByRole("button", { name: t.summaryOpen }));
    expect(go).toHaveBeenCalledWith("summary");
  });

  it("the numbers for the last 7 days equal what stats() reports for the same check-ins", () => {
    renderWithStore(<Summary />);
    const week = FIXTURE.filter((e) => e.ts >= at("2026-11-26T00:00"));
    expect(week).toHaveLength(5);
    expect(stat(t.summaryCheckins)).toBe("5");
    expect(stat(t.summaryDays)).toBe(String(stats(week).days.size));
    expect(stat(t.summaryAverage)).toContain("3.0");
    expect(stats(FIXTURE).avg7).toBeCloseTo(3, 10); // Insights shows the same number
    expect(stat(t.summaryAverage)).toContain(one(stats(FIXTURE).avg7));
  });

  it("the 30-day range matches stats().avg30 and counts the older entry", async () => {
    renderWithStore(<Summary />);
    await userEvent.click(screen.getByRole("button", { name: t.range30 }));
    expect(stat(t.summaryCheckins)).toBe(String(FIXTURE.length - 1)); // 2 November is outside the 30 days
    expect(stat(t.summaryAverage)).toContain("3.0");
    expect(stat(t.summaryAverage)).toContain(one(stats(FIXTURE).avg30));
  });

  it("a chosen date range only counts check-ins on those days, ends included", async () => {
    renderWithStore(<Summary />);
    await userEvent.click(screen.getByRole("button", { name: t.rangeCustom }));
    fireEvent.change(screen.getByLabelText(t.rangeFrom), { target: { value: "2026-11-30" } });
    fireEvent.change(screen.getByLabelText(t.rangeTo), { target: { value: "2026-12-01" } });
    const inRange = FIXTURE.filter((e) => e.ts >= at("2026-11-30T00:00") && e.ts < at("2026-12-02T00:00"));
    expect(inRange).toHaveLength(3);
    expect(stat(t.summaryCheckins)).toBe("3");
    expect(stat(t.summaryAverage)).toContain(one(stats(inRange).avg30));
  });

  it("explains an impossible range instead of showing numbers", async () => {
    renderWithStore(<Summary />);
    await userEvent.click(screen.getByRole("button", { name: t.rangeCustom }));
    fireEvent.change(screen.getByLabelText(t.rangeFrom), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText(t.rangeTo), { target: { value: "2026-11-01" } });
    expect(screen.getByRole("alert")).toHaveTextContent(t.rangeInvalid);
    expect(screen.queryByText(t.summaryCheckins)).not.toBeInTheDocument();
  });

  it("feelings and areas match emotionCounts() for the period", () => {
    renderWithStore(<Summary />);
    const week = FIXTURE.filter((e) => e.ts >= at("2026-11-26T00:00"));
    const emo = emotionCounts(week);
    const list = screen.getByRole("heading", { name: t.summaryTopEmotions }).parentElement!;
    expect(within(list).getAllByRole("listitem")).toHaveLength(emo.top.length);
    expect(within(list).getByText(new RegExp(word("sad"), "i")).textContent).toMatch(/2/);
    const quads = screen.getByRole("heading", { name: t.summaryQuadrants }).parentElement!;
    expect(within(quads).getByText(t.quad.red).closest("li")!.textContent).toContain(String(emo.quadrants.red));
  });

  it("leaves notes out unless they are chosen", async () => {
    renderWithStore(<Summary />);
    expect(screen.queryByText("secret note A")).not.toBeInTheDocument();
    expect(screen.queryByText("secret note B")).not.toBeInTheDocument();
    const box = screen.getByRole("checkbox", { name: t.includeNotes });
    expect(box).not.toBeChecked();
    await userEvent.click(box);
    expect(screen.getByText("secret note A")).toBeInTheDocument();
    expect(screen.getByText("secret note B")).toBeInTheDocument();
    expect(screen.queryByText("old note")).not.toBeInTheDocument(); // outside the range
  });

  it("prints through the browser's print dialog, from a secondary button called Cetak", async () => {
    renderWithStore(<Summary />);
    const print = screen.getByRole("button", { name: t.printSummary });
    expect(t.printSummary).toBe("Cetak");
    expect(print).not.toHaveClass("primary");
    await userEvent.click(print);
    expect(window.print).toHaveBeenCalledTimes(1);
  });

  it("says so when the period has no check-ins", async () => {
    fake.setEntries([]);
    renderWithStore(<Summary />);
    expect(screen.getByText(t.summaryNone)).toBeInTheDocument();
  });

  it("carries the not-a-medical-record footer, in Indonesian when that is the language", () => {
    fake.prefs.set((p) => ({ ...p, lang: "id" }));
    renderWithStore(<Summary />);
    expect(screen.getByText(/bukan rekam medis/)).toBeInTheDocument();
    expect(screen.getByText(STRINGS.summaryCheckins)).toBeInTheDocument();
    expect(tpl(STRINGS.summaryFooter, { date: "x" })).toMatch(/Rasa/);
  });
});

describe("Printable summary: print stylesheet", () => {
  it("prints only the summary sheet: navigation, help button and controls are hidden", async () => {
    const css = (await import("node:fs")).readFileSync(`${__dirname}/../../../src/styles.css`, "utf8");
    const print = css.slice(css.indexOf("@media print"));
    expect(print).toMatch(/\.tabbar/);
    expect(print).toMatch(/\.no-print/);
    expect(print).toMatch(/display:\s*none/);
  });
});

describe("Laporan PDF (D32)", () => {
  const pdfButton = () => screen.getByRole("button", { name: new RegExp(`^(${t.pdfDownload}|${t.pdfShare}|${t.pdfShareAgain}|${t.pdfBusy})$`) });
  const status = () => screen.getAllByRole("status").find((el) => el.classList.contains("pdf-status"))!;

  it("a card with two optional names, their hints, and the screen's only primary button", () => {
    renderWithStore(<Summary />);
    const card = screen.getByRole("region", { name: t.pdfTitle });
    const name = within(card).getByLabelText(t.pdfName), forName = within(card).getByLabelText(t.pdfFor);
    for (const input of [name, forName]) {
      expect(input).toHaveAttribute("type", "text");
      expect(input).toHaveAttribute("autocomplete", "off");
      expect(input).toHaveAttribute("maxlength", "80");
      expect(input.closest("form")).toBeNull();
    }
    // The doctor example belongs to "Untuk" only; the privacy sentence to both. Neither is part of a field's name.
    expect(name).toHaveAccessibleDescription(t.pdfNamesHint);
    expect(forName).toHaveAccessibleDescription(`${t.pdfForHint} ${t.pdfNamesHint}`);
    expect(name).toHaveAccessibleName(t.pdfName);
    expect(forName).toHaveAccessibleName(t.pdfFor);
    expect(pdfButton()).not.toHaveAttribute("aria-describedby"); // nothing to explain while it can be used
    expect(within(card).getByText(t.pdfIntro)).toBeInTheDocument();
    expect(document.querySelectorAll(".btn.primary")).toHaveLength(1);
    expect(pdfButton()).toHaveClass("primary");
    expect(pdfButton()).toBeEnabled();
  });

  it("is disabled for a period without check-ins, and says why", () => {
    fake.setEntries([]);
    renderWithStore(<Summary />);
    expect(pdfButton()).toBeDisabled();
    expect(pdfButton()).toHaveAccessibleDescription(t.pdfEmpty);
  });

  it("is disabled while the custom dates are the wrong way round, described by that error", async () => {
    renderWithStore(<Summary />);
    await userEvent.click(screen.getByRole("button", { name: t.rangeCustom }));
    fireEvent.change(screen.getByLabelText(t.rangeFrom), { target: { value: "2026-12-02" } });
    fireEvent.change(screen.getByLabelText(t.rangeTo), { target: { value: "2026-11-02" } });
    expect(pdfButton()).toBeDisabled();
    expect(pdfButton()).toHaveAccessibleDescription(t.rangeInvalid);
  });

  it("is disabled for a period over 366 days, and says why", async () => {
    renderWithStore(<Summary />);
    await userEvent.click(screen.getByRole("button", { name: t.rangeCustom }));
    fireEvent.change(screen.getByLabelText(t.rangeFrom), { target: { value: "2025-12-01" } });
    fireEvent.change(screen.getByLabelText(t.rangeTo), { target: { value: "2026-12-02" } }); // 367 days
    expect(pdfButton()).toBeDisabled();
    expect(pdfButton()).toHaveAccessibleDescription(expect.stringContaining(t.pdfTooLong));
    fireEvent.change(screen.getByLabelText(t.rangeFrom), { target: { value: "2025-12-02" } }); // 366 days
    expect(pdfButton()).toBeEnabled();
    expect(screen.queryByText(t.pdfTooLong)).not.toBeInTheDocument();
  });

  it("shows that it is working, then that the file is ready; the model gets the period, the notes choice and the names", async () => {
    let finish!: (f: File) => void;
    pdfMock.makeReportPdf.mockImplementationOnce(() => new Promise<File>((r) => { finish = r; }));
    renderWithStore(<Summary />);
    await userEvent.type(screen.getByLabelText(t.pdfName), "Dewi");
    await userEvent.click(pdfButton());
    await waitFor(() => expect(pdfButton()).toHaveAttribute("aria-busy", "true"));
    expect(pdfButton()).toHaveTextContent(t.pdfBusy);
    expect(pdfButton()).toHaveAttribute("aria-disabled", "true");
    expect(pdfButton()).not.toBeDisabled(); // focus stays on it
    expect(status()).toBeEmptyDOMElement(); // the button says it; announced once, not twice
    await userEvent.click(pdfButton()); // a second tap while busy does nothing
    expect(pdfMock.buildReport).toHaveBeenCalledTimes(1);
    expect(pdfMock.buildReport.mock.calls[0][0]).toMatchObject({ from: "2026-11-26", to: "2026-12-02", withNotes: false, personName: "Dewi", forName: "" });
    await act(async () => finish(new File(["%PDF-"], "rasa-laporan-2026-11-26_2026-12-02.pdf", { type: "application/pdf" })));
    await waitFor(() => expect(status()).toHaveTextContent(tpl(t.pdfReady, { file: "rasa-laporan-2026-11-26_2026-12-02.pdf" })));
    expect(pdfMock.deliver).toHaveBeenCalledTimes(1);
    expect(pdfButton()).toHaveTextContent(t.pdfDownload);
    expect(pdfButton()).not.toHaveAttribute("aria-busy");
  });

  it("a closed share sheet leaves no message", async () => {
    pdfMock.deliver.mockResolvedValueOnce("cancelled");
    renderWithStore(<Summary />);
    await userEvent.click(pdfButton());
    await waitFor(() => expect(pdfMock.deliver).toHaveBeenCalled());
    await waitFor(() => expect(status()).toBeEmptyDOMElement());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("when the share needs a fresh tap: Bagikan PDF shares the same file, Unduh saja downloads it, and a change drops it", async () => {
    pdfMock.deliver.mockResolvedValue("needs-tap");
    renderWithStore(<Summary />);
    await userEvent.click(pdfButton());
    await waitFor(() => expect(pdfButton()).toHaveTextContent(t.pdfShareAgain));
    expect(status()).toHaveTextContent(t.pdfReadyTap);
    expect(screen.getByRole("button", { name: t.pdfDownloadInstead })).toBeInTheDocument();
    await userEvent.click(pdfButton());
    expect(pdfMock.share).toHaveBeenCalledTimes(1);
    expect(pdfMock.makeReportPdf).toHaveBeenCalledTimes(1); // the file was not made again
    pdfMock.deliver.mockResolvedValue("downloaded");

    await userEvent.click(pdfButton()); // share resolved "shared": back to the ready state
    await userEvent.click(screen.getByRole("button", { name: t.range30 }));
    expect(screen.queryByRole("button", { name: t.pdfDownloadInstead })).not.toBeInTheDocument();
    expect(pdfButton()).toHaveTextContent(t.pdfDownload);
  });

  it("Unduh saja downloads the prepared file", async () => {
    pdfMock.deliver.mockResolvedValueOnce("needs-tap");
    renderWithStore(<Summary />);
    await userEvent.click(pdfButton());
    await userEvent.click(await screen.findByRole("button", { name: t.pdfDownloadInstead }));
    expect(pdfMock.download).toHaveBeenCalledWith(expect.any(File));
    await waitFor(() => expect(status()).toHaveTextContent(tpl(t.pdfReady, { file: "rasa-laporan-2026-11-26_2026-12-02.pdf" })));
  });

  it("a failure says so in an alert and points to Cetak", async () => {
    pdfMock.makeReportPdf.mockRejectedValueOnce(new Error("boom"));
    renderWithStore(<Summary />);
    await userEvent.click(pdfButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(t.pdfError);
    expect(pdfButton()).toHaveTextContent(t.pdfDownload);
  });

  it("typed names are never stored, synced or sent, and are gone after leaving the screen", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
    const first = renderWithStore(<Summary />);
    await userEvent.type(screen.getByLabelText(t.pdfName), "Dewi Rahasia");
    await userEvent.type(screen.getByLabelText(t.pdfFor), "dr. Rahasia");
    await userEvent.click(pdfButton());
    await waitFor(() => expect(pdfMock.deliver).toHaveBeenCalled());
    const stored = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + JSON.stringify(fake.prefs.get());
    expect(stored).not.toMatch(/Rahasia/);
    expect(fn.setPrefs).not.toHaveBeenCalled();
    expect(JSON.stringify(fetchSpy.mock.calls)).not.toMatch(/Rahasia/);
    first.unmount();
    renderWithStore(<Summary />);
    expect(screen.getByLabelText(t.pdfName)).toHaveValue("");
    expect(screen.getByLabelText(t.pdfFor)).toHaveValue("");
  });
});
