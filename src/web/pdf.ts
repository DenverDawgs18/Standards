import type { PdfJs } from "../shared/importers/pdf-read";

let loading: Promise<PdfJs> | null = null;

/**
 * Load pdf.js on first use. The worker module runs on the main thread
 * (pdf.js picks up globalThis.pdfjsWorker), so the app stays one bundle with
 * no separate worker file to host.
 */
export function loadPdfJs(): Promise<PdfJs> {
  loading ??= Promise.all([import("pdfjs-dist/legacy/build/pdf.min.mjs"), import("pdfjs-dist/legacy/build/pdf.worker.min.mjs")]).then(([pdfjs, worker]) => {
    (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker;
    return pdfjs as unknown as PdfJs;
  });
  return loading;
}
