// Findings export: CSV, tab-separated (for pasting into a spreadsheet) and XLSX.
// The XLSX is written by hand (SpreadsheetML in a stored zip) so no library is needed.
import { SOURCES, type DataSheetId } from "../criteria";
import { CRITERIA_VERSION } from "../criteria-log";
import type { Report } from "../types";

const STATUS_LABEL = { fail: "Fail", warning: "Warning", unknown: "Needs info", pass: "Pass" } as const;

export const FINDING_COLUMNS = [
  "ID",
  "Data sheet",
  "Edition",
  "Check",
  "Location",
  "Status",
  "Severity",
  "Category",
  "Required",
  "Actual",
  "Finding",
  "Recommendation",
  "Missing info",
  // Blank columns for the team to track the fix.
  "Owner",
  "Due date",
  "Tracking status",
  "Notes",
] as const;

const TRACKING_COLUMNS = 4;

function edition(id: DataSheetId): string {
  const s = SOURCES[id];
  return s?.confirmed ? s.edition ?? "" : "public summary";
}

/** One row per finding, failures first, in the column order above. */
/** Assignments and comments from a shared project, keyed by "ruleId|location". */
export interface Tracking {
  tasks?: Record<string, { assignee: string; due?: string | null; status: "open" | "in-progress" | "done" }>;
  comments?: { findingKey: string; author: string; text: string; resolved?: boolean }[];
}
export type RowOptions = { includePasses?: boolean; tracking?: Tracking };
const TASK_LABEL = { open: "Open", "in-progress": "In progress", done: "Done" } as const;

export function findingRows(report: Report, opts: RowOptions = {}): string[][] {
  const order = { fail: 0, warning: 1, unknown: 2, pass: 3 } as const;
  const sev = { critical: 0, high: 1, medium: 2, low: 3 } as const;
  return report.findings
    .filter((f) => opts.includePasses || f.status !== "pass")
    .slice()
    .sort((a, b) => order[a.status] - order[b.status] || sev[a.severity] - sev[b.severity])
    .map((f, i) => [
      `F${String(i + 1).padStart(3, "0")}`,
      `DS ${f.dataSheet}`,
      edition(f.dataSheet),
      f.title,
      f.location ?? "Building",
      STATUS_LABEL[f.status],
      f.status === "pass" ? "" : f.severity,
      f.category,
      f.required ?? "",
      f.actual ?? "",
      f.message,
      f.recommendation ?? "",
      (f.missing ?? []).join("; "),
      ...tracking(`${f.ruleId}|${f.location ?? ""}`, opts.tracking),
    ]);
}

/** Owner, due date, tracking status and notes (open comments) for a finding. */
function tracking(key: string, t: Tracking | undefined): string[] {
  const task = t?.tasks?.[key];
  const notes = (t?.comments ?? []).filter((c) => c.findingKey === key && !c.resolved).map((c) => `${c.author}: ${c.text}`);
  return [task?.assignee ?? "", task?.due ?? "", task ? TASK_LABEL[task.status] : "", notes.join(" | ")];
}

function delimited(rows: string[][], sep: string, quote: (v: string) => string): string {
  return rows.map((r) => r.map(quote).join(sep)).join("\r\n") + "\r\n";
}

export function findingsCsv(report: Report, opts?: RowOptions): string {
  const q = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return "﻿" + delimited([[...FINDING_COLUMNS], ...findingRows(report, opts)], ",", q);
}

/** Tab-separated, for the clipboard: pastes straight into Excel or Google Sheets. */
export function findingsTsv(report: Report, opts?: RowOptions): string {
  const clean = (v: string) => v.replace(/[\t\r\n]+/g, " ");
  return delimited([[...FINDING_COLUMNS], ...findingRows(report, opts)], "\t", clean);
}

// ---------- XLSX ----------

const xmlEscape = (s: string) =>
  s
    // Characters XML 1.0 does not allow.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function colName(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function sheetXml(rows: string[][], widths: number[], styleOf: (r: number, c: number) => number, freeze: boolean, filter: boolean): string {
  const cols = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("");
  const body = rows
    .map(
      (r, ri) =>
        `<row r="${ri + 1}">` +
        r
          .map((v, ci) => {
            const ref = `${colName(ci)}${ri + 1}`;
            const s = styleOf(ri, ci);
            if (v === "") return s ? `<c r="${ref}" s="${s}"/>` : "";
            return `<c r="${ref}" t="inlineStr"${s ? ` s="${s}"` : ""}><is><t xml:space="preserve">${xmlEscape(v)}</t></is></c>`;
          })
          .join("") +
        `</row>`,
    )
    .join("");
  const last = `${colName(Math.max(0, widths.length - 1))}${rows.length}`;
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    (freeze
      ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      : "") +
    `<cols>${cols}</cols><sheetData>${body}</sheetData>` +
    (filter && rows.length > 1 ? `<autoFilter ref="A1:${last}"/>` : "") +
    `</worksheet>`
  );
}

