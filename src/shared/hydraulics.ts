import { matchingOption, storageCategory } from "./storage-tables";
import { HYDRAULICS, NONSTORAGE_DEMAND, nonstorageDesign, storageHoseDuration } from "./criteria";
import type { Area, BuildingModel } from "./model";

/**
 * Simplified hydraulic calculation of an area's most remote design area.
 *
 * It follows the usual method (end sprinkler at minimum pressure, walk the
 * branch line and cross main with Hazen-Williams friction, add the feed main
 * and elevation), but pipe sizes and the feed-main length are assumed from
 * common practice because a building model rarely carries the piping. The
 * result is an estimate to compare against the supply, not a stamped calc.
 */
export interface HydraulicResult {
  areaName: string;
  method: "density-area" | "number-of-sprinklers";
  sprinklers: number;
  branchLines: number;
  sprinklersPerLine: number;
  endPressure_psi: number;
  endFlow_gpm: number;
  sprinklerFlow_gpm: number;
  hose_gpm: number;
  totalFlow_gpm: number;
  /** Pressure needed at the water supply connection (base of riser) for the sprinkler flow. */
  requiredPressure_psi: number;
  pipes: { branch_in: number; crossMain_in: number; feedMain_in: number; feedMainLength_ft: number; c: number };
  assumptions: string[];
}

/** Internal diameters of schedule 40 steel pipe, by nominal size (in). */
const SCHEDULE_40: Record<number, number> = { 1: 1.049, 1.25: 1.38, 1.5: 1.61, 2: 2.067, 2.5: 2.469, 3: 3.068, 4: 4.026, 6: 6.065, 8: 7.981, 10: 10.02, 12: 11.938 };
const SIZES = Object.keys(SCHEDULE_40).map(Number).sort((a, b) => a - b);

/** Hazen-Williams friction loss, psi per foot. */
export const frictionPerFt = (q_gpm: number, nominal_in: number, c: number) => (4.52 * Math.pow(q_gpm, 1.85)) / (Math.pow(c, 1.85) * Math.pow(SCHEDULE_40[nominal_in], 4.87));

/** Smallest pipe (not below `min`) that keeps velocity at or under the limit: v = 0.408·Q/d². */
const sizeFor = (q_gpm: number, maxV: number, min: number) => SIZES.find((n) => n >= min && (0.408 * q_gpm) / SCHEDULE_40[n] ** 2 <= maxV) ?? SIZES.at(-1)!;
const nextSize = (n: number) => SIZES[Math.min(SIZES.length - 1, SIZES.indexOf(n) + 1)];

/**
 * Hose allowance and supply duration for an area: DS 8-9 Table 14 for storage
 * sprinklers (by the number of sprinklers in the ceiling design), DS 3-26 for
 * nonstorage hazard categories.
 */
export function hoseAndDuration(a: Area): { hose_gpm: number; duration_min: number } | null {
  const s = a.sprinkler;
  const cat = storageCategory(a);
  if (cat === "low-piled") return a.hazardCategory ? NONSTORAGE_DEMAND[a.hazardCategory] : { hose_gpm: 250, duration_min: 60 };
  if (s && cat === "ds8-9" && (s.sprinklerType === "esfr" || s.sprinklerType === "control-mode-storage")) {
    const opt = matchingOption(a);
    if (opt) return { hose_gpm: opt.hose_gpm, duration_min: opt.duration_min };
    const cov = s.maxCoveragePerSprinkler_ft2 ?? (s.maxSpacing_ft ? s.maxSpacing_ft ** 2 : 100);
    const n = s.designSprinklerCount ?? (s.designArea_ft2 ? Math.ceil(s.designArea_ft2 / cov - 1e-9) : 12);
    return storageHoseDuration(n, cov > 100);
  }
  return a.hazardCategory ? NONSTORAGE_DEMAND[a.hazardCategory] : null;
}

