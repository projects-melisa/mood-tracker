// The font files the PDF embeds, as same-origin assets (precached by the service worker, so this works offline). Each
// Atkinson weight comes with its latin-ext subset, so names and words with Ł, ş, ğ or Đ print as written.
import regularUrl from "@fontsource/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-400-normal.woff?url";
import regularExtUrl from "@fontsource/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-ext-400-normal.woff?url";
import boldUrl from "@fontsource/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-700-normal.woff?url";
import boldExtUrl from "@fontsource/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-ext-700-normal.woff?url";
import serifUrl from "@fontsource/young-serif/files/young-serif-latin-400-normal.woff?url";
import type { ReportFonts } from "./pdf/render";

const get = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`font ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
};

let loaded: Promise<ReportFonts> | null = null;

export function loadReportFonts(): Promise<ReportFonts> {
  loaded ??= Promise.all([get(regularUrl), get(regularExtUrl), get(boldUrl), get(boldExtUrl), get(serifUrl)])
    .then(([regular, regularExt, bold, boldExt, serif]) => ({ regular, regularExt, bold, boldExt, serif }));
  loaded.catch(() => { loaded = null; });
  return loaded;
}