// Styles: 0 default, 1 header, 2 wrapped, 3 fail, 4 warning, 5 needs info, 6 pass, 7 tracking (input) cell.
const STYLES =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
  `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
  `<fills count="8"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>` +
  ["FFE7E9EE", "FFF8D7DA", "FFFFF3CD", "FFE2E3E5", "FFD1E7DD", "FFFFFBEA"]
    .map((c) => `<fill><patternFill patternType="solid"><fgColor rgb="${c}"/><bgColor indexed="64"/></patternFill></fill>`)
    .join("") +
  `</fills>` +
  `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="8">` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
  `<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>` +
  [3, 4, 5, 6, 7]
    .map((f) => `<xf numFmtId="0" fontId="0" fillId="${f}" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>`)
    .join("") +
  `</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

const WIDTHS = [7, 10, 14, 34, 22, 11, 10, 20, 34, 34, 60, 60, 30, 16, 12, 16, 30];

export function findingsXlsx(report: Report, opts?: RowOptions): Uint8Array {
  const rows = [[...FINDING_COLUMNS], ...findingRows(report, opts)];
  const statusCol = FINDING_COLUMNS.indexOf("Status");
  const firstTracking = FINDING_COLUMNS.length - TRACKING_COLUMNS;
  const statusStyle: Record<string, number> = { Fail: 3, Warning: 4, "Needs info": 5, Pass: 6 };
  const findings = sheetXml(
    rows,
    WIDTHS,
    (r, c) => (r === 0 ? 1 : c === statusCol ? statusStyle[rows[r][c]] ?? 2 : c >= firstTracking ? 7 : 2),
    true,
    true,
  );

  const c = report.counts;
  const summaryRows = [
    ["Building", report.buildingName],
    ["Generated", report.generatedAt],
    ["Verdict", report.verdict],
    ["Score", String(report.score)],
    ["Failures", String(c.fail)],
    ["Warnings", String(c.warning)],
    ["Needs info", String(c.unknown)],
    ["Passes", String(c.pass)],
    ["Criteria version", CRITERIA_VERSION],
    ["", ""],
    ["Note", "This is a screening check against FM data sheets, not an FM approval. Confirm each finding against the current data sheet edition."],
  ];
  const summary = sheetXml(summaryRows, [18, 90], (r, c2) => (c2 === 0 && summaryRows[r][0] ? 1 : 2), false, false);

  const files: [string, string][] = [
    [
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
        `<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    ],
    [
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      "xl/workbook.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
        `<sheets><sheet name="Findings" sheetId="1" r:id="rId1"/><sheet name="Summary" sheetId="2" r:id="rId2"/></sheets>` +
        `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Findings!$A$1:$${colName(FINDING_COLUMNS.length - 1)}$${rows.length}</definedName></definedNames></workbook>`,
    ],
    [
      "xl/_rels/workbook.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>` +
        `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ],
    ["xl/styles.xml", STYLES],
    ["xl/worksheets/sheet1.xml", findings],
    ["xl/worksheets/sheet2.xml", summary],
  ];
  return zipStore(files.map(([name, text]) => [name, new TextEncoder().encode(text)]));
}

// ---------- minimal zip (stored, no compression) ----------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zipStore(files: [string, Uint8Array][]): Uint8Array {
  const enc = new TextEncoder();
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  // DOS date/time for 1980-01-01 00:00 keeps output deterministic.
  const dosTime = 0;
  const dosDate = (0 << 9) | (1 << 5) | 1;
  for (const [name, data] of files) {
    const n = enc.encode(name);
    const crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(6, 0x0800, true); // UTF-8 names
    h.setUint16(8, 0, true); // stored
    h.setUint16(10, dosTime, true);
    h.setUint16(12, dosDate, true);
    h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true);
    h.setUint32(22, data.length, true);
    h.setUint16(26, n.length, true);
    h.setUint16(28, 0, true);
    local.push(new Uint8Array(h.buffer), n, data);

    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true);
    c.setUint16(12, dosTime, true);
    c.setUint16(14, dosDate, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true);
    c.setUint32(24, data.length, true);
    c.setUint16(28, n.length, true);
    c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), n);
    offset += 30 + n.length + data.length;
  }
  const cdSize = central.reduce((s, b) => s + b.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, cdSize, true);
  e.setUint32(16, offset, true);
  const parts = [...local, ...central, new Uint8Array(e.buffer)];
  const out = new Uint8Array(parts.reduce((s, b) => s + b.length, 0));
  let p = 0;
  for (const b of parts) {
    out.set(b, p);
    p += b.length;
  }
  return out;
}