export function calculateArea(a: Area): HydraulicResult | null {
  const s = a.sprinkler;
  if (!a.sprinklered || !s) return null;
  const k = s.kFactor ?? (s.sprinklerType === "esfr" ? 25.2 : 5.6);
  const coverage = s.maxCoveragePerSprinkler_ft2 ?? null;
  const assumptions: string[] = [];

  let n: number;
  let minPressure: number;
  let minFlow: number;
  let method: HydraulicResult["method"];
  if (s.designSprinklerCount && s.designPressure_psi) {
    method = "number-of-sprinklers";
    n = s.designSprinklerCount;
    minPressure = s.designPressure_psi;
    minFlow = k * Math.sqrt(minPressure);
  } else if (s.designDensity_gpm_ft2 && s.designArea_ft2 && coverage) {
    method = "density-area";
    const crit = a.hazardCategory ? nonstorageDesign(a.hazardCategory, a.ceilingHeight_ft, s.systemType, s) : null;
    const designArea = Math.max(s.designArea_ft2, crit?.area_ft2 ?? 0);
    n = Math.ceil(designArea / coverage - 1e-9);
    minFlow = s.designDensity_gpm_ft2 * coverage;
    minPressure = Math.max(HYDRAULICS.minEndPressure_psi, (minFlow / k) ** 2);
    minFlow = k * Math.sqrt(minPressure);
  } else return null;

  const cov = coverage ?? (s.maxSpacing_ft ? s.maxSpacing_ft ** 2 : 100);
  const along = Math.min(s.maxSpacing_ft ?? Math.sqrt(cov), Math.sqrt(cov) * 1.2);
  const across = cov / along;
  // Design area is a rectangle with its long side (1.2 √A) along the branch lines.
  const perLine = Math.max(1, Math.min(n, Math.ceil((1.2 * Math.sqrt(n * cov)) / along - 1e-9)));
  const lines = Math.ceil(n / perLine);
  const c = s.systemType && s.systemType !== "wet" ? HYDRAULICS.cDry : HYDRAULICS.cWet;

  // Pipe sizes from flow velocity (common design limits), using the minimum flows as the estimate.
  const branch = sizeFor(perLine * minFlow, HYDRAULICS.maxVelocityBranch_fps, 1);
  assumptions.push(`${branch} in branch lines, ${fmtLen(along)} ft between sprinklers, ${fmtLen(across)} ft between lines`);

  // Walk one branch line from the end sprinkler.
  let p = minPressure;
  let q = k * Math.sqrt(p);
  const endFlow = q;
  for (let i = 1; i < perLine; i++) {
    p += frictionPerFt(q, branch, c) * along * HYDRAULICS.fittingFactor;
    q += k * Math.sqrt(p);
  }
  // Riser nipple / arm-over to the cross main.
  p += frictionPerFt(q, branch, c) * across * 0.5 * HYDRAULICS.fittingFactor;
  const kLine = q / Math.sqrt(p);

  const crossMain = sizeFor(q * lines, HYDRAULICS.maxVelocityMain_fps, 2.5);
  let total = q;
  for (let j = 1; j < lines; j++) {
    p += frictionPerFt(total, crossMain, c) * across * HYDRAULICS.fittingFactor;
    total += kLine * Math.sqrt(p);
  }
  const feed = Math.max(nextSize(crossMain), sizeFor(q * lines, HYDRAULICS.maxVelocityMain_fps, 4));
  p += frictionPerFt(total, feed, c) * HYDRAULICS.feedMainLength_ft;
  const elevation = Math.max(0, (a.ceilingHeight_ft ?? 10) - 1);
  p += 0.433 * elevation + HYDRAULICS.valveAllowance_psi;
  assumptions.push(
    `${crossMain} in cross main; ${HYDRAULICS.feedMainLength_ft} ft of ${feed} in feed main (equivalent length incl. fittings); C = ${c}; ${HYDRAULICS.valveAllowance_psi} psi for valves and backflow preventer; ${fmtLen(elevation)} ft elevation`,
  );

  const hose = hoseAndDuration(a)?.hose_gpm ?? 250;
  return {
    areaName: a.name,
    method,
    sprinklers: n,
    branchLines: lines,
    sprinklersPerLine: perLine,
    endPressure_psi: round(minPressure),
    endFlow_gpm: round(endFlow),
    sprinklerFlow_gpm: round(total),
    hose_gpm: hose,
    totalFlow_gpm: round(total + hose),
    requiredPressure_psi: round(p),
    pipes: { branch_in: branch, crossMain_in: crossMain, feedMain_in: feed, feedMainLength_ft: HYDRAULICS.feedMainLength_ft, c },
    assumptions,
  };
}

/**
 * Pressure the supply delivers at a flow: the flow-test curve
 * P = Ps − (Ps − Pr)·(Q/Qr)^1.85, plus a fire pump's boost if there is one
 * (rated pressure up to rated flow, falling to 65% at 150% of rated flow).
 */
export function supplyPressureAt(ws: BuildingModel["waterSupply"], q: number): number | null {
  if (ws.staticPressure_psi === null || ws.residualPressure_psi === null || !ws.availableFlow_gpm) return null;
  const city = ws.staticPressure_psi - (ws.staticPressure_psi - ws.residualPressure_psi) * Math.pow(q / ws.availableFlow_gpm, 1.85);
  let pump = 0;
  if (ws.firePumpPresent && ws.firePumpRatedFlow_gpm && ws.firePumpRatedPressure_psi) {
    const r = q / ws.firePumpRatedFlow_gpm;
    const pr = ws.firePumpRatedPressure_psi;
    pump = r <= 1 ? pr : r <= 1.5 ? pr * (1 - 0.7 * (r - 1)) : 0;
  }
  return round(city + pump);
}

/** Every sprinklered area that can be calculated, worst (highest pressure shortfall or demand) first. */
export function calculateBuilding(m: BuildingModel) {
  const results = m.areas.map(calculateArea).filter((r): r is HydraulicResult => !!r);
  return results
    .map((r) => {
      const available = supplyPressureAt(m.waterSupply, r.totalFlow_gpm);
      return { ...r, available_psi: available, margin_psi: available === null ? null : round(available - r.requiredPressure_psi) };
    })
    .sort((a, b) => (a.margin_psi ?? 0) - (b.margin_psi ?? 0) || b.requiredPressure_psi - a.requiredPressure_psi);
}

const round = (n: number) => Math.round(n * 10) / 10;
const fmtLen = (n: number) => String(Math.round(n * 10) / 10);
