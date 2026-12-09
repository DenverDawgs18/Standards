import { FIRE_PUMP, NONSTORAGE_DEMAND, nonstorageDesign, SLOPE, STORAGE } from "../criteria";
import { calculateBuilding, hoseAndDuration } from "../hydraulics";
import type { Area, BuildingModel } from "../model";
import { describeOption, maxTableCeiling, storageOptions, tableCommodity } from "../storage-tables";
import type { Rule } from "../types";
import { fmt, needs, type Result } from "./helpers";

const storageAreas = (m: BuildingModel) =>
  m.areas.filter((a) => a.storage && a.storage.arrangement && a.storage.arrangement !== "none" && (a.storage.height_ft ?? Infinity) > STORAGE.nonstorageMaxHeight_ft);

export const storageRules: Rule[] = [
  {
    id: "storage-design-basis",
    title: "Storage sprinkler design meets the DS 8-9 tables",
    dataSheet: "8-9",
    category: "Storage",
    severity: "high",
    run(m) {
      return storageAreas(m)
        .filter((a) => a.sprinklered)
        .map((a): Result => {
          const st = a.storage!;
          const s = a.sprinkler;
          const n = needs({ "storage.height_ft": st.height_ft, "storage.commodity": st.commodity, "sprinkler.sprinklerType": s?.sprinklerType, ceilingHeight_ft: a.ceilingHeight_ft }, a.name);
          if (n) return n;
          if (s!.sprinklerType === "standard-spray")
            return {
              status: "fail",
              location: a.name,
              message: `${fmt(st.height_ft!)} ft of ${st.arrangement} storage is protected by standard-spray (nonstorage) sprinklers.`,
              required: "Storage sprinklers (ESFR or control-mode storage) designed per DS 8-9",
              actual: "Standard spray",
              recommendation: "Redesign protection using the DS 8-9 tables for this commodity, arrangement and storage height.",
            };
          return checkStorageDesign(a);
        });
    },
  },
  {
    id: "esfr-limits",
    title: "ESFR deflector clearance and ceiling slope",
    dataSheet: "8-9",
    category: "Storage",
    severity: "high",
    run(m) {
      return m.areas
        .filter((a) => a.sprinklered && a.sprinkler?.sprinklerType === "esfr")
        .map((a): Result => {
          // Ceiling height is checked against the DS 8-9 tables by storage-design-basis.
          const n = needs({ "sprinkler.deflectorToTopOfStorage_ft": a.sprinkler!.deflectorToTopOfStorage_ft }, a.name);
          if (n) return n;
          const problems: string[] = [];
          if (a.sprinkler!.deflectorToTopOfStorage_ft! < STORAGE.minDeflectorClearance_ft)
            problems.push(`only ${a.sprinkler!.deflectorToTopOfStorage_ft} ft between deflectors and storage`);
          if ((a.ceilingSlope_deg ?? 0) > SLOPE.esfrMax_deg + 0.05) problems.push(`ceiling slope ${a.ceilingSlope_deg}° is steeper than 2 in 12 (${Math.round(SLOPE.esfrMax_deg * 10) / 10}°)`);
          const required = `≥ ${STORAGE.minDeflectorClearance_ft} ft clearance below deflectors (DS 8-9 2.2.6); slope ≤ 2 in 12`;
          const actual = `${a.sprinkler!.deflectorToTopOfStorage_ft} ft clearance${a.ceilingSlope_deg ? `; ${a.ceilingSlope_deg}° slope` : ""}`;
          if (!problems.length) return { status: "pass", location: a.name, message: "Within ESFR limits.", required, actual };
          return {
            status: "fail",
            location: a.name,
            message: problems.join("; ").replace(/^./, (c) => c.toUpperCase()) + ".",
            required,
            actual,
            recommendation: "Lower the storage height or add in-rack sprinklers; ESFR cannot develop its spray pattern without clearance.",
          };
        });
    },
  },
];

