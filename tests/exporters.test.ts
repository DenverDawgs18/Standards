import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { normalizeModel } from "../src/shared/model";
import { evaluate as runChecks } from "../src/shared/engine";
import { FINDING_COLUMNS, crc32, findingRows, findingsCsv, findingsTsv, findingsXlsx } from "../src/shared/exporters/findings";

const report = runChecks(normalizeModel(JSON.parse(readFileSync("samples/distribution-center.json", "utf8"))).model);

describe("findings export", () => {
  it("lists non-passing findings, failures first, with blank tracking columns", () => {
    const rows = findingRows(report);
    expect(rows.length).toBe(report.findings.filter((f) => f.status !== "pass").length);
    expect(rows[0][5]).toBe("Fail");
    expect(rows.every((r) => r.length === FINDING_COLUMNS.length)).toBe(true);
    expect(rows.every((r) => r.slice(-4).every((v) => v === ""))).toBe(true);
    expect(findingRows(report, { includePasses: true }).length).toBe(report.findings.length);
  });

  it("quotes CSV fields and keeps TSV on one line per finding", () => {
    const csv = findingsCsv(report);
    expect(csv.startsWith("﻿ID,Data sheet,")).toBe(true);
    const tsv = findingsTsv(report).replace(/\r\n$/, "").split("\r\n");
    expect(tsv.length).toBe(findingRows(report).length + 1);
    expect(tsv.every((l) => l.split("\t").length === FINDING_COLUMNS.length)).toBe(true);
  });

  it("computes the standard CRC-32", () => {
    expect(crc32(new TextEncoder().encode("123456789")).toString(16)).toBe("cbf43926");
  });

  it("writes a zip with the workbook parts", () => {
    const x = findingsXlsx(report);
    expect([...x.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const text = new TextDecoder().decode(x);
    for (const part of ["[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/styles.xml"]) expect(text).toContain(part);
    expect(text).toContain("Tracking status");
  });
});
