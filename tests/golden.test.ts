/**
 * Golden values read directly off the FM data sheet pages (not from the
 * extraction pipeline). Each case cites the clause, table and page it comes
 * from, so a change to the encoded criteria that drifts from the data sheet
 * fails here.
 *
 * Editions: DS 2-0 October 2021 (interim revision April 2025), DS 3-26 April 2019
 * (interim revision April 2025), DS 8-9 (interim revision July 2025). The 2025
 * revisions left the DS 2-0 and DS 8-9 values here unchanged; DS 3-26 renumbered
 * Tables 2 and 3 as 2.3.1.10 and 2.3.3.1 and changed some low-piled cells.
 */
import { describe, expect, it } from "vitest";
import {
  DRY_DELIVERY_S,
  incidentalMaxArea,
  inRackMaxIncrement,
  lowPiledMaxHeight,
  NONSTORAGE_DEMAND,
  nonstorageDesign,
  obstructionRule,
  sprinklerSpacing,
  STORAGE,
  storageHoseDuration,
  WALL_DISTANCE,
  HAIL_RATINGS,
  ignitableCutoffRating,
  transformerSeparation,
  VENTS,
} from "../src/shared/criteria";
import { requiredRoofSnow, requiredWindClass } from "../src/shared/rules/building";
import { allStorageOptions, lowPiledOptions, optionFlow, storageOptions, type Commodity } from "../src/shared/storage-tables";

/** One DS 8-9 table cell: table, ceiling row, system, orientation, response, K, n @ psi, green. */
function cell(c: Commodity, arr: "rack" | "solid-pile", ceiling: number, system: "wet" | "dry", orientation: "pendent" | "upright", response: "quick" | "standard", k: string) {
  const ec = k.endsWith("EC");
  return allStorageOptions(c, arr).find(
    (o) => !o.table.startsWith("14") && o.rowCeiling_ft === ceiling && o.system === system && o.orientation === orientation && o.response === response && o.k === parseFloat(k) && o.extendedCoverage === ec,
  );
}