/** Check a storage area's ceiling sprinkler design against DS 8-9 Tables 2–11 and 14a/14b. */
export function checkStorageDesign(a: Area): Result {
  const st = a.storage!;
  const s = a.sprinkler!;
  const commodity = st.commodity!;
  const ceiling = a.ceilingHeight_ft!;
  const system = s.systemType && s.systemType !== "wet" ? "dry" : "wet";
  const response = s.response ?? (s.sprinklerType === "esfr" ? "quick" : null);
  const label = `${tableCommodity(commodity).replace(/-/g, " ")} (${st.arrangement === "rack" ? "open-frame rack" : st.arrangement})`;
  const all = storageOptions(commodity, st.arrangement, ceiling, { systemType: s.systemType });
  if (!all.length) {
    const max = maxTableCeiling(commodity, st.arrangement, system);
    if (st.inRackSprinklers)
      return {
        status: "warning",
        location: a.name,
        message: `No ceiling-only ${system} design is listed for ${label} under a ${ceiling} ft ceiling${max ? ` (tables go to ${max} ft)` : ""}. With in-rack sprinklers, the ceiling design comes from Table 13, which is not checked here.`,
        required: "Combined ceiling and in-rack design per DS 8-9 2.3.4.8 / Table 13",
        actual: "In-rack sprinklers present",
        recommendation: "Have the combined ceiling and in-rack design checked against DS 8-9 Table 13.",
      };
    return {
      status: "fail",
      location: a.name,
      message: `DS 8-9 lists no ceiling-only ${system}-system design for ${label} under a ${ceiling} ft ceiling${max ? `; the tables go to ${max} ft` : ""}.`,
      required: "A ceiling-only design from DS 8-9 Tables 2–11 / 14a–14b, or in-rack sprinklers or a false ceiling (2.3.3.7.3)",
      actual: `${system === "wet" ? "Wet" : "Dry"} ceiling-only, ${ceiling} ft ceiling`,
      recommendation:
        system === "dry" && all.length === 0 && storageOptions(commodity, st.arrangement, ceiling, { systemType: "wet" }).length
          ? "Convert to a wet system (a wet design exists at this height), or add in-rack sprinklers."
          : "Add in-rack sprinklers per DS 8-9 2.3.4, or install a noncombustible false ceiling over the storage.",
    };
  }
  const matching = storageOptions(commodity, st.arrangement, ceiling, { ...s, response });
  const best = (matching.length ? matching : all).slice(0, 3).map(describeOption);
  if (!matching.length)
    return {
      status: "fail",
      location: a.name,
      message: `DS 8-9 has no ceiling-only design for ${label} at ${ceiling} ft with K${s.kFactor ?? "?"}${s.orientation ? ` ${s.orientation}` : ""}${response ? ` ${response}-response` : ""} sprinklers on a ${system} system.`,
      required: best.join("; "),
      actual: `K${s.kFactor ?? "?"} ${s.orientation ?? ""} ${response ?? ""}`.replace(/\s+/g, " ").trim(),
      recommendation: `Use a sprinkler with a listed design, for example ${best[0]}.`,
    };
  const n = needs({ kFactor: s.kFactor, "sprinkler.designSprinklerCount": s.designSprinklerCount, "sprinkler.designPressure_psi": s.designPressure_psi }, a.name);
  if (n) return { ...n, message: `${n.message} Options for this sprinkler: ${best.join("; ")}.` };
  const met = matching.find((o) => s.designSprinklerCount! >= o.sprinklers && s.designPressure_psi! >= o.psi - 1e-9);
  const actual = `${s.designSprinklerCount} sprinklers @ ${s.designPressure_psi} psi`;
  if (met)
    return {
      status: "pass",
      location: a.name,
      message: `Design meets ${describeOption(met)}.${met.note ? ` ${met.note}` : ""}`,
      required: `≥ ${met.sprinklers} @ ${met.psi} psi`,
      actual,
    };
  return {
    status: "fail",
    location: a.name,
    message: `The design (${actual}) is below every DS 8-9 option for this sprinkler at a ${ceiling} ft ceiling.`,
    required: best.join("; "),
    actual,
    recommendation: `Design for ${best[0]}.`,
  };
}

