import type { PdfVectors } from "./pdf-plan";

/** The parts of pdf.js used here (the browser and Node builds are passed in). */
export interface PdfJs {
  OPS: Record<string, number>;
  getDocument(src: { data: Uint8Array; isEvalSupported?: boolean; useSystemFonts?: boolean }): { promise: Promise<PdfDoc> };
}
interface PdfDoc {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
  destroy(): Promise<void>;
}
interface PdfPage {
  view: number[];
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[][] }>;
  getTextContent(): Promise<{ items: unknown[] }>;
}

type M = [number, number, number, number, number, number];
const mul = (m: M, n: M): M => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];

/** Draw-op codes inside pdf.js path data (DrawOPS). */
const MOVE = 0, LINE = 1, CURVE = 2, QUAD = 3, CLOSE = 4;

/**
 * Read closed outlines and text from each page of a PDF. Returns the page with
 * the most closed outlines (the plan sheet, usually page 1).
 */
export async function readPdfVectors(pdfjs: PdfJs, data: Uint8Array): Promise<PdfVectors & { pages: number; pageNumber: number }> {
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: false }).promise;
  try {
    let best: (PdfVectors & { pageNumber: number }) | null = null;
    for (let n = 1; n <= Math.min(doc.numPages, 20); n++) {
      const v = await readPage(pdfjs, await doc.getPage(n));
      if (!best || v.polygons.length > best.polygons.length) best = { ...v, pageNumber: n };
    }
    return { ...(best ?? { polygons: [], texts: [], page: { width: 0, height: 0 }, pageNumber: 1 }), pages: doc.numPages };
  } finally {
    await doc.destroy();
  }
}

async function readPage(pdfjs: PdfJs, page: PdfPage): Promise<PdfVectors> {
  const OPS = pdfjs.OPS;
  const fills = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].filter((x) => x !== undefined));
  const ops = await page.getOperatorList();
  const polygons: { x: number; y: number }[][] = [];
  let ctm: M = [1, 0, 0, 1, 0, 0];
  const stack: M[] = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.transform) ctm = mul(args as M, ctm);
    else if (fn === OPS.constructPath) {
      const paint = args[0] as number;
      const raw = (args[1] as unknown[])?.[0];
      if (!raw || typeof raw !== "object" || !("length" in raw)) continue;
      const d = raw as ArrayLike<number>;
      const at = (x: number, y: number) => ({ x: ctm[0] * x + ctm[2] * y + ctm[4], y: ctm[1] * x + ctm[3] * y + ctm[5] });
      let cur: { x: number; y: number }[] = [];
      const finish = (closed: boolean) => {
        if (cur.length >= 3 && (closed || fills.has(paint))) polygons.push(cur);
        cur = [];
      };
      for (let k = 0; k < d.length; ) {
        const op = d[k++];
        if (op === MOVE) {
          finish(false);
          cur.push(at(d[k], d[k + 1]));
          k += 2;
        } else if (op === LINE) {
          cur.push(at(d[k], d[k + 1]));
          k += 2;
        } else if (op === CURVE) {
          cur.push(at(d[k + 4], d[k + 5]));
          k += 6;
        } else if (op === QUAD) {
          cur.push(at(d[k + 2], d[k + 3]));
          k += 4;
        } else if (op === CLOSE) finish(true);
        else break;
      }
      const first = cur[0];
      const last = cur[cur.length - 1];
      finish(!!first && !!last && cur.length > 3 && Math.hypot(first.x - last.x, first.y - last.y) < 0.5);
    }
  }
  const content = await page.getTextContent();
  const texts = (content.items as { str?: string; transform?: number[]; width?: number }[])
    .filter((t) => t.str && t.transform)
    .map((t) => ({ str: t.str!, x: t.transform![4], y: t.transform![5], size: Math.hypot(t.transform![2], t.transform![3]) || 10, width: t.width ?? 0 }));
  const [x0, y0, x1, y1] = page.view;
  return { polygons, texts, page: { width: x1 - x0, height: y1 - y0 } };
}