describe("DS 3-26 (April 2019, interim revision April 2025)", () => {
  // Table 2.3.1.10, page 6: [hazard, ceiling, wet, dry]
  const table2: [("HC-1" | "HC-2" | "HC-3"), number, [number, number], [number, number] | null][] = [
    ["HC-1", 30, [0.1, 1500], [0.1, 1500]],
    ["HC-1", 45, [0.2, 2500], [0.2, 3500]],
    ["HC-1", 60, [0.2, 2500], [0.2, 3500]],
    ["HC-1", 100, [0.6, 1200], null],
    ["HC-2", 30, [0.2, 2500], [0.2, 3500]],
    ["HC-2", 45, [0.2, 2500], [0.2, 3500]],
    ["HC-2", 60, [0.2, 2500], [0.2, 3500]],
    ["HC-2", 100, [0.6, 1200], null],
    ["HC-3", 30, [0.3, 2500], [0.3, 3500]],
    ["HC-3", 45, [0.3, 3600], [0.3, 4600]],
    ["HC-3", 60, [0.5, 3000], [0.5, 4000]],
    ["HC-3", 100, [0.6, 1200], null],
  ];
  it.each(table2)("Table 2: %s up to %s ft", (hc, h, wet, dry) => {
    expect(nonstorageDesign(hc, h, "wet")).toEqual({ density_gpm_ft2: wet[0], area_ft2: wet[1] });
    expect(nonstorageDesign(hc, h, "dry")).toEqual(dry && { density_gpm_ft2: dry[0], area_ft2: dry[1] });
  });
  it("Table 2 note 2: K11.2EC 0.30/1500 (6 sprinklers), K14.0EC 0.30/1000 (4)", () => {
    const up = { coverage: "extended", orientation: "upright" };
    expect(nonstorageDesign("HC-3", 30, "wet", { ...up, kFactor: 11.2 })).toMatchObject({ density_gpm_ft2: 0.3, area_ft2: 1500, minSprinklers: 6 });
    expect(nonstorageDesign("HC-2", 30, "wet", { ...up, kFactor: 14 })).toMatchObject({ density_gpm_ft2: 0.3, area_ft2: 1000, minSprinklers: 4 });
  });
  it("2.3.1.12–2.3.1.13: hose 250/250/500 gpm, 60 min", () => {
    expect(NONSTORAGE_DEMAND).toEqual({ "HC-1": { hose_gpm: 250, duration_min: 60 }, "HC-2": { hose_gpm: 250, duration_min: 60 }, "HC-3": { hose_gpm: 500, duration_min: 60 } });
  });
  it("2.3.1.6.2: dry delivery 60 s (1 sprinkler) / 40 s (4 sprinklers)", () => {
    expect(DRY_DELIVERY_S.nonstorage["1-sprinkler"]).toBe(60);
    expect(DRY_DELIVERY_S.nonstorage["4-sprinklers"]).toBe(40);
  });
  it("2.3.2.1–2.3.2.2: incidental storage limits", () => {
    expect(lowPiledMaxHeight("class-3")).toBe(10);
    expect(incidentalMaxArea("class-1-2", "HC-1")).toBe(200);
    expect(lowPiledMaxHeight("cartoned-expanded-plastic")).toBe(6);
    expect(incidentalMaxArea("cartoned-expanded-plastic", "HC-2")).toBe(64);
    expect(incidentalMaxArea("cartoned-expanded-plastic", "HC-1")).toBeNull(); // plastics: HC-2 and HC-3 only
  });
  // Table 2.3.3.1, page 9: [commodity, ceiling, orientation, response, K, n, psi]
  const table3: [Commodity, number, "pendent" | "upright", "quick" | "standard", number, boolean, number, number][] = [
    ["cartoned-expanded-plastic", 30, "pendent", "quick", 25.2, true, 6, 52],
    ["cartoned-expanded-plastic", 45, "pendent", "quick", 11.2, false, 25, 16],
    ["cartoned-expanded-plastic", 30, "pendent", "standard", 19.6, false, 25, 16],
    ["cartoned-expanded-plastic", 30, "upright", "quick", 14, true, 6, 73],
    ["uncartoned-unexpanded-plastic", 60, "pendent", "quick", 25.2, false, 10, 40],
    ["uncartoned-unexpanded-plastic", 30, "upright", "standard", 16.8, false, 25, 22],
    // Cells changed or added in the October 2024 interim revision.
    ["cartoned-expanded-plastic", 30, "pendent", "standard", 25.2, false, 25, 7],
    ["uncartoned-unexpanded-plastic", 30, "pendent", "standard", 25.2, false, 25, 10],
    ["uncartoned-unexpanded-plastic", 30, "upright", "standard", 25.2, false, 25, 10],
    ["uncartoned-unexpanded-plastic", 30, "pendent", "quick", 25.2, true, 12, 38],
    ["uncartoned-unexpanded-plastic", 30, "pendent", "standard", 14, false, 25, 32],
    ["uncartoned-unexpanded-plastic", 30, "pendent", "standard", 19.6, false, 25, 16],
    ["uncartoned-unexpanded-plastic", 30, "pendent", "standard", 25.2, true, 25, 50],
    ["uncartoned-unexpanded-plastic", 30, "upright", "quick", 25.2, true, 12, 38],
  ];
  it.each(table3)("Table 2.3.3.1: %s, %s ft, %s %s K%s (EC %s) = %s @ %s", (c, h, orientation, response, k, ec, n, psi) => {
    const o = lowPiledOptions(c, h, { kFactor: k, orientation, response, coverage: ec ? "extended" : "standard" }).find((x) => x.rowCeiling_ft === h);
    expect(o).toMatchObject({ sprinklers: n, psi });
  });
  it("Table 2.3.3.1: no SR design above 30 ft; UUP upright has no 60 ft row", () => {
    expect(lowPiledOptions("cartoned-expanded-plastic", 45, { response: "standard" })).toEqual([]);
    expect(lowPiledOptions("uncartoned-unexpanded-plastic", 60, { orientation: "upright" })).toEqual([]);
  });
  it("2.3.3.1.1: under a 30 ft ceiling the DS 8-9 solid-pile tables also apply", () => {
    // DS 8-9 Table 3, 15 ft row, dry upright SR K11.2: 16 @ 20 psi.
    expect(lowPiledOptions("class-4", 15, { systemType: "dry", kFactor: 11.2 })[0]).toMatchObject({ table: "3", sprinklers: 16, psi: 20 });
    expect(lowPiledOptions("class-4", 30, { systemType: "dry" })).toEqual([]);
  });
});

describe("DS 2-0 (October 2021, interim revision April 2025)", () => {
  it("Figs. 2.5.2.3.2 / 2.5.4.3.2: 4 in < DW < 50% Smax; DC < 75% (71% over 90°)", () => {
    expect(WALL_DISTANCE).toEqual({ min_ft: 4 / 12, maxFraction: 0.5, cornerFraction: 0.75, obtuseCornerFraction: 0.71 });
  });
  it("Table 2.5.4.5.4.1: storage sprinklers clear objects ≤ 6 in by 6 in, ≤ 24 in by 12 in, wider → below", () => {
    expect(obstructionRule("duct", 0.5, true)).toEqual({ clearance_ft: 0.5, under: false });
    expect(obstructionRule("duct", 2, true)).toEqual({ clearance_ft: 1, under: false });
    expect(obstructionRule("duct", 2.5, true)).toEqual({ clearance_ft: 0, under: true });
  });
  it("2.5.2.5: nonstorage objects up to 4 ft wide are not obstructions; beams > 12 in from the centreline", () => {
    expect(obstructionRule("duct", 4, false)).toEqual({ clearance_ft: 0, under: false });
    expect(obstructionRule("duct", 4.5, false).under).toBe(true);
    expect(obstructionRule("beam", 1, false).clearance_ft).toBe(0.5);
  });
  it("Nonstorage spacing (standard coverage): HC-3 ≤ 30 ft 7–12 ft, 100 ft²", () => {
    expect(sprinklerSpacing("standard-spray", "HC-3", 30)).toEqual({ minSpacing_ft: 7, maxSpacing_ft: 12, maxCoverage_ft2: 100 });
  });
});

