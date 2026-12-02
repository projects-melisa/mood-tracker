import { vi } from "vitest";

export type Download = { name: string; type: string; text: () => Promise<string> };

/** Captures files the app "downloads" (Blob + anchor click) instead of letting jsdom ignore them. */
export function captureDownloads() {
  const files: Download[] = [];
  let pending: Blob | null = null;
  URL.createObjectURL = vi.fn((b: Blob | MediaSource) => { pending = b as Blob; return "blob:test"; });
  URL.revokeObjectURL = vi.fn();
  const read = (b: Blob) => new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsText(b); });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    const blob = pending!;
    files.push({ name: this.download, type: blob.type, text: () => read(blob) });
  });
  return files;
}
