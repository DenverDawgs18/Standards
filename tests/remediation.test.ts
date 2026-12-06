import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { evaluate } from "../src/shared/engine";
import { exportIfc } from "../src/shared/exporters/ifc";
import { parseIfc } from "../src/shared/importers/ifc";
import { layoutSprinklers, spacingLimits } from "../src/shared/layout";
import { emptyArea, normalizeModel, type BuildingModel } from "../src/shared/model";
import { applyChanges, planFixes } from "../src/shared/remediation";

const json = (f: string) => normalizeModel(JSON.parse(readFileSync(`samples/${f}`, "utf8"))).model;
const ifcText = readFileSync("samples/small-plant.ifc", "utf8");

/** Accept every fix one at a time, re-planning after each, as the UI does. */
function acceptAll(model: BuildingModel) {
  let m = model;
  const done = new Set<string>();
  for (let n = 0; n < 100; n++) {
    const s = planFixes(m).find((x) => x.kind === "fix" && !done.has(x.id));
    if (!s) break;
    done.add(s.id);
    m = applyChanges(m, s.changes);
  }
  return m;
}

describe("fix plan", () => {
  it("accepting every fix clears all failures on the warehouse sample", () => {
    const before = json("distribution-center.json");
    const after = acceptAll(before);
    const r = evaluate(after);
    expect(evaluate(before).counts.fail).toBeGreaterThan(10);
    expect(r.counts.fail).toBe(0);
    expect(r.score).toBeGreaterThan(90);
  });

  it("has nothing to fix for the compliant office", () => {
    expect(planFixes(json("office-compliant.json"))).toEqual([]);
  });

  it("orders fixes before questions and worst first", () => {
    const steps = planFixes(parseIfc(ifcText).model);
    const firstInfo = steps.findIndex((s) => s.kind === "info");
    expect(steps.slice(firstInfo).every((s) => s.kind === "info")).toBe(true);
    expect(steps[0].severity).toBe("critical");
  });

  it("proposes a sprinkler layout for an unsprinklered area", () => {
    const step = planFixes(parseIfc(ifcText).model).find((s) => s.ruleId === "sprinklers-throughout")!;
    expect(step.layout?.positions.length).toBeGreaterThan(0);
    expect(step.changes.some((c) => c.path.endsWith("proposedSprinklers"))).toBe(true);
  });

  it("asks for missing values as typed model fields", () => {
    const steps = planFixes(parseIfc(ifcText).model);
    const fields = steps.flatMap((s) => s.fields ?? []);
    expect(fields.find((f) => f.path === "waterSupply.residualPressure_psi")?.field.kind).toBe("number");
    expect(fields.find((f) => f.path === "site.hailZone")?.field).toMatchObject({ kind: "enum" });
    // each question is asked once
    expect(new Set(fields.map((f) => f.path)).size).toBe(fields.length);
  });

  it("suggests a compliant design where a sprinklered area has none on file", () => {
    const m = parseIfc(ifcText).model;
    const hall = m.areas.findIndex((a) => a.name.includes("Production Hall"));
    const step = planFixes(m).find((s) => s.id === `design:${hall}`)!;
    expect(step.kind).toBe("fix");
    expect(step.layout?.positions.length).toBeGreaterThan(0);
    expect(step.fields?.length).toBeGreaterThan(0); // can enter real values instead
    const r = evaluate(applyChanges(m, step.changes));
    expect(r.findings.filter((f) => f.location === m.areas[hall].name && f.ruleId === "sprinkler-spacing")[0].status).toBe("pass");
  });
});

describe("sprinkler layout", () => {
  it("keeps spacing and coverage within limits", () => {
    const area = { ...emptyArea("a", "Hall"), width_ft: 100, length_ft: 37 };
    const lim = spacingLimits("standard-spray", "HC-2", 20);
    const l = layoutSprinklers(area, lim)!;
    expect(l.spacingX_ft).toBeLessThanOrEqual(lim.maxSpacing_ft);
    expect(l.spacingY_ft).toBeLessThanOrEqual(lim.maxSpacing_ft);
    expect(l.coverage_ft2).toBeLessThanOrEqual(lim.maxCoverage_ft2);
    expect(l.positions).toHaveLength(l.columns * l.rows);
    expect(l.assumedSquare).toBe(false);
  });
});

describe("IFC export", () => {
  it("generates IFC4 from a JSON model that re-imports exactly", () => {
    const fixed = acceptAll(json("distribution-center.json"));
    const out = exportIfc(fixed);
    expect(out).toMatch(/FILE_SCHEMA\(\('IFC4'\)\)/);
    const back = parseIfc(out);
    expect(back.restored).toBe(true);
    expect(back.model).toEqual(fixed);
    expect(back.stats.sprinklers).toBe(fixed.areas.reduce((n, a) => n + (a.proposedSprinklers?.length ?? 0), 0));
  });

  it("adds to the original IFC without changing existing entities, and re-export replaces its own block", () => {
    const fixed = acceptAll(parseIfc(ifcText).model);
    const out = exportIfc(fixed, ifcText);
    const originalData = ifcText.slice(ifcText.indexOf("DATA;"), ifcText.lastIndexOf("ENDSEC;")).trim();
    expect(out).toContain(originalData);
    const back = parseIfc(out);
    expect(back.model).toEqual(fixed);
    expect(back.stats.sprinklers).toBeGreaterThan(parseIfc(ifcText).stats.sprinklers);
    const again = exportIfc(back.model, out);
    expect(parseIfc(again).stats.sprinklers).toBe(back.stats.sprinklers);
  });

  it("escapes quotes, backslashes and non-ASCII names", () => {
    const m = json("office-compliant.json");
    m.name = `O'Hare \\ Bâtiment ✓`;
    expect(parseIfc(exportIfc(m)).model.name).toBe(m.name);
  });
});
