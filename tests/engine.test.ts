import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { evaluate } from "../src/shared/engine";
import { parseIfc, parseRating } from "../src/shared/importers/ifc";
import { emptyModel, normalizeModel } from "../src/shared/model";
import { requiredWindClass } from "../src/shared/rules/building";
import { inRackMaxIncrement, nonstorageDesign, storageHoseDuration, transformerSeparation } from "../src/shared/criteria";
import { storageOptions } from "../src/shared/storage-tables";

const load = (f: string) => normalizeModel(JSON.parse(readFileSync(new URL(`../samples/${f}`, import.meta.url), "utf8")));
const statusOf = (report: ReturnType<typeof evaluate>, ruleId: string, location?: string) =>
  report.findings.filter((f) => f.ruleId === ruleId && (location === undefined || f.location === location)).map((f) => f.status);

describe("sample models", () => {
  it("parses both samples without schema issues", () => {
    expect(load("distribution-center.json").issues).toEqual([]);
    expect(load("office-compliant.json").issues).toEqual([]);
  });

  it("flags the distribution center's known problems", () => {
    const r = evaluate(load("distribution-center.json").model);
    expect(r.verdict).toBe("non-compliant");
    expect(statusOf(r, "sprinklers-throughout", "Forklift battery charging")).toEqual(["fail"]);
    expect(statusOf(r, "esfr-wet-only")).toEqual(["fail"]);
    expect(statusOf(r, "esfr-limits")).toEqual(["fail"]);
    expect(statusOf(r, "nonstorage-design-density", "Maintenance shop")).toEqual(["fail"]);
    expect(statusOf(r, "fire-wall-openings").sort()).toEqual(["fail", "pass", "unknown"]);
    expect(statusOf(r, "roof-wind-rating")).toEqual(["fail"]);
    expect(statusOf(r, "roof-hail")).toEqual(["fail"]);
    expect(statusOf(r, "flood-critical-equipment")).toEqual(["fail"]);
    expect(statusOf(r, "seismic-sprinkler-bracing")).toEqual(["fail"]);
    expect(statusOf(r, "valve-supervision")).toEqual(["fail"]);
    expect(statusOf(r, "waterflow-alarm")).toEqual(["fail"]);
    expect(statusOf(r, "smoke-vents")).toEqual(["fail"]);
    expect(statusOf(r, "ignitable-liquids")).toEqual(["fail"]);
    expect(statusOf(r, "transformer-separation")).toEqual(["fail"]);
    expect(statusOf(r, "exterior-wall-combustible-insulation")).toEqual(["fail"]);
    expect(statusOf(r, "water-supply-pressure")).toEqual(["pass"]); // residual + pump; the shortfall shows in hydraulic-demand
    expect(statusOf(r, "water-supply-flow")).toEqual(["pass"]);
    expect(r.findings.find((f) => f.ruleId === "hydraulic-demand" && f.location === "Warehouse (racks)")?.status).toBe("fail");
  });

  it("passes the compliant office", () => {
    const r = evaluate(load("office-compliant.json").model);
    const bad = r.findings.filter((f) => f.status === "fail" || f.status === "unknown");
    expect(bad).toEqual([]);
    expect(r.verdict).toBe("compliant");
    expect(r.score).toBe(100);
  });
});

describe("criteria", () => {
  it("uses DS 3-26 Table 2 design areas for dry systems", () => {
    const m = load("office-compliant.json").model;
    const a = m.areas[0];
    a.sprinkler!.systemType = "dry";
    a.ceilingHeight_ft = 40; // HC-1, 30–45 ft: wet 0.2/2500, dry 0.2/3500
    a.sprinkler!.designDensity_gpm_ft2 = 0.2;
    a.sprinkler!.designArea_ft2 = 2500;
    expect(nonstorageDesign("HC-1", 40, "dry")).toEqual({ density_gpm_ft2: 0.2, area_ft2: 3500 });
    expect(nonstorageDesign("HC-3", 80, "dry")).toBeNull();
    expect(storageHoseDuration(12)).toEqual({ hose_gpm: 250, duration_min: 60 });
    expect(storageHoseDuration(15)).toEqual({ hose_gpm: 500, duration_min: 90 });
    expect(storageHoseDuration(10, true)).toEqual({ hose_gpm: 500, duration_min: 120 });
    expect(statusOf(evaluate(m), "nonstorage-design-density", "Offices, floors 1–3")).toEqual(["fail"]);
    a.sprinkler!.designArea_ft2 = 3500;
    expect(statusOf(evaluate(m), "nonstorage-design-density", "Offices, floors 1–3")).toEqual(["pass"]);
  });

  it("computes a wind rating class in 15-step increments with the safety factor", () => {
    const { ratingClass, uplift_psf } = requiredWindClass(130, 42, "C");
    expect(uplift_psf).toBeGreaterThan(40);
    expect(ratingClass % 15).toBe(0);
    expect(ratingClass).toBeGreaterThanOrEqual(90);
    expect(requiredWindClass(90, 20, "B").ratingClass).toBe(60);
  });

  it("scales transformer separation with volume and wall construction", () => {
    expect(transformerSeparation("mineral-oil", 400, "2-hr-fire-rated")).toBe(5);
    expect(transformerSeparation("mineral-oil", 650, "noncombustible")).toBe(25);
    expect(transformerSeparation("mineral-oil", 6000, "combustible")).toBe(100);
  });

  it("reports unknowns instead of guessing", () => {
    const r = evaluate(emptyModel());
    expect(r.counts.fail).toBe(0);
    expect(r.verdict).toBe("incomplete");
    expect(r.findings.every((f) => f.status === "unknown" || f.status === "pass")).toBe(true);
  });
});

