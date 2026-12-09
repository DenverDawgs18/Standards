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
    expect(l.basis).toBe("dimensions");
  });
});

describe("sprinkler placement", () => {
  const lim = spacingLimits("standard-spray", "HC-2", 20);
  const lShape = [
    { x_ft: 0, y_ft: 0 },
    { x_ft: 120, y_ft: 0 },
    { x_ft: 120, y_ft: 60 },
    { x_ft: 50, y_ft: 60 },
    { x_ft: 50, y_ft: 100 },
    { x_ft: 0, y_ft: 100 },
  ];
  const inside = (p: { x_ft: number; y_ft: number }, poly: typeof lShape) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [a, b] = [poly[i], poly[j]];
      if (a.y_ft > p.y_ft !== b.y_ft > p.y_ft && p.x_ft < ((b.x_ft - a.x_ft) * (p.y_ft - a.y_ft)) / (b.y_ft - a.y_ft) + a.x_ft) c = !c;
    }
    return c;
  };

  it("fills an L-shaped room on a corner-aligned grid with every sprinkler inside", () => {
    const l = layoutSprinklers({ ...emptyArea("a", "L"), footprint: lShape }, lim)!;
    expect(l.basis).toBe("geometry");
    expect(l.positions.every((p) => inside(p, lShape))).toBe(true);
    expect(l.coverage_ft2).toBeLessThanOrEqual(lim.maxCoverage_ft2);
    expect(l.minDistance_ft!).toBeGreaterThanOrEqual(lim.minSpacing_ft);
    // close to the theoretical minimum (area ÷ max coverage)
    expect(l.positions.length).toBeLessThanOrEqual(Math.ceil((120 * 60 + 50 * 40) / lim.maxCoverage_ft2) * 1.25);
    // within half a spacing of each wall: every point of the room is near a sprinkler
    for (let x = 0.5; x < 120; x += 3)
      for (let y = 0.5; y < 100; y += 3) {
        const p = { x_ft: x, y_ft: y };
        if (!inside(p, lShape)) continue;
        const d = Math.min(...l.positions.map((q) => Math.max(Math.abs(q.x_ft - x), Math.abs(q.y_ft - y))));
        expect(d).toBeLessThanOrEqual(lim.maxSpacing_ft / 2 + 1e-6);
      }
  });

  it("turns the grid to follow a rotated room", () => {
    const a = (30 * Math.PI) / 180;
    const rot = (x: number, y: number) => ({ x_ft: x * Math.cos(a) - y * Math.sin(a), y_ft: x * Math.sin(a) + y * Math.cos(a) });
    const room = [rot(0, 0), rot(80, 0), rot(80, 40), rot(0, 40)];
    const l = layoutSprinklers({ ...emptyArea("a", "R"), footprint: room }, lim)!;
    expect(l.rotation_deg).toBeCloseTo(30, 0);
    expect(l.adjusted).toBe(0);
    expect(l.positions.every((p) => inside(p, room))).toBe(true);
  });

  it("keeps existing sprinklers and only fills the gaps", () => {
    const base = { ...emptyArea("a", "Hall"), width_ft: 60, length_ft: 40 };
    const full = layoutSprinklers(base, lim)!;
    const existing = full.positions.slice(0, 6);
    const l = layoutSprinklers({ ...base, existingSprinklers: existing }, lim)!;
    expect(l.existing).toHaveLength(6);
    expect(l.positions.length).toBe(full.positions.length - 6);
    expect(l.minDistance_ft!).toBeGreaterThanOrEqual(lim.minSpacing_ft);
  });

  it("guesses room proportions from occupancy when size is unknown", () => {
    const l = layoutSprinklers({ ...emptyArea("w", "Store"), occupancy: "warehouse", floorArea_ft2: 20000 }, lim)!;
    expect(l.basis).toBe("assumed");
    expect(l.assumedAspect).toBe(2);
    expect(l.width_ft / l.length_ft).toBeCloseTo(2, 1);
  });

  it("keeps heads clear of narrow obstructions and puts heads under wide ones", () => {
    const room = emptyArea("r", "Room");
    room.hazardCategory = "HC-2";
    room.ceilingHeight_ft = 20;
    room.footprint = [
      { x_ft: 0, y_ft: 0 },
      { x_ft: 100, y_ft: 0 },
      { x_ft: 100, y_ft: 60 },
      { x_ft: 0, y_ft: 60 },
    ];
    const square = (cx: number, cy: number, h: number, w = h) => [
      { x_ft: cx - w / 2, y_ft: cy - h / 2 },
      { x_ft: cx + w / 2, y_ft: cy - h / 2 },
      { x_ft: cx + w / 2, y_ft: cy + h / 2 },
      { x_ft: cx - w / 2, y_ft: cy + h / 2 },
    ];
    room.obstructions = [
      ...[25, 50, 75].map((x, i) => ({ kind: "column" as const, name: `C${i}`, outline: square(x, 30, 1.5), bottom_ft: 0 })),
      { kind: "duct" as const, name: "Duct", outline: square(50, 10, 6, 100), bottom_ft: 16 },
    ];
    // Storage sprinklers (DS 2-0 Table 2.5.4.5.4.1): a 1.5 ft column needs 1 ft from its face; objects over 2 ft get heads below.
    const lay = layoutSprinklers(room, spacingLimits("esfr", "HC-3", 20), { sprinklerType: "esfr" })!;
    expect(lay.conflicts).toEqual([]);
    for (const o of room.obstructions.filter((o) => o.kind === "column"))
      for (const p of lay.positions) {
        const c = { x: (o.outline[0].x_ft + o.outline[1].x_ft) / 2, y: (o.outline[0].y_ft + o.outline[2].y_ft) / 2 };
        expect(Math.max(Math.abs(p.x_ft - c.x), Math.abs(p.y_ft - c.y))).toBeGreaterThanOrEqual(0.75 + 1 - 1e-6);
      }
    expect(lay.positions.some((p) => p.below === "Duct")).toBe(true);
    // Nonstorage sprinklers (DS 2-0 2.5.4.5.3): objects up to 4 ft wide are not obstructions; the 6 ft duct is.
    const ns = layoutSprinklers(room, lim)!;
    expect(ns.positions.some((p) => p.below === "Duct")).toBe(true);
    expect(ns.positions.some((p) => p.below?.startsWith("C"))).toBe(false);
    expect(lay.pipes.some((p) => p.kind === "cross-main")).toBe(true);
    expect(lay.pipes.filter((p) => p.kind === "riser")).toHaveLength(1);
  });

  it("stretches spacing along a sloped ceiling", () => {
    const flat = emptyArea("f", "Flat");
    flat.hazardCategory = "HC-2";
    flat.ceilingHeight_ft = 20;
    flat.width_ft = 60;
    flat.length_ft = 100;
    const sloped = { ...flat, ceilingSlope_deg: 30 };
    const a = layoutSprinklers(flat, lim)!;
    const b = layoutSprinklers(sloped, lim)!;
    expect(b.positions.length).toBeGreaterThan(a.positions.length);
    expect(b.slope_deg).toBe(30);
  });

  it("reads space outlines and sprinkler positions from IFC geometry", () => {
    const { model } = parseIfc(ifcText);
    const hall = model.areas.find((a) => a.name.includes("Production Hall"))!;
    expect(hall.footprint).toHaveLength(6); // L-shape
    expect(hall.existingSprinklers).toHaveLength(2);
    expect(hall.existingSprinklers![0].x_ft).toBeCloseTo(5.7, 1);
    const office = model.areas.find((a) => a.name.includes("Office"))!;
    // rotated by its placement, but the outline is in the room's own frame
    expect(office.footprint!.map((p) => [p.x_ft, p.y_ft])).toEqual([
      [0, 0],
      [57.4, 0],
      [57.4, 65.6],
      [0, 65.6],
    ]);
    const store = model.areas.find((a) => a.name.includes("Paint Store"))!;
    expect(store.footprint).toHaveLength(4); // indexed poly curve
    expect(store.ceilingHeight_ft).toBeCloseTo(13.1, 1); // from extrusion depth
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

  it("exports sprinkler bodies and proposed pipes with 3D geometry", () => {
    const fixed = acceptAll(parseIfc(ifcText).model);
    const out = exportIfc(fixed, ifcText);
    const pipes = fixed.areas.flatMap((a) => a.proposedPipes ?? []);
    expect(pipes.length).toBeGreaterThan(0);
    expect(out.match(/IFCPIPESEGMENT\(/g)?.length).toBe(pipes.length);
    const added = out.slice(out.indexOf("Added by FM Standards Checker"));
    expect(added.match(/IFCFIRESUPPRESSIONTERMINAL\([^;]*#\d+,#\d+,\$,\.SPRINKLER\.\)/g)?.length).toBe(
      fixed.areas.reduce((n, a) => n + (a.proposedSprinklers?.length ?? 0), 0),
    );
    expect(added).toContain("IFCREPRESENTATIONMAP(");
  });

  it("escapes quotes, backslashes and non-ASCII names", () => {
    const m = json("office-compliant.json");
    m.name = `O'Hare \\ Bâtiment ✓`;
    expect(parseIfc(exportIfc(m)).model.name).toBe(m.name);
  });
});
