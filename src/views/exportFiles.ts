import { exportJson } from "../lib/data";
import { dayKey, type ExportV2 } from "../lib/db";
import { STRINGS, word } from "../i18n";
import { MOODS } from "../moods";

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A cell that starts with = + - @ (or a tab or CR) would be run as a formula by Excel and Sheets, so it gets a leading quote. */
const defuse = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
const csvCell = (raw: string) => {
  const v = defuse(raw);
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
};

export function toCsv(data: ExportV2): string {
  const tagName = new Map(data.settings.tags.map((x) => [x.id, x.label]));
  // Read by people in a spreadsheet, so headers and words are Indonesian. The JSON export keeps the stored (English) keys.
  const t = STRINGS;
  const energy = [t.energyLow, t.energyMid, t.energyHigh].map((s) => s.toLowerCase());
  const rows = [["tanggal", "jam", "mood", "label_mood", "energi", "emosi", "aktivitas", "catatan"]];
  for (const e of data.entries) {
    const d = new Date(e.ts);
    rows.push([dayKey(d), d.toTimeString().slice(0, 5), String(e.mood), t[MOODS[e.mood - 1].key as "good"], e.energy ? energy[e.energy - 1] : "",
      e.emotions.map(word).join("; "), e.tags.map((id) => word(tagName.get(id) ?? id)).join("; "), e.note]);
  }
  return rows.map((r) => r.map(csvCell).join(",")).join("\n");
}

/** Reads everything through the data layer (server copy when there is one) and saves it as a file. */
export async function saveExport(kind: "json" | "csv") {
  const data = await exportJson();
  const stamp = dayKey(Date.now());
  if (kind === "json") download(`rasa-${stamp}.json`, JSON.stringify(data, null, 2), "application/json");
  else download(`rasa-${stamp}.csv`, toCsv(data), "text/csv");
}
