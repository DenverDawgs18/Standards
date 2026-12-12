import { matchingOption, storageCategory } from "./storage-tables";
import { HYDRAULICS, inRackDemand, NONSTORAGE_DEMAND, nonstorageDesign, storageHoseDuration } from "./criteria";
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
  method: "density-area" | "number-of-sprinklers" | "calc-on-file";
  sprinklers: number;
  branchLines: number;
  sprinklersPerLine: number;
  endPressure_psi: number;
  endFlow_gpm: number;
  sprinklerFlow_gpm: number;
  /** In-rack sprinkler flow included in the total (DS 8-9 Table 12), balanced with the ceiling demand. */
  inRackFlow_gpm?: number;
  hose_gpm: number;
  totalFlow_gpm: number;
  /** Pressure needed at the water supply connection (base of riser) for the sprinkler flow. */
  requiredPressure_psi: number;
  pipes: { branch_in: number; crossMain_in: number; feedMain_in: number; feedMainLength_ft: number; c: number };
  assumptions: string[];
  /**
   * Likely range of the required pressure given the piping assumptions (see
   * calcSensitivity), or null when the result comes from a calculation on file.
   */
  band: { low_psi: number; high_psi: number; drivers: string[] } | null;
  /** For a calculation on file: what the estimate gives, for comparison. */
  estimate?: { requiredPressure_psi: number; sprinklerFlow_gpm: number };
}

/** Piping assumptions the estimate depends on; each can be varied for the sensitivity band. */
export interface CalcAssumptions {
  fittingFactor: number;
  feedMainLength_ft: number;
  valveAllowance_psi: number;
  c: number | null;
  /** Steps up (+) or down (−) from the velocity-sized pipe. */
  branchStep: number;
  mainStep: number;
}
const DEFAULTS: CalcAssumptions = {
  fittingFactor: HYDRAULICS.fittingFactor,
  feedMainLength_ft: HYDRAULICS.feedMainLength_ft,
  valveAllowance_psi: HYDRAULICS.valveAllowance_psi,
  c: null,
  branchStep: 0,
  mainStep: 0,
};

/**
 * Plausible ranges for each assumption. Pipe one size either side of the
 * velocity-sized pipe; feed main 75–300 ft; fittings 10–50% on top of pipe
 * length; 5–15 psi for valves and backflow; C ±20 (old unlined pipe to new).
 */
const SENSITIVITY: [string, Partial<CalcAssumptions>, Partial<CalcAssumptions>][] = [
  ["branch-line size", { branchStep: 1 }, { branchStep: -1 }], // smaller only within 125% of the velocity limit
  ["cross and feed main size", { mainStep: 1 }, { mainStep: -1 }],
  ["feed main length", { feedMainLength_ft: 75 }, { feedMainLength_ft: 300 }],
  ["fittings", { fittingFactor: 1.1 }, { fittingFactor: 1.5 }],
  ["valves and backflow preventer", { valveAllowance_psi: 5 }, { valveAllowance_psi: 15 }],
  ["pipe roughness (C)", { c: +20 }, { c: -20 }],
];

/** Internal diameters of schedule 40 steel pipe, by nominal size (in). */
const SCHEDULE_40: Record<number, number> = { 1: 1.049, 1.25: 1.38, 1.5: 1.61, 2: 2.067, 2.5: 2.469, 3: 3.068, 4: 4.026, 6: 6.065, 8: 7.981, 10: 10.02, 12: 11.938 };
const SIZES = Object.keys(SCHEDULE_40).map(Number).sort((a, b) => a - b);

/** Hazen-Williams friction loss, psi per foot. */
export const frictionPerFt = (q_gpm: number, nominal_in: number, c: number) => (4.52 * Math.pow(q_gpm, 1.85)) / (Math.pow(c, 1.85) * Math.pow(SCHEDULE_40[nominal_in], 4.87));

