import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STRINGS } from "../../../src/i18n";
import { canMakePdf, deliver, REVOKE_AFTER_MS, reportFileName, share, sharesFiles, shouldShare } from "../../../src/report/deliver";
import { captureDownloads } from "../ui/downloads";

const pdf = () => new File([new Uint8Array([37, 80, 68, 70])], reportFileName("2026-11-01", "2026-11-30"), { type: "application/pdf" });
const nav = navigator as Navigator & { share?: unknown; canShare?: unknown };
const matchMedia0 = window.matchMedia;

function device({ canShare, coarse, share: impl }: { canShare: boolean; coarse: boolean; share?: () => Promise<void> }) {
  const shareFn = vi.fn((_data: ShareData) => (impl ? impl() : Promise.resolve()));
  Object.defineProperty(nav, "canShare", { configurable: true, value: vi.fn(() => canShare) });
  Object.defineProperty(nav, "share", { configurable: true, value: shareFn });
  window.matchMedia = ((q: string) => ({ matches: q === "(pointer: coarse)" && coarse, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as unknown as typeof window.matchMedia;
  return shareFn;
}
const error = (name: string) => Object.assign(new Error(name), { name });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (nav as { share?: unknown }).share;
  delete (nav as { canShare?: unknown }).canShare;
  window.matchMedia = matchMedia0;
});

describe("report delivery", () => {
  it("names the file after the period only", () => {
    expect(reportFileName("2026-11-01", "2026-11-30")).toBe("rasa-laporan-2026-11-01_2026-11-30.pdf");
  });

  it("a phone that can share files gets the share sheet, with a generic title and no text", async () => {
    const files = captureDownloads();
    const s = device({ canShare: true, coarse: true });
    const f = pdf();
    expect(shouldShare(f)).toBe(true);
    expect(sharesFiles()).toBe(true);
    expect(await deliver(f)).toBe("shared");
    expect(s).toHaveBeenCalledWith({ files: [f], title: STRINGS.pdf.shareTitle });
    expect(s.mock.calls[0][0]).not.toHaveProperty("text");
    expect(files).toHaveLength(0);
  });

  it("closing the share sheet is a quiet cancel, without a download", async () => {
    const files = captureDownloads();
    device({ canShare: true, coarse: true, share: () => Promise.reject(error("AbortError")) });
    expect(await deliver(pdf())).toBe("cancelled");
    expect(files).toHaveLength(0);
  });

  it("a lapsed tap asks for a fresh one instead of downloading", async () => {
    const files = captureDownloads();
    device({ canShare: true, coarse: true, share: () => Promise.reject(error("NotAllowedError")) });
    expect(await deliver(pdf())).toBe("needs-tap");
    expect(files).toHaveLength(0);
  });

  it("any other share failure falls back to a download", async () => {
    const files = captureDownloads();
    device({ canShare: true, coarse: true, share: () => Promise.reject(error("DataError")) });
    expect(await share(pdf())).toBe("downloaded");
    expect(files.map((x) => x.name)).toEqual(["rasa-laporan-2026-11-01_2026-11-30.pdf"]);
  });

  for (const [label, d] of [["cannot share files", { canShare: false, coarse: true }], ["has a mouse", { canShare: true, coarse: false }]] as const) {
    it(`a device that ${label} downloads the file, and the link is revoked after 60 s`, async () => {
      const files = captureDownloads();
      const s = device(d);
      expect(await deliver(pdf())).toBe("downloaded");
      expect(s).not.toHaveBeenCalled();
      expect(files).toEqual([expect.objectContaining({ name: "rasa-laporan-2026-11-01_2026-11-30.pdf", type: "application/pdf" })]);
      vi.advanceTimersByTime(REVOKE_AFTER_MS - 1);
      expect(URL.revokeObjectURL).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test");
    });
  }

  it("without Web Share at all, it downloads", async () => {
    const files = captureDownloads();
    expect(shouldShare(pdf())).toBe(false);
    expect(await deliver(pdf())).toBe("downloaded");
    expect(files).toHaveLength(1);
  });

  it("the PDF needs Compression Streams", () => {
    expect(canMakePdf()).toBe(true);
    const saved = globalThis.CompressionStream;
    // @ts-expect-error simulating an older browser
    delete globalThis.CompressionStream;
    try { expect(canMakePdf()).toBe(false); } finally { globalThis.CompressionStream = saved; }
  });
});