describe("IFC import", () => {
  const text = readFileSync(new URL("../samples/small-plant.ifc", import.meta.url), "utf8");

  it("reads spaces, units, psets, fire walls and doors", () => {
    const { model, stats } = parseIfc(text);
    expect(model.name).toBe("Lakeside Components Plant");
    expect(stats.spaces).toBe(3);
    const hall = model.areas.find((a) => a.name.includes("Production Hall"))!;
    expect(hall.floorArea_ft2).toBeCloseTo(2400 * 10.7639, -1);
    expect(hall.ceilingHeight_ft).toBeCloseTo(27.9, 1);
    expect(hall.hazardCategory).toBe("HC-2");
    expect(hall.occupancy).toBe("manufacturing");
    expect(hall.sprinklered).toBe(true);
    const paint = model.areas.find((a) => a.name.includes("Paint"))!;
    expect(paint.sprinklered).toBe(false);
    expect(paint.occupancy).toBe("ignitable-liquid-storage");
    expect(model.fireWalls).toHaveLength(1);
    expect(model.fireWalls[0].rating_hr).toBe(2);
    expect(model.fireWalls[0].openings).toEqual([{ id: "D-12", type: "door", rating_hr: 1 }]);
    expect(model.construction.roof.windRatingClass).toBe(75);
    expect(model.construction.roof.hailRating).toBe("MH");
    expect(model.construction.roofHeight_ft).toBeCloseTo(29.5, 1);
    expect(model.transformers).toHaveLength(1);
  });

  it("feeds the engine", () => {
    const r = evaluate(parseIfc(text).model);
    expect(statusOf(r, "sprinklers-throughout", "103 — Paint Store")).toEqual(["fail"]);
    expect(statusOf(r, "fire-wall-openings")).toEqual(["fail"]);
  });

  it("parses fire rating strings", () => {
    expect(parseRating("2 HR")).toBe(2);
    expect(parseRating("REI 120")).toBe(2);
    expect(parseRating("90 min")).toBe(1.5);
    expect(parseRating(1.5)).toBe(1.5);
  });

  it("rejects non-IFC text", () => {
    expect(() => parseIfc("hello")).toThrow();
  });
});