/** Smallest pipe (not below `min`) that keeps velocity at or under the limit: v = 0.408·Q/d². */
const sizeFor = (q_gpm: number, maxV: number, min: number) => SIZES.find((n) => n >= min && (0.408 * q_gpm) / SCHEDULE_40[n] ** 2 <= maxV) ?? SIZES.at(-1)!;
const nextSize = (n: number) => SIZES[Math.min(SIZES.length - 1, SIZES.indexOf(n) + 1)];
const step = (n: number, by: number) => SIZES[Math.max(0, Math.min(SIZES.length - 1, SIZES.indexOf(n) + by))];
/** Step a pipe size, but not below a size whose velocity would exceed 125% of the limit (nobody installs that). */
const stepWithin = (n: number, by: number, q_gpm: number, maxV: number) => {
  const t = step(n, by);
  return by < 0 && (0.408 * q_gpm) / SCHEDULE_40[t] ** 2 > 1.25 * maxV ? n : t;
};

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

/**
 * DS 8-9 Table 12: in-rack flow added to the ceiling demand (2.3.4.8.1.2). Uses the design on
 * record, or the Table 12 minimum when only the commodity and number of levels are known.
 */
export function inRackFlow(a: Area): number {
  const st = a.storage;
  if (!st || st.arrangement !== "rack" || !st.inRackSprinklers) return 0;
  const d = st.commodity && st.inRackLevels ? inRackDemand(st.commodity, st.inRackLevels) : null;
  const n = st.inRackDesignSprinklers ?? d?.sprinklers ?? 0;
  const q = st.inRackFlowPerSprinkler_gpm ?? d?.flow_gpm ?? 0;
  return n * q;
}

export function calculateArea(a: Area, overrides: Partial<CalcAssumptions> = {}): HydraulicResult | null {
  const s = a.sprinkler;
  if (!a.sprinklered || !s) return null;
  if (s.calcFlow_gpm && s.calcPressure_psi && !Object.keys(overrides).length) {
    const est = estimateArea(a, {});
    return {
      ...(est ?? emptyResult(a)),
      method: "calc-on-file",
      sprinklerFlow_gpm: s.calcFlow_gpm,
      totalFlow_gpm: round(s.calcFlow_gpm + (hoseAndDuration(a)?.hose_gpm ?? 250)),
      hose_gpm: hoseAndDuration(a)?.hose_gpm ?? 250,
      requiredPressure_psi: s.calcPressure_psi,
      assumptions: [inRackFlow(a) ? "from the hydraulic calculation on file (it should include the in-rack sprinklers)" : "from the hydraulic calculation on file"],
      band: null,
      estimate: est ? { requiredPressure_psi: est.requiredPressure_psi, sprinklerFlow_gpm: est.sprinklerFlow_gpm } : undefined,
    };
  }
  const base = estimateArea(a, overrides);
  if (!base || Object.keys(overrides).length) return base;
  return { ...base, band: calcSensitivity(a, base.requiredPressure_psi) };
}

function emptyResult(a: Area): HydraulicResult {
  return {
    areaName: a.name, method: "calc-on-file", sprinklers: 0, branchLines: 0, sprinklersPerLine: 0, endPressure_psi: 0, endFlow_gpm: 0,
    sprinklerFlow_gpm: 0, hose_gpm: 0, totalFlow_gpm: 0, requiredPressure_psi: 0,
    pipes: { branch_in: 0, crossMain_in: 0, feedMain_in: 0, feedMainLength_ft: 0, c: 0 }, assumptions: [], band: null,
  };
}

/**
 * Range of the required pressure over the piping assumptions: each one moved
 * to the ends of its plausible range on its own, then combined as a root sum
 * of squares (the deviations are independent and won't all be at their worst).
 */
export function calcSensitivity(a: Area, base: number): NonNullable<HydraulicResult["band"]> {
  let up = 0;
  let down = 0;
  const swings: [string, number][] = [];
  for (const [name, lo, hi] of SENSITIVITY) {
    const ps = [lo, hi].map((o) => estimateArea(a, o)?.requiredPressure_psi ?? base);
    const plus = Math.max(0, ...ps.map((p) => p - base));
    const minus = Math.max(0, ...ps.map((p) => base - p));
    up += plus ** 2;
    down += minus ** 2;
    swings.push([name, plus + minus]);
  }
  return {
    low_psi: round(base - Math.sqrt(down)),
    high_psi: round(base + Math.sqrt(up)),
    drivers: swings.sort((x, y) => y[1] - x[1]).slice(0, 2).filter(([, v]) => v > 0.5).map(([n]) => n),
  };
}

