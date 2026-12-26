import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fluesAdequate, inRackCeilingBasis, inRackDemand, rackTypeFromDepth } from "../src/shared/criteria";
import { evaluate } from "../src/shared/engine";
import { calculateArea, inRackFlow } from "../src/shared/hydraulics";
import { normalizeModel } from "../src/shared/model";
import { applyChanges, planFixes } from "../src/shared/remediation";
import { tableOptions } from "../src/shared/storage-tables";

const load = () => normalizeModel(JSON.parse(readFileSync(new URL("../samples/distribution-center.json", import.meta.url), "utf8"))).model;
const statusOf = (m: ReturnType<typeof load>, id: string, loc: string) => evaluate(m).findings.filter((f) => f.ruleId === id && f.location === loc);

describe("DS 8-9 Table 12 (in-rack design)", () => {
  it("Class 1–3: 6 sprinklers on one level, 10 (5 on 2 levels) on more, 22 gpm", () => {
    expect(inRackDemand("class-3", 1)).toMatchObject({ sprinklers: 6, flow_gpm: 22, minPressure_psi: 7 });
    expect(inRackDemand("class-1-2", 3)).toMatchObject({ sprinklers: 10, perLevel: 5, flow_gpm: 22 });
  });
  it("Class 4 and plastics: 8 on one level, 14 (7 on 2 levels) on more, 30 gpm", () => {
    expect(inRackDemand("class-4", 1)).toMatchObject({ sprinklers: 8, flow_gpm: 30 });
    expect(inRackDemand("uncartoned-expanded-plastic", 2)).toMatchObject({ sprinklers: 14, perLevel: 7, flow_gpm: 30 });
  });
});

describe("DS 8-9 Table 13 (ceiling design with in-rack sprinklers)", () => {
  it("reads the rows as printed on page 57", () => {
    expect(inRackCeilingBasis("class-3", "EO", 5, 5)).toEqual({ table: "7", ceiling_ft: 10 });
    expect(inRackCeilingBasis("class-3", "EO", 5, 12)).toEqual({ table: "7", ceiling_ft: 20 });
    expect(inRackCeilingBasis("class-3", "E", 5, 8)).toEqual({ table: "7", ceiling_ft: 10 });
    expect(inRackCeilingBasis("class-4", "EO", 10, 12)).toEqual({ table: "8", ceiling_ft: 15 });
    expect(inRackCeilingBasis("cartoned-expanded-plastic", "EO", 10, 18)).toEqual({ table: "8", ceiling_ft: 20 });
    expect(inRackCeilingBasis("cartoned-unexpanded-plastic", "E", 10, 18)).toEqual({ table: "8", ceiling_ft: 15 });
    expect(inRackCeilingBasis("uncartoned-unexpanded-plastic", "EO", 10, 4)).toEqual({ table: "8", ceiling_ft: 15 });
    expect(inRackCeilingBasis("uncartoned-expanded-plastic", "EO", 10, 12)).toEqual({ table: "10", ceiling_ft: 15 });
    expect(inRackCeilingBasis("uncartoned-expanded-plastic", "E", 10, 10)).toEqual({ table: "8", ceiling_ft: 20 });
    expect(inRackCeilingBasis("uncartoned-expanded-plastic", "E", 10, 20)).toEqual({ table: "10", ceiling_ft: 20 });
  });
  it("does not apply above 10 ft of storage over the top level or 20 ft of clearance", () => {
    expect(inRackCeilingBasis("class-3", "EO", 12, 5)).toBeNull();
    expect(inRackCeilingBasis("class-3", "EO", 5, 25)).toBeNull();
  });
  it("looks up a single rack table", () => {
    const o = tableOptions("8", 15, { systemType: "wet" });
    expect(o.length).toBeGreaterThan(0);
    expect(o.every((x) => x.table === "8" && x.rowCeiling_ft >= 15)).toBe(true);
  });
});

describe("DS 8-9 2.2.3.2 (flue spaces)", () => {
  it("classifies racks by depth", () => {
    expect([6, 12, 13].map(rackTypeFromDepth)).toEqual(["single-row", "double-row", "multiple-row"]);
  });
  it("accepts the listed flue arrangements and rejects the rest", () => {
    const f = (t: number, s: number, l: number | null, aligned = true, depth: number | null = null) => ({ transverse_in: t, spacing_ft: s, longitudinal_in: l, aligned, depth_ft: depth });
    expect(fluesAdequate("single-row", f(3, 4.5, null))).toMatch(/A/);
    expect(fluesAdequate("single-row", f(6, 9, null))).toMatch(/B/);
    expect(fluesAdequate("single-row", f(3, 9, null))).toBeNull();
    expect(fluesAdequate("single-row", f(6, 4.5, null, false))).toMatch(/C/);
    expect(fluesAdequate("double-row", f(6, 5, 2))).toMatch(/C/);
    expect(fluesAdequate("double-row", f(3, 4.5, 2))).toBeNull();
    expect(fluesAdequate("multiple-row", f(6, 5, 6))).toMatch(/A/);
    expect(fluesAdequate("multiple-row", f(6, 5, 0, true, 18))).toMatch(/B/);
    expect(fluesAdequate("multiple-row", f(6, 5, 0, true, 24))).toBeNull();
  });
});

