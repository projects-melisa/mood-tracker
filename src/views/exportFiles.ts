import { exportJson } from "../lib/data";
import { dayKey, type ExportV2 } from "../lib/db";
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
  const rows = [["date", "time", "mood", "mood_label", "energy", "emotions", "activities", "note"]];
  for (const e of data.entries) {
    const d = new Date(e.ts);
    rows.push([dayKey(d), d.toTimeString().slice(0, 5), String(e.mood), MOODS[e.mood - 1].key, e.energy ? ["low", "medium", "high"][e.energy - 1] : "",
      e.emotions.join("; "), e.tags.map((id) => tagName.get(id) ?? id).join("; "), e.note]);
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
