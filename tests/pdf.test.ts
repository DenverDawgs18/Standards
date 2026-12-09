import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COMMON_SCALES, detectScale, planFromVectors } from "../src/shared/importers/pdf-plan";
import { readPdfVectors, type PdfJs } from "../src/shared/importers/pdf-read";
import { planFixes } from "../src/shared/remediation";

const load = async () => {
  const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as PdfJs;
  return readPdfVectors(pdfjs, new Uint8Array(readFileSync("samples/warehouse-plan.pdf")));
};

describe("PDF floor plan import", () => {
  it("reads labelled rooms at the scale written on the sheet", async () => {
    const r = planFromVectors(await load(), "Warehouse plan");
    expect(r.scale.source).toBe("sheet");
    const byName = Object.fromEntries(r.model.areas.map((a) => [a.name, a]));
    expect(Object.keys(byName).sort()).toEqual(["Electrical", "Lab", "Office", "Shipping", "Storage"]);
    expect(byName.Storage.floorArea_ft2).toBe(160 * 140);
    expect(byName.Storage.occupancy).toBe("warehouse");
    expect(byName.Electrical.occupancy).toBe("electrical-room");
    expect(byName.Office.plan).toEqual({ x_ft: 160, y_ft: 80, rotation_deg: 0 });
    expect(byName.Storage.plan).toEqual({ x_ft: 0, y_ft: 0, rotation_deg: 0 });
  });

  it("uses a chosen scale when the sheet has none", async () => {
    const v = await load();
    const noScale = { ...v, texts: v.texts.filter((t) => !/scale/i.test(t.str)) };
    expect(planFromVectors(noScale, "x").scale.source).toBe("assumed");
    const r = planFromVectors(noScale, "x", COMMON_SCALES.find((s) => s.label.startsWith("1/8"))!);
    // Drawn at 1/16", read at 1/8": half the size each way.
    expect(r.model.areas.find((a) => a.name === "Storage")!.floorArea_ft2).toBe(80 * 70);
  });

  it("parses common scale notations", () => {
    expect(detectScale(['SCALE: 1/8" = 1\'-0"'])!.ftPerPt).toBeCloseTo(1 / 9, 6);
    expect(detectScale(["Scale 1:100"])!.ftPerPt).toBeCloseTo(100 / 72 / 12, 6);
    expect(detectScale(['1" = 20\''])!.ftPerPt).toBeCloseTo(20 / 72, 6);
    expect(detectScale(["Ground floor"])).toBeNull();
  });

  it("gives the fix plan something to work with", async () => {
    const r = planFromVectors(await load(), "Warehouse plan");
    expect(planFixes(r.model).length).toBeGreaterThan(0);
  });
});
