import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { evaluate } from "../src/shared/engine";
import { calculateArea, calculateBuilding, frictionPerFt } from "../src/shared/hydraulics";
import { normalizeModel } from "../src/shared/model";

const load = (f: string) => normalizeModel(JSON.parse(readFileSync(new URL(`../samples/${f}`, import.meta.url), "utf8"))).model;

describe("hydraulics", () => {
  it("Hazen-Williams friction matches a hand calculation", () => {
    // p = 4.52 Q^1.85 / (C^1.85 d^4.87): 100 gpm in 2 in sch 40 (d 2.067), C 120 → 0.094 psi/ft;
    // 500 gpm in 4 in (d 4.026) → 0.072 psi/ft (as in published friction-loss tables).
    expect(frictionPerFt(100, 2, 120)).toBeCloseTo(0.094, 3);
    expect(frictionPerFt(500, 4, 120)).toBeCloseTo(0.0718, 3);
  });

  it("walks a branch line node by node", () => {
    // One line of two K5.6 sprinklers at 7 psi, 10 ft apart, 1 in pipe, C 120, fittings ×1.2:
    // q1 = 5.6√7 = 14.82 gpm; p2 = 7 + f(14.82, 1 in)·10·1.2; q2 = 5.6√p2.
    const q1 = 5.6 * Math.sqrt(7);
    const p2 = 7 + frictionPerFt(q1, 1, 120) * 10 * 1.2;
    const q = q1 + 5.6 * Math.sqrt(p2);
    const m = load("office-compliant.json");
    const a = { ...m.areas[0], ceilingHeight_ft: 1 };
    a.sprinkler = { ...a.sprinkler!, kFactor: 5.6, designDensity_gpm_ft2: null, designArea_ft2: null, designSprinklerCount: 2, designPressure_psi: 7, maxSpacing_ft: 10, maxCoveragePerSprinkler_ft2: 100, calcFlow_gpm: null, calcPressure_psi: null };
    const r = calculateArea(a)!;
    expect(r.sprinklersPerLine).toBe(2);
    expect(r.pipes.branch_in).toBe(1);
    expect(r.sprinklerFlow_gpm).toBeCloseTo(q, 0);
  });

  it("brackets the estimate with a sensitivity band", () => {
    for (const r of calculateBuilding(load("distribution-center.json"))) {
      expect(r.band!.low_psi).toBeLessThanOrEqual(r.requiredPressure_psi);
      expect(r.band!.high_psi).toBeGreaterThanOrEqual(r.requiredPressure_psi);
      expect(r.band!.high_psi - r.band!.low_psi).toBeGreaterThan(2);
    }
  });

  it("uses a hydraulic calculation on file instead of the estimate", () => {
    const m = load("distribution-center.json");
    const a = m.areas.find((x) => x.name === "Maintenance shop")!;
    a.sprinkler = { ...a.sprinkler!, calcFlow_gpm: 600, calcPressure_psi: 140 };
    const r = calculateBuilding(m).find((x) => x.areaName === a.name)!;
    expect(r.method).toBe("calc-on-file");
    expect(r.requiredPressure_psi).toBe(140);
    expect(r.band).toBeNull();
    expect(r.estimate!.requiredPressure_psi).toBeLessThan(100);
    const f = evaluate(m).findings.find((x) => x.ruleId === "hydraulic-demand" && x.location === a.name)!;
    expect(f.status).toBe("fail");
    expect(f.message).toContain("differ by more than 25%");
  });

  it("calls results inside the band too close to call", () => {
    const m = load("office-compliant.json");
    const r = calculateBuilding(m)[0];
    // Put the supply's residual so the available pressure lands mid-band.
    const target = (r.band!.low_psi + r.band!.high_psi) / 2;
    const w = m.waterSupply;
    const ratio = Math.pow(r.totalFlow_gpm / w.availableFlow_gpm!, 1.85);
    m.waterSupply = { ...w, firePumpPresent: false, residualPressure_psi: w.staticPressure_psi! - (w.staticPressure_psi! - target) / ratio };
    const f = evaluate(m).findings.find((x) => x.ruleId === "hydraulic-demand" && x.location === r.areaName)!;
    expect(f.status).toBe("warning");
  });
});