function estimateArea(a: Area, overrides: Partial<CalcAssumptions>): HydraulicResult | null {
  const s = a.sprinkler;
  if (!a.sprinklered || !s) return null;
  const opt = { ...DEFAULTS, ...overrides };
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
  const c = (s.systemType && s.systemType !== "wet" ? HYDRAULICS.cDry : HYDRAULICS.cWet) + (opt.c ?? 0);

  // Pipe sizes from flow velocity (common design limits), using the minimum flows as the estimate.
  const branch = stepWithin(sizeFor(perLine * minFlow, HYDRAULICS.maxVelocityBranch_fps, 1), opt.branchStep, perLine * minFlow, HYDRAULICS.maxVelocityBranch_fps);
  assumptions.push(`${branch} in branch lines, ${fmtLen(along)} ft between sprinklers, ${fmtLen(across)} ft between lines`);

  // Walk one branch line from the end sprinkler.
  let p = minPressure;
  let q = k * Math.sqrt(p);
  const endFlow = q;
  for (let i = 1; i < perLine; i++) {
    p += frictionPerFt(q, branch, c) * along * opt.fittingFactor;
    q += k * Math.sqrt(p);
  }
  // Riser nipple / arm-over to the cross main.
  p += frictionPerFt(q, branch, c) * across * 0.5 * opt.fittingFactor;
  const kLine = q / Math.sqrt(p);

  const crossBase = sizeFor(q * lines, HYDRAULICS.maxVelocityMain_fps, 2.5);
  const crossMain = stepWithin(crossBase, opt.mainStep, q * lines, HYDRAULICS.maxVelocityMain_fps);
  let total = q;
  for (let j = 1; j < lines; j++) {
    p += frictionPerFt(total, crossMain, c) * across * opt.fittingFactor;
    total += kLine * Math.sqrt(p);
  }
  const feed = stepWithin(Math.max(nextSize(crossBase), sizeFor(q * lines, HYDRAULICS.maxVelocityMain_fps, 4)), opt.mainStep, q * lines, HYDRAULICS.maxVelocityMain_fps);
  p += frictionPerFt(total, feed, c) * opt.feedMainLength_ft;
  const elevation = Math.max(0, (a.ceilingHeight_ft ?? 10) - 1);
  p += 0.433 * elevation + opt.valveAllowance_psi;
  assumptions.push(
    `${crossMain} in cross main; ${opt.feedMainLength_ft} ft of ${feed} in feed main (equivalent length incl. fittings); C = ${c}; ${opt.valveAllowance_psi} psi for valves and backflow preventer; ${fmtLen(elevation)} ft elevation`,
  );

  const hose = hoseAndDuration(a)?.hose_gpm ?? 250;
  const inRack = inRackFlow(a);
  if (inRack) {
    assumptions.push(`${fmtLen(inRack)} gpm of in-rack sprinklers added to the ceiling flow (DS 8-9 Table 12); the pressure shown is the ceiling system's, balanced with the in-rack demand where they connect`);
    total += inRack;
  }
  return {
    areaName: a.name,
    method,
    sprinklers: n,
    branchLines: lines,
    sprinklersPerLine: perLine,
    endPressure_psi: round(minPressure),
    endFlow_gpm: round(endFlow),
    sprinklerFlow_gpm: round(total),
    ...(inRack ? { inRackFlow_gpm: round(inRack) } : {}),
    hose_gpm: hose,
    totalFlow_gpm: round(total + hose),
    requiredPressure_psi: round(p),
    pipes: { branch_in: branch, crossMain_in: crossMain, feedMain_in: feed, feedMainLength_ft: opt.feedMainLength_ft, c },
    assumptions,
    band: null,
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
  const results = m.areas.map((a) => calculateArea(a)).filter((r): r is HydraulicResult => !!r);
  return results
    .map((r) => {
      const available = supplyPressureAt(m.waterSupply, r.totalFlow_gpm);
      return { ...r, available_psi: available, margin_psi: available === null ? null : round(available - r.requiredPressure_psi) };
    })
    .sort((a, b) => (a.margin_psi ?? 0) - (b.margin_psi ?? 0) || b.requiredPressure_psi - a.requiredPressure_psi);
}

const round = (n: number) => Math.round(n * 10) / 10;
const fmtLen = (n: number) => String(Math.round(n * 10) / 10);