/** Worst-case sprinkler + hose demand over areas with a density/area design basis. */
export function governingDemand(designAreas: BuildingModel["areas"]) {
  let worst = { name: "", demand: 0, sprinkler: 0, hose: 0 };
  for (const a of designAreas) {
    const s = a.sprinkler!;
    const crit = nonstorageDesign(a.hazardCategory!, a.ceilingHeight_ft, s.systemType);
    const hose = NONSTORAGE_DEMAND[a.hazardCategory!].hose_gpm;
    const density = Math.max(s.designDensity_gpm_ft2!, crit?.density_gpm_ft2 ?? 0);
    const area = Math.max(s.designArea_ft2!, crit?.area_ft2 ?? 0);
    const sprinklerDemand = density * area;
    const demand = sprinklerDemand + hose;
    if (demand > worst.demand) worst = { name: a.name, demand, sprinkler: sprinklerDemand, hose };
  }
  return worst;
}

/** Areas whose sprinkler design can be turned into a flow demand. */
export const densityDesignAreas = (m: BuildingModel) =>
  m.areas.filter((a) => a.sprinklered && a.sprinkler?.designDensity_gpm_ft2 && a.sprinkler?.designArea_ft2 && a.hazardCategory);

export const waterRules: Rule[] = [
  {
    id: "water-supply-flow",
    title: "Water supply meets sprinkler + hose demand",
    dataSheet: "3-26",
    category: "Water supply",
    severity: "critical",
    run(m) {
      const w = m.waterSupply;
      const designAreas = densityDesignAreas(m);
      if (designAreas.length === 0)
        return [{ status: "unknown", message: "No area has a complete sprinkler design (density, area, hazard category), so the demand cannot be computed.", missing: ["areas[].sprinkler.designDensity_gpm_ft2", "areas[].sprinkler.designArea_ft2"], recommendation: "Add the sprinkler design basis for each area." }];
      const n = needs({ "waterSupply.availableFlow_gpm": w.availableFlow_gpm });
      if (n) return [n];
      const worst = governingDemand(designAreas);
      const required = `${fmt(worst.demand)} gpm (${fmt(worst.sprinkler)} sprinkler + ${fmt(worst.hose)} hose, governed by ${worst.name})`;
      const actual = `${fmt(w.availableFlow_gpm!)} gpm`;
      // Number-of-sprinklers designs (ESFR) are covered by the hydraulic-demand check instead.
      const uncomputed = m.areas.filter((a) => a.sprinklered && !designAreas.includes(a) && !(a.sprinkler?.designSprinklerCount && a.sprinkler?.designPressure_psi));
      if (w.availableFlow_gpm! >= worst.demand) {
        if (uncomputed.length)
          return [{
            status: "warning",
            message: `Supply covers the density-based demand, but ${uncomputed.map((a) => a.name).join(", ")} ha${uncomputed.length === 1 ? "s" : "ve"} no density/area design basis (e.g. ESFR, which is designed by number of sprinklers × pressure), so the governing demand may be higher.`,
            required,
            actual,
            recommendation: "Compare the supply against the hydraulic calculation for those areas (DS 8-9 ESFR demand: design sprinklers at the table pressure plus hose allowance).",
          }];
        return [{ status: "pass", message: "Available flow covers the worst-case demand.", required, actual }];
      }
      return [
        {
          status: "fail",
          message: `Available flow is ${fmt(worst.demand - w.availableFlow_gpm!)} gpm short of the governing demand.`,
          required,
          actual,
          recommendation: "Strengthen the supply (larger main, FM Approved fire pump, or suction tank per DS 3-7/3-2) and re-run the hydraulic calculation.",
        },
      ];
    },
  },
  {
    id: "water-supply-pressure",
    title: "Residual pressure meets system requirement",
    dataSheet: "3-26",
    category: "Water supply",
    severity: "critical",
    run(m) {
      const w = m.waterSupply;
      const n = needs({ "waterSupply.residualPressure_psi": w.residualPressure_psi, "waterSupply.requiredSystemPressure_psi": w.requiredSystemPressure_psi });
      if (n) return [n];
      const pump = w.firePumpPresent && w.firePumpRatedPressure_psi ? w.firePumpRatedPressure_psi : 0;
      const available = w.residualPressure_psi! + pump;
      const required = `≥ ${fmt(w.requiredSystemPressure_psi!)} psi`;
      const actual = pump ? `${fmt(available)} psi (${fmt(w.residualPressure_psi!)} residual + ${fmt(pump)} pump)` : `${fmt(w.residualPressure_psi!)} psi`;
      if (available >= w.requiredSystemPressure_psi!) return [{ status: "pass", message: pump ? "Residual pressure plus the fire pump covers the calculated system pressure." : "Residual pressure covers the calculated system pressure.", required, actual }];
      return [{ status: "fail", message: "The supply cannot deliver the pressure the hydraulic calculation needs.", required, actual, recommendation: "Add or upsize a fire pump (DS 3-7) or reduce system friction loss." }];
    },
  },
  {
    id: "hydraulic-demand",
    title: "Supply pressure meets the calculated demand",
    dataSheet: "3-26",
    category: "Water supply",
    severity: "critical",
    run(m) {
      const results = calculateBuilding(m);
      if (!results.length)
        return [{ status: "unknown", message: "No sprinklered area has a design the demand can be calculated from (density, area and coverage per sprinkler, or number of sprinklers and pressure).", missing: ["areas[].sprinkler.designDensity_gpm_ft2", "areas[].sprinkler.maxCoveragePerSprinkler_ft2"] }];
      const w = m.waterSupply;
      const n = needs({ "waterSupply.staticPressure_psi": w.staticPressure_psi, "waterSupply.residualPressure_psi": w.residualPressure_psi, "waterSupply.availableFlow_gpm": w.availableFlow_gpm });
      if (n) return [n];
      return results.map((r): Result => {
        const required = `${fmt(r.requiredPressure_psi, 1)} psi at ${fmt(r.totalFlow_gpm)} gpm (${r.sprinklers} sprinklers on ${r.branchLines} lines + ${r.hose_gpm} gpm hose)`;
        const actual = `${fmt(r.available_psi!, 1)} psi available at that flow`;
        const how = `Estimated: end sprinkler ${fmt(r.endPressure_psi, 1)} psi / ${fmt(r.endFlow_gpm, 1)} gpm; assumes ${r.assumptions.join("; ")}.`;
        if (r.margin_psi! >= 0)
          return { status: r.margin_psi! < 5 ? "warning" : "pass", location: r.areaName, message: r.margin_psi! < 5 ? `Supply only just meets the demand (${fmt(r.margin_psi!, 1)} psi to spare). ${how}` : `Supply exceeds the demand by ${fmt(r.margin_psi!, 1)} psi. ${how}`, required, actual, recommendation: r.margin_psi! < 5 ? "Get a full hydraulic calculation; a small margin can disappear with real pipe routing." : undefined };
        return {
          status: "fail",
          location: r.areaName,
          message: `Supply is ${fmt(-r.margin_psi!, 1)} psi short. ${how}`,
          required,
          actual,
          recommendation: "Add or upsize a fire pump (DS 3-7), enlarge the feed main or cross main, or reduce the design demand; confirm with a full calculation.",
        };
      });
    },
  },
  {
    id: "tank-capacity",
    title: "Tank holds the demand for the full duration",
    dataSheet: "3-2",
    category: "Water supply",
    severity: "high",
    run(m) {
      const w = m.waterSupply;
      if (w.tankCapacity_gal === null) return [];
      const results = calculateBuilding(m);
      const reqs = m.areas.map(hoseAndDuration).filter((r) => r !== null);
      const duration = w.duration_min ?? (reqs.length ? Math.max(...reqs.map((r) => r.duration_min)) : null);
      if (!results.length || duration === null) return [{ status: "unknown", message: "The demand or duration is not known, so the tank can't be sized.", missing: ["waterSupply.duration_min"] }];
      const flow = Math.max(...results.map((r) => r.totalFlow_gpm));
      const need = Math.ceil(flow * duration);
      const required = `≥ ${fmt(need)} gal (${fmt(flow)} gpm × ${duration} min)`;
      const actual = `${fmt(w.tankCapacity_gal)} gal`;
      if (w.tankCapacity_gal >= need) return [{ status: "pass", message: "Tank capacity covers the demand for the required duration.", required, actual }];
      return [{ status: "fail", message: `Tank is ${fmt(need - w.tankCapacity_gal)} gal short.`, required, actual, recommendation: "Enlarge the tank or add a refill source that counts toward the supply (DS 3-2)." }];
    },
  },
  {
    id: "fire-pump-capacity",
    title: "Fire pump covers the demand",
    dataSheet: "3-7",
    category: "Water supply",
    severity: "high",
    run(m) {
      const w = m.waterSupply;
      if (!w.firePumpPresent) return [];
      const results = calculateBuilding(m);
      if (!results.length) return [];
      const n = needs({ "waterSupply.firePumpRatedFlow_gpm": w.firePumpRatedFlow_gpm, "waterSupply.firePumpRatedPressure_psi": w.firePumpRatedPressure_psi });
      if (n) return [n];
      const flow = Math.max(...results.map((r) => r.totalFlow_gpm));
      const max = w.firePumpRatedFlow_gpm! * FIRE_PUMP.maxDemandOverRated;
      const required = `Demand ≤ ${Math.round(FIRE_PUMP.maxDemandOverRated * 100)}% of rated flow (${fmt(max)} gpm)`;
      const actual = `${fmt(flow)} gpm demand, ${fmt(w.firePumpRatedFlow_gpm!)} gpm rated`;
      if (flow <= max) return [{ status: "pass", message: "The demand falls within the pump's operating range.", required, actual }];
      return [{ status: "fail", message: "The demand is beyond 150% of the pump's rated flow, where its pressure falls off.", required, actual, recommendation: `Use a pump rated for at least ${fmt(Math.ceil(flow / FIRE_PUMP.maxDemandOverRated / 250) * 250)} gpm.` }];
    },
  },
  {
    id: "water-supply-duration",
    title: "Water supply duration",
    dataSheet: "3-26",
    category: "Water supply",
    severity: "high",
    run(m) {
      const reqs = m.areas.map(hoseAndDuration).filter((r) => r !== null);
      const n = needs({ "waterSupply.duration_min": m.waterSupply.duration_min, "areas[].hazardCategory": reqs.length ? reqs : null });
      if (n) return [n];
      // DS 3-26 2.3.1.13 (nonstorage) and DS 8-9 Table 14 (storage).
      const req = Math.max(...reqs.map((r) => r.duration_min));
      const d = m.waterSupply.duration_min!;
      if (d >= req) return [{ status: "pass", message: "Supply duration is sufficient.", required: `≥ ${req} min`, actual: `${d} min` }];
      return [{ status: "fail", message: "The supply cannot sustain the demand for the required duration.", required: `≥ ${req} min`, actual: `${d} min`, recommendation: "Increase stored water (tank capacity) or confirm the municipal supply duration." }];
    },
  },
  {
    id: "fire-pump-approved",
    title: "Fire pump is FM Approved",
    dataSheet: "3-7",
    category: "Water supply",
    severity: "high",
    run(m) {
      const w = m.waterSupply;
      if (w.firePumpPresent === false) return [];
      const n = needs({ "waterSupply.firePumpPresent": w.firePumpPresent, "waterSupply.firePumpFmApproved": w.firePumpFmApproved });
      if (n) return [n];
      if (w.firePumpFmApproved) return [{ status: "pass", message: "Fire pump is FM Approved." }];
      return [{ status: "fail", message: "Fire pump is not FM Approved.", required: "FM Approved pump, driver and controller", actual: "Not approved", recommendation: "Replace with an FM Approved fire pump assembly installed per DS 3-7." }];
    },
  },
];
