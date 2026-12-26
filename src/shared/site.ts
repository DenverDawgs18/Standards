/**
 * Multi-building sites: several building models checked together. Each building is checked on
 * its own; the site roll-up adds the worst verdict, combined counts and which building governs
 * a shared water supply (FM plans for one fire at a time, so the largest single demand governs).
 */
import { z } from "zod";
import { evaluate } from "./engine";
import { calculateBuilding, hoseAndDuration } from "./hydraulics";
import { BuildingModel, normalizeModel } from "./model";
import type { Report, Status } from "./types";

export const Site = z.object({
  name: z.string(),
  buildings: z.array(BuildingModel).min(1),
  /** Buildings draw on the same water supply (fire service connection, pump and tank). */
  sharedWaterSupply: z.boolean().default(true),
});
export type Site = z.infer<typeof Site>;

/** Read a site file ({ name, buildings: [...] }). Returns null when the JSON is a single building. */
export function normalizeSite(input: unknown): { site: Site; issues: string[] } | null {
  if (!input || typeof input !== "object" || !Array.isArray((input as { buildings?: unknown }).buildings)) return null;
  const raw = input as { name?: unknown; buildings: unknown[]; sharedWaterSupply?: unknown };
  const issues: string[] = [];
  const buildings = raw.buildings.map((b, i) => {
    const { model, issues: is } = normalizeModel(b);
    issues.push(...is.map((x) => `Building ${i + 1} (${model.name}): ${x}`));
    return model;
  });
  if (!buildings.length) issues.push("The site has no buildings.");
  return {
    site: { name: typeof raw.name === "string" && raw.name ? raw.name : buildings[0]?.name ?? "Site", buildings, sharedWaterSupply: raw.sharedWaterSupply !== false },
    issues,
  };
}

export interface SiteReport {
  name: string;
  verdict: Report["verdict"];
  /** Lowest building score: the site is only as good as its worst building. */
  score: number;
  counts: Record<Status, number>;
  buildings: { name: string; report: Report }[];
  /** With a shared supply: the building whose demand governs. */
  governing: { building: string; area: string; flow_gpm: number; pressure_psi: number; duration_min: number | null } | null;
}

export function evaluateSite(site: Site): SiteReport {
  const buildings = site.buildings.map((b) => ({ name: b.name, report: evaluate(b) }));
  const counts: Record<Status, number> = { fail: 0, warning: 0, unknown: 0, pass: 0 };
  for (const b of buildings) for (const k of Object.keys(counts) as Status[]) counts[k] += b.report.counts[k];
  const verdicts = buildings.map((b) => b.report.verdict);
  const verdict = verdicts.includes("non-compliant") ? "non-compliant" : verdicts.includes("incomplete") ? "incomplete" : "compliant";
  let governing: SiteReport["governing"] = null;
  if (site.sharedWaterSupply)
    for (const b of site.buildings)
      for (const r of calculateBuilding(b)) {
        const area = b.areas.find((a) => a.name === r.areaName);
        if (!governing || r.totalFlow_gpm > governing.flow_gpm || (r.totalFlow_gpm === governing.flow_gpm && r.requiredPressure_psi > governing.pressure_psi))
          governing = { building: b.name, area: r.areaName, flow_gpm: r.totalFlow_gpm, pressure_psi: r.requiredPressure_psi, duration_min: area ? hoseAndDuration(area)?.duration_min ?? null : null };
      }
  return { name: site.name, verdict, score: Math.min(...buildings.map((b) => b.report.score)), counts, buildings, governing };
}

/** Make building names unique within a site (findings and saved versions are keyed by name). */
export function uniqueNames(buildings: BuildingModel[]): BuildingModel[] {
  const seen = new Map<string, number>();
  return buildings.map((b) => {
    const n = (seen.get(b.name) ?? 0) + 1;
    seen.set(b.name, n);
    return n === 1 ? b : { ...b, name: `${b.name} (${n})` };
  });
}

/**
 * Split one model into buildings by groups of area / fire-wall / transformer ids (from an IFC
 * file with several IfcBuildings). Site-wide data (site hazards, water supply, systems) is copied
 * to each building; anything not assigned to a building stays with the first.
 */
export function splitModel(model: BuildingModel, groups: { name: string; ids: Set<string> }[]): BuildingModel[] {
  const assigned = new Set(groups.flatMap((g) => [...g.ids]));
  return uniqueNames(
    groups.map((g, i) => {
      const keep = (id: string) => g.ids.has(id) || (i === 0 && !assigned.has(id));
      return {
        ...structuredClone(model),
        name: g.name,
        areas: model.areas.filter((a) => keep(a.id)).map((a) => structuredClone(a)),
        fireWalls: model.fireWalls.filter((w) => keep(w.id)).map((w) => structuredClone(w)),
        transformers: model.transformers.filter((t) => keep(t.id)).map((t) => structuredClone(t)),
      };
    }),
  );
}