describe("DS 8-9 (March 2010, interim revision July 2025)", () => {
  it("Table 1: storage sprinkler spacing 8–12 ft up to 30 ft, 8–10 ft over, 100 ft²", () => {
    expect(sprinklerSpacing("esfr", "HC-3", 30)).toEqual({ minSpacing_ft: 8, maxSpacing_ft: 12, maxCoverage_ft2: 100 });
    expect(sprinklerSpacing("esfr", "HC-3", 40)).toEqual({ minSpacing_ft: 8, maxSpacing_ft: 10, maxCoverage_ft2: 100 });
  });
  it("2.2.6: 3 ft between top of storage and ceiling deflectors", () => expect(STORAGE.minDeflectorClearance_ft).toBe(3));
  it("2.3.2.5: dry delivery 40 s", () => expect(DRY_DELIVERY_S.storage["4-sprinklers"]).toBe(40));
  it("Table 14: hose and duration by number of sprinklers", () => {
    expect(storageHoseDuration(12)).toEqual({ hose_gpm: 250, duration_min: 60 });
    expect(storageHoseDuration(13)).toEqual({ hose_gpm: 500, duration_min: 90 });
    expect(storageHoseDuration(20)).toEqual({ hose_gpm: 500, duration_min: 120 });
    expect(storageHoseDuration(6, true)).toEqual({ hose_gpm: 250, duration_min: 60 });
    expect(storageHoseDuration(7, true)).toEqual({ hose_gpm: 500, duration_min: 90 });
  });
  it("Fig. 15: in-rack vertical increments", () => {
    expect([inRackMaxIncrement("class-1-2"), inRackMaxIncrement("class-3"), inRackMaxIncrement("class-4"), inRackMaxIncrement("cartoned-unexpanded-plastic"), inRackMaxIncrement("cartoned-expanded-plastic")]).toEqual([25, 20, 20, 15, 10]);
  });

  // Cells read from the page images: [commodity, arrangement, ceiling, system, orientation, response, K, n, psi, green]
  const cells: [Commodity, "rack" | "solid-pile", number, "wet" | "dry", "pendent" | "upright", "quick" | "standard", string, number, number, boolean, string][] = [
    ["class-3", "solid-pile", 35, "wet", "pendent", "quick", "25.2EC", 6, 60, true, "Table 2 p33"],
    ["class-3", "solid-pile", 30, "dry", "upright", "standard", "25.2", 25, 10, false, "Table 2 p33"],
    ["class-4", "solid-pile", 15, "dry", "upright", "standard", "11.2", 16, 20, false, "Table 3 p34"],
    ["cartoned-unexpanded-plastic", "solid-pile", 35, "wet", "upright", "quick", "25.2EC", 8, 40, false, "Table 3 p34"],
    ["cartoned-expanded-plastic", "solid-pile", 30, "wet", "pendent", "quick", "22.4", 12, 25, true, "Table 4 p35"],
    ["uncartoned-unexpanded-plastic", "solid-pile", 30, "wet", "pendent", "quick", "14.0", 9, 100, true, "Table 5 p36"],
    ["uncartoned-expanded-plastic", "solid-pile", 40, "wet", "pendent", "quick", "25.2", 20, 75, false, "Table 6 p36"],
    ["class-1-2", "rack", 25, "wet", "upright", "standard", "25.2", 10, 20, true, "Table 7 p37"],
    ["class-4", "rack", 30, "dry", "upright", "standard", "25.2", 30, 20, false, "Table 8 p38"],
    ["cartoned-expanded-plastic", "rack", 20, "wet", "upright", "quick", "25.2EC", 8, 35, false, "Table 9 p39"],
    ["uncartoned-unexpanded-plastic", "rack", 30, "wet", "pendent", "quick", "22.4", 10, 50, true, "Table 10 p39"],
    ["uncartoned-expanded-plastic", "rack", 30, "wet", "pendent", "quick", "14.0", 12, 100, true, "Table 11 p40"],
  ];
  it.each(cells)("%s %s, %s ft, %s %s %s K%s = %s @ %s (green %s) — %s", (c, arr, h, sys, ori, resp, k, n, psi, green) => {
    expect(cell(c, arr, h, sys, ori, resp, k)).toMatchObject({ sprinklers: n, psi, hose250: green });
  });
  it("Tables 2–11: empty cells have no design", () => {
    expect(cell("uncartoned-expanded-plastic", "rack", 30, "wet", "pendent", "quick", "11.2")).toBeUndefined();
    expect(cell("class-3", "solid-pile", 40, "wet", "pendent", "quick", "11.2")).toBeUndefined();
  });
  it("Table 14a: Class 1–2 dry, 55 ft: 16 × K33.6 @ 50 psi, 20 s, 500 gpm, 120 min", () => {
    expect(storageOptions("class-1-2", "rack", 55, { systemType: "dry" })).toEqual([
      expect.objectContaining({ table: "14a", k: 33.6, sprinklers: 16, psi: 50, maxWaterDelivery_s: 20, minAisle_ft: 8, hose_gpm: 500, duration_min: 120 }),
    ]);
  });
  it("Appendix A, Scheme 8-9A example: at 40 ft, cartoned unexpanded plastic needs far less water than uncartoned expanded", () => {
    const least = (c: Commodity) => Math.min(...storageOptions(c, "rack", 40, { systemType: "wet" }).map((o) => optionFlow(o) + o.hose_gpm));
    expect(least("cartoned-unexpanded-plastic")).toBeLessThan(least("uncartoned-expanded-plastic") * 0.6);
  });
});

