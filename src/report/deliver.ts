// Handing the finished PDF to the person: the share sheet on phones and tablets, a download everywhere else (D32).
import { STRINGS } from "../i18n";

/** The PDF writer needs Compression Streams (iOS 16.4+, every current desktop browser). Without them, Print stays. */
export const canMakePdf = () => typeof CompressionStream === "function" && typeof DecompressionStream === "function";

export type Delivery = "shared" | "downloaded" | "cancelled" | "needs-tap";

/** "rasa-laporan-2026-11-01_2026-11-30.pdf". */
export const reportFileName = (from: string, to: string) => `rasa-laporan-${from}_${to}.pdf`;

/** How long a download's object URL lives. Shorter breaks large files on iOS Safari. */
export const REVOKE_AFTER_MS = 60_000;

const coarse = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/**
 * Share only where it is what the person expects: the browser can share files and the main pointer is a finger.
 * Desktop browsers also say yes to canShare, but there "Unduh PDF" must put a file in Downloads.
 */
export function shouldShare(file: File): boolean {
  try {
    return typeof navigator.canShare === "function" && navigator.canShare({ files: [file] }) && coarse();
  } catch {
    return false;
  }
}

/** Whether this device would share rather than download, before any file exists (for the button's label). */
export const sharesFiles = () => typeof File === "function" && shouldShare(new File([], "x.pdf", { type: "application/pdf" }));

export function download(file: File): "downloaded" {
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement("a"), { href: url, download: file.name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
  return "downloaded";
}

/**
 * Opens the share sheet with the file and a generic title, and no text (share targets may log it).
 * Closing the sheet is "cancelled"; a lapsed tap (NotAllowedError) is "needs-tap", so the UI can ask for a fresh one;
 * any other failure falls back to a download.
 */
export async function share(file: File): Promise<Delivery> {
  try {
    await navigator.share({ files: [file], title: STRINGS.pdf.shareTitle });
    return "shared";
  } catch (e) {
    const name = (e as { name?: string } | null)?.name;
    if (name === "AbortError") return "cancelled";
    if (name === "NotAllowedError") return "needs-tap";
    return download(file);
  }
}

export async function deliver(file: File): Promise<Delivery> {
  return shouldShare(file) ? share(file) : download(file);
}