describe("hazard rules", () => {
  const base = () => load("distribution-center.json").model;
  it("checks in-rack level spacing", () => {
    const m = base();
    const a = m.areas.find((x) => x.storage?.arrangement === "rack")!;
    // DS 8-9 Fig. 15: 15 ft for cartoned unexpanded plastic, 20 ft for Class 1–4.
    a.storage = { ...a.storage!, commodity: "cartoned-unexpanded-plastic", inRackSprinklers: true, inRackVerticalSpacing_ft: 18 };
    expect(statusOf(evaluate(m), "in-rack-vertical-spacing", a.name)[0]).toBe("fail");
    a.storage.inRackVerticalSpacing_ft = 15;
    expect(statusOf(evaluate(m), "in-rack-vertical-spacing", a.name)[0]).toBe("pass");
    a.storage.commodity = "class-4";
    a.storage.inRackVerticalSpacing_ft = 18;
    expect(statusOf(evaluate(m), "in-rack-vertical-spacing", a.name)[0]).toBe("pass");
  });
  it("requires approved roof-mounted solar", () => {
    const m = base();
    m.construction.roof.solarPanels = true;
    m.construction.roof.solarFmApproved = false;
    m.construction.roof.fmApprovedAssembly = true;
    expect(statusOf(evaluate(m), "roof-solar")[0]).toBe("fail");
    m.construction.roof.solarFmApproved = true;
    expect(statusOf(evaluate(m), "roof-solar")[0]).toBe("pass");
  });
  it("needs a cut-off, sprinklered room for a battery ESS", () => {
    const m = base();
    const a = m.areas[0];
    a.lithiumIon = "energy-storage-system";
    a.lithiumIonCutoffRating_hr = 1;
    expect(statusOf(evaluate(m), "lithium-ion", a.name)[0]).toBe("fail");
    a.lithiumIonCutoffRating_hr = 2;
    a.sprinklered = true;
    expect(statusOf(evaluate(m), "lithium-ion", a.name)[0]).toBe("pass");
  });
  it("flags steep ceilings over ESFR", () => {
    const m = base();
    const a = m.areas.find((x) => x.sprinkler?.sprinklerType === "esfr")!;
    const before = statusOf(evaluate(m), "esfr-limits", a.name)[0];
    a.ceilingSlope_deg = 15;
    expect(statusOf(evaluate(m), "esfr-limits", a.name)[0]).toBe("fail");
    a.ceilingSlope_deg = 5;
    expect(statusOf(evaluate(m), "esfr-limits", a.name)[0]).toBe(before);
  });
  it("wants draft curtains where ESFR meets other sprinklers", () => {
    const m = base();
    const types = new Set(m.areas.filter((a) => a.sprinklered).map((a) => a.sprinkler?.sprinklerType));
    m.systems.draftCurtains = false;
    const s = statusOf(evaluate(m), "draft-curtains")[0];
    if (types.has("esfr") && types.size > 1) expect(s).toBe("fail");
    m.systems.draftCurtains = true;
    if (types.has("esfr") && types.size > 1) expect(statusOf(evaluate(m), "draft-curtains")[0]).toBe("pass");
  });
});

describe("DS 8-9 storage tables", () => {
  const dc = () => load("distribution-center.json").model;
  it("reads Table 8 (Class 4 / cartoned unexpanded plastic, open-frame racks)", () => {
    const o = storageOptions("class-4", "rack", 40, { systemType: "wet", kFactor: 25.2, orientation: "pendent", response: "quick" });
    expect(o[0]).toMatchObject({ table: "8", rowCeiling_ft: 40, sprinklers: 9, psi: 40, hose_gpm: 250, duration_min: 60 });
    // 25 ft row, K11.2 pendent QR: 15 @ 65 psi, not green → Table 14 (13–19 sprinklers: 500 gpm, 90 min).
    const k11 = storageOptions("class-4", "rack", 25, { systemType: "wet", kFactor: 11.2, orientation: "pendent", response: "quick" });
    expect(k11.find((x) => x.rowCeiling_ft === 25)).toMatchObject({ sprinklers: 15, psi: 65, hose_gpm: 500, duration_min: 90 });
  });
  it("lets a higher-ceiling row be used and keeps footnotes", () => {
    const o = storageOptions("class-3", "solid-pile", 33, { systemType: "wet", kFactor: 25.2, orientation: "pendent" });
    expect(o.some((x) => x.rowCeiling_ft === 35 && x.note?.includes("8 @ 40"))).toBe(true);
  });
  it("uses Tables 14a/14b for dry systems over 30 ft", () => {
    const a = storageOptions("class-1-2", "rack", 45, { systemType: "dry" });
    expect(a.every((x) => x.table === "14a")).toBe(true);
    expect(a[0]).toMatchObject({ k: 25.2, sprinklers: 12, psi: 50, maxWaterDelivery_s: 20, hose_gpm: 500, duration_min: 90 });
    expect(storageOptions("class-4", "rack", 35, { systemType: "dry" })).toEqual([]);
  });
  it("checks the design against the table", () => {
    const m = dc();
    const a = m.areas.find((x) => x.storage?.arrangement === "rack")!;
    expect(statusOf(evaluate(m), "storage-design-basis", a.name)).toEqual(["fail"]); // dry at 40 ft: no ceiling-only design
    a.sprinkler = { ...a.sprinkler!, systemType: "wet", orientation: "pendent", response: "quick", designSprinklerCount: 9, designPressure_psi: 40 };
    expect(statusOf(evaluate(m), "storage-design-basis", a.name)).toEqual(["pass"]);
    a.sprinkler.designPressure_psi = 35;
    expect(statusOf(evaluate(m), "storage-design-basis", a.name)).toEqual(["fail"]);
  });
  it("uses the commodity's Fig. 15 in-rack increment, 25 ft for Class 1–2", () => {
    expect(inRackMaxIncrement("class-1-2")).toBe(25);
    expect(inRackMaxIncrement("class-1-3")).toBe(20);
  });
});