describe("DS 1-28 (October 2015, interim revision October 2025)", () => {
  it("Example 3.2.2: 110 mph, Exposure C, 30 ft roof needs zone 1/2/3 ratings of 120/150/210 and 75 for zone 1'", () => {
    const { zones } = requiredWindClass(110, 30, "C");
    expect(zones).toMatchObject({ "1'": 75, "1": 120, "2": 150, "3": 210 });
  });
});

describe("DS 1-54 (April 2021, interim revision October 2024)", () => {
  it("2.2: flat-roof snow 0.7·Ce·Ct·Is·pg with Ct 1.1, not below the 20 psf minimum", () => {
    expect(requiredRoofSnow(10)).toBe(10);
    expect(requiredRoofSnow(20)).toBe(20);
    expect(requiredRoofSnow(50)).toBeCloseTo(38.5, 5);
  });
});

describe("DS 1-34 (March 2018, interim revision October 2025)", () => {
  it("roof cover ratings by hail zone", () => {
    expect(HAIL_RATINGS["very-severe"]).toEqual(["VSH"]);
    expect(HAIL_RATINGS.severe).toEqual(["VSH", "SH"]);
    expect(HAIL_RATINGS.moderate).toEqual(["VSH", "SH", "MH"]);
  });
});

describe("DS 2-0 Fig. 2.5.2.1.3.2", () => {
  it("automatic roof vents need a 360°F (180°C) thermal element", () => expect(VENTS.minThermalElement_F).toBe(360));
});

describe("DS 5-4 (July 2019, interim revision October 2025)", () => {
  it("Table 2.3.1.1.1-1: mineral oil by volume and wall construction", () => {
    expect(transformerSeparation("mineral-oil", 400, "2-hr-fire-rated")).toBe(5);
    expect(transformerSeparation("mineral-oil", 400, "combustible")).toBe(25);
    expect(transformerSeparation("mineral-oil", 5000, "noncombustible")).toBe(25);
    expect(transformerSeparation("mineral-oil", 6000, "combustible")).toBe(100);
  });
  it("Table 2.3.1.1.1-1: less-flammable fluid and FM Approved transformers", () => {
    expect(transformerSeparation("less-flammable", 10000, "combustible")).toBe(25);
    expect(transformerSeparation("less-flammable", 10001, "noncombustible")).toBe(15);
    expect(transformerSeparation("fm-approved-transformer", 20000, "combustible")).toBe(3);
  });
});

describe("DS 7-29 (October 2020, interim revision April 2025)", () => {
  it("Table 2.2.1.1.B: cutoff rating by container, size, flash point and miscibility", () => {
    expect(ignitableCutoffRating("metal", 6.5, false, false)?.hours).toBe(0);
    expect(ignitableCutoffRating("metal", 55, false, false)?.hours).toBe(1);
    expect(ignitableCutoffRating("fm-approved-composite-ibc", 275, false, false)?.hours).toBe(0);
    expect(ignitableCutoffRating("plastic-glass", 55, false, true)?.hours).toBe(1);
    expect(ignitableCutoffRating("plastic-glass", 100, false, true)?.hours).toBe(2);
    expect(ignitableCutoffRating("plastic-glass", 5, true, false)?.hours).toBe(0);
    expect(ignitableCutoffRating("plastic-glass", 1, false, false)?.hours).toBe(2);
  });
});