describe("in-rack rules", () => {
  function rack() {
    const m = load();
    const a = m.areas.find((x) => x.storage?.arrangement === "rack")!;
    a.ceilingHeight_ft = 40;
    a.storage = {
      ...a.storage!,
      commodity: "class-4",
      height_ft: 35,
      rackType: "double-row",
      shelving: "none",
      transverseFlue_in: 6,
      transverseFlueSpacing_ft: 5,
      longitudinalFlue_in: 6,
      fluesAligned: true,
      inRackSprinklers: true,
      inRackLevels: 2,
      inRackVerticalSpacing_ft: 15,
      inRackArrangement: "EO",
      storageAboveTopInRack_ft: 5,
      inRackDesignSprinklers: 14,
      inRackFlowPerSprinkler_gpm: 30,
      inRackPressure_psi: 14.1,
      inRackKFactor: 8,
    };
    a.sprinkler = { ...a.sprinkler!, sprinklerType: "control-mode-storage", systemType: "wet", kFactor: 16.8, orientation: "pendent", response: "quick", coverage: "standard" };
    return { m, a };
  }
  it("checks the in-rack design against Table 12", () => {
    const { m, a } = rack();
    expect(statusOf(m, "in-rack-design", a.name)[0].status).toBe("pass");
    a.storage!.inRackDesignSprinklers = 8;
    expect(statusOf(m, "in-rack-design", a.name)[0].status).toBe("fail");
    a.storage!.inRackDesignSprinklers = 14;
    a.storage!.inRackKFactor = 5.6;
    a.storage!.inRackPressure_psi = null;
    expect(statusOf(m, "in-rack-design", a.name)[0].status).toBe("pass"); // exactly 30 gpm: K8.0 not required
    a.storage!.inRackFlowPerSprinkler_gpm = 32;
    expect(statusOf(m, "in-rack-design", a.name)[0].message).toMatch(/K8\.0/);
  });
  it("designs the ceiling sprinklers from Table 13 when in-rack sprinklers are present", () => {
    const { m, a } = rack();
    const o = tableOptions("8", 10, a.sprinkler!)[0];
    a.sprinkler!.designSprinklerCount = o.sprinklers;
    a.sprinkler!.designPressure_psi = o.psi;
    const r = statusOf(m, "storage-design-basis", a.name)[0];
    expect(r.status).toBe("pass");
    expect(r.message).toMatch(/Table 13 → Table 8 at 10 ft/);
    a.storage!.storageAboveTopInRack_ft = 12;
    expect(statusOf(m, "storage-design-basis", a.name)[0].status).toBe("fail");
  });
  it("flags racks whose flues are too narrow", () => {
    const { m, a } = rack();
    expect(statusOf(m, "rack-flue-spaces", a.name)[0].status).toBe("pass");
    a.storage!.transverseFlue_in = 2;
    expect(statusOf(m, "rack-flue-spaces", a.name)[0].status).toBe("fail");
  });
  it("adds the in-rack flow to the demand", () => {
    const { a } = rack();
    a.sprinkler!.designSprinklerCount = 12;
    a.sprinkler!.designPressure_psi = 20;
    expect(inRackFlow(a)).toBe(420);
    const r = calculateArea(a)!;
    expect(r.inRackFlow_gpm).toBe(420);
    a.storage!.inRackSprinklers = false;
    expect(calculateArea(a)!.sprinklerFlow_gpm).toBeCloseTo(r.sprinklerFlow_gpm - 420, 0);
  });
  it("proposes a full in-rack design when no ceiling-only design exists", () => {
    const { m, a } = rack();
    a.ceilingHeight_ft = 50;
    a.storage = { ...a.storage!, commodity: "uncartoned-expanded-plastic", height_ft: 45, inRackSprinklers: false, inRackLevels: null, inRackVerticalSpacing_ft: null, storageAboveTopInRack_ft: null, inRackDesignSprinklers: null, inRackFlowPerSprinkler_gpm: null, inRackPressure_psi: null, inRackKFactor: null };
    const step = planFixes(m).find((s) => s.ruleId === "storage-design-basis" || s.changes?.some((c) => String(c.path).includes("inRackLevels")));
    expect(step).toBeTruthy();
    const fixed = applyChanges(m, step!.changes);
    const fa = fixed.areas.find((x) => x.name === a.name)!;
    expect(fa.storage!.inRackSprinklers).toBe(true);
    expect(fa.storage!.storageAboveTopInRack_ft).toBeLessThanOrEqual(10);
    expect(fa.storage!.inRackVerticalSpacing_ft).toBeLessThanOrEqual(10);
    expect(statusOf(fixed, "in-rack-design", a.name)[0].status).toBe("pass");
    expect(statusOf(fixed, "in-rack-vertical-spacing", a.name)[0].status).toBe("pass");
    expect(statusOf(fixed, "storage-design-basis", a.name)[0].status).toBe("pass");
  });
});
