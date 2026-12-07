// The lazy chunk behind "Unduh PDF" (D32): loaded with import() on the first tap, so the main bundle stays as it was.
import { reportFileName } from "./deliver";
import { loadReportFonts } from "./fonts";
import type { ReportModel } from "./model";
import { renderReport } from "./pdf/render";

export { buildReport } from "./model";

/** Renders the report and wraps it as a file named after the period (never after a person). */
export async function makeReportPdf(model: ReportModel): Promise<File> {
  const { bytes } = await renderReport(model, await loadReportFonts());
  return new File([bytes as BlobPart], reportFileName(model.from, model.to), { type: "application/pdf", lastModified: model.generatedAt });
}

