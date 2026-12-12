import { DRY_DELIVERY_S, FIRE_PUMP, incidentalMaxArea, NONSTORAGE_DEMAND, nonstorageDesign, SLOPE, STORAGE } from "../criteria";
import { calculateBuilding, hoseAndDuration } from "../hydraulics";
import type { Area, BuildingModel } from "../model";
import { describeOption, inRackBasis, lowPiledOptions, matchingOption, maxTableCeiling, storageCategory, storageOptions, tableCommodity, tableOptions } from "../storage-tables";
import type { Rule } from "../types";
import { fmt, needs, type Result } from "./helpers";

const storageAreas = (m: BuildingModel) => m.areas.filter((a) => storageCategory(a) === "ds8-9");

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
    id: "low-piled-storage",
    title: "Low-piled storage protected per DS 3-26 Table 2.3.3.1",
    dataSheet: "3-26",
    category: "Storage",
    severity: "high",
    run(m) {
      return m.areas
        .filter((a) => a.sprinklered && storageCategory(a) === "low-piled")
        .map((a): Result => {
          const st = a.storage!;
          const s = a.sprinkler;
          const n = needs(
            {
              "storage.commodity": st.commodity,
              ceilingHeight_ft: a.ceilingHeight_ft,
              "sprinkler.systemType": s?.systemType,
              // Needed to tell low-piled from incidental storage (2.3.2).
              ...(incidentalMaxArea(st.commodity, a.hazardCategory) != null ? { "storage.area_ft2": st.area_ft2 } : {}),
            },
            a.name,
          );
          if (n) return n;
          const label = `${st.height_ft} ft of ${tableCommodity(st.commodity!).replace(/-/g, " ")}${st.area_ft2 ? ` over ${fmt(st.area_ft2)} ft²` : ""}`;
          const all = lowPiledOptions(st.commodity!, a.ceilingHeight_ft!, { systemType: s!.systemType });
          if (!all.length && s!.systemType !== "wet")
            return {
              status: "fail",
              location: a.name,
              message: `${label} is low-piled storage; DS 3-26 Table 2.3.3.1 gives wet-system designs only${a.ceilingHeight_ft! < 30 ? ", and the DS 8-9 solid-pile tables have no dry design here" : ""}.`,
              required: "Wet system per DS 3-26 Table 2.3.3.1, or a DS 8-9 design",
              actual: `${s!.systemType} system`,
              recommendation: "Use a wet system over the storage, or protect it to DS 8-9.",
            };
          if (!all.length)
            return {
              status: "fail",
              location: a.name,
              message: `DS 3-26 Table 2.3.3.1 has no design for ${label} under a ${a.ceilingHeight_ft} ft ceiling.`,
              required: "Ceiling within Table 2.3.3.1 (up to 60 ft), or protection per DS 8-9",
              actual: `${a.ceilingHeight_ft} ft ceiling`,
              recommendation: "Protect the storage per DS 8-9.",
            };
          const matching = lowPiledOptions(st.commodity!, a.ceilingHeight_ft!, s!);
          const best = (matching.length ? matching : all).slice(0, 3).map(describeOption);
          if (!matching.length)
            return {
              status: "fail",
              location: a.name,
              message: `Table 2.3.3.1 has no design for ${label} with these sprinklers (K${s!.kFactor ?? "?"}${s!.orientation ? ` ${s!.orientation}` : ""}${s!.response ? ` ${s!.response}-response` : ""}).`,
              required: best.join("; "),
              actual: `K${s!.kFactor ?? "?"}`,
              recommendation: `Use sprinklers with a Table 2.3.3.1 design, for example ${best[0]}.`,
            };
          const nn = needs({ "sprinkler.designSprinklerCount": s!.designSprinklerCount, "sprinkler.designPressure_psi": s!.designPressure_psi }, a.name);
          if (nn) return { ...nn, message: `${nn.message} Table 2.3.3.1 designs for this sprinkler: ${best.join("; ")}.` };
          const actual = `${s!.designSprinklerCount} sprinklers @ ${s!.designPressure_psi} psi`;
          const met = matching.find((o) => s!.designSprinklerCount! >= o.sprinklers && s!.designPressure_psi! >= o.psi - 1e-9);
          if (met) return { status: "pass", location: a.name, message: `Design meets ${describeOption(met)}.`, required: `≥ ${met.sprinklers} @ ${met.psi} psi`, actual };
          return { status: "fail", location: a.name, message: `The design (${actual}) is below DS 3-26 Table 2.3.3.1 for ${label}.`, required: best.join("; "), actual, recommendation: `Design for ${best[0]}.` };
        });
    },
  },
  {
    id: "dry-water-delivery",
    title: "Dry-pipe water delivery time",
    dataSheet: "3-26",
    category: "Sprinkler protection",
    severity: "medium",
    run(m) {
      return m.areas
        .filter((a) => a.sprinklered && (a.sprinkler?.systemType === "dry" || a.sprinkler?.systemType === "preaction"))
        .map((a): Result => {
          const s = a.sprinkler!;
          const n = needs({ "sprinkler.waterDeliveryTime_s": s.waterDeliveryTime_s }, a.name);
          if (n) return n;
          const storage = storageCategory(a) === "ds8-9";
          const opt = storage ? matchingOption(a) : null;
          const basis = s.waterDeliveryBasis;
          const table = storage ? DRY_DELIVERY_S.storage : DRY_DELIVERY_S.nonstorage;
          // Unknown basis: hold to the stricter (multi-sprinkler) limit.
          let limit: number = opt?.maxWaterDelivery_s ?? (basis ? table[basis] : 40);
          let src = opt?.maxWaterDelivery_s ? `DS 8-9 Table ${opt.table}` : storage ? "DS 8-9 2.3.2.5" : "DS 3-26 2.3.1.6.2";
          if (storage && basis === "1-sprinkler" && !opt?.maxWaterDelivery_s) {
            limit = 40;
            src += " (single-sprinkler timing applies only to a cut-off area with one sprinkler)";
          }
          const t = s.waterDeliveryTime_s!;
          const required = `≤ ${limit} s${basis ? ` (${basis.replace("-", " ")} test)` : ""} — ${src}`;
          const actual = `${t} s${basis ? "" : ", test basis not recorded"}`;
          if (t <= limit) return { status: "pass", location: a.name, message: "Water reaches the remote sprinklers in time.", required, actual };
          if (!basis && !storage && t <= 60)
            return {
              status: "warning",
              location: a.name,
              message: `${t} s meets the 60 s single-sprinkler limit but not the 40 s four-sprinkler one.`,
              required,
              actual,
              recommendation: "Record how many sprinklers were opened for the test.",
            };
          return {
            status: "fail",
            location: a.name,
            message: `Water takes ${t} s to reach the remote sprinklers.`,
            required,
            actual,
            recommendation: "Add an accelerator or quick-opening device, reduce the system volume (split the system), or convert to wet.",
          };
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
  if (st.inRackSprinklers && st.arrangement === "rack") return checkCeilingWithInRack(a, label, system, response);
  const all = storageOptions(commodity, st.arrangement, ceiling, { systemType: s.systemType });
  if (!all.length) {
    const max = maxTableCeiling(commodity, st.arrangement, system);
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

/** DS 8-9 2.3.4.8.2 / Table 13: ceiling design for racks that also have in-rack sprinklers. */
function checkCeilingWithInRack(a: Area, label: string, system: "wet" | "dry", response: "quick" | "standard" | null): Result {
  const st = a.storage!;
  const s = a.sprinkler!;
  const n0 = needs({ "storage.height_ft": st.height_ft, "storage.storageAboveTopInRack_ft": st.storageAboveTopInRack_ft }, a.name);
  if (n0) return n0;
  const clearance = a.ceilingHeight_ft! - st.height_ft!;
  const basis = inRackBasis(a);
  if (!basis)
    return {
      status: "fail",
      location: a.name,
      message:
        st.storageAboveTopInRack_ft! > 10
          ? `There is ${fmt(st.storageAboveTopInRack_ft!, 1)} ft of storage above the top in-rack level; DS 8-9 Tables 12 and 13 cover at most 10 ft.`
          : `The clearance from the top of storage to the ceiling is ${fmt(clearance, 1)} ft; Table 13 covers up to 20 ft (see 2.3.3.7.3).`,
      required: "≤ 10 ft of storage above the top in-rack level and ≤ 20 ft clearance (DS 8-9 Table 13)",
      actual: `${fmt(st.storageAboveTopInRack_ft!, 1)} ft above top level; ${fmt(clearance, 1)} ft clearance`,
      recommendation: "Add an in-rack level near the top of the rack so no more than 10 ft of storage sits above it.",
    };
  const where = `DS 8-9 Table 13 → Table ${basis.table} at ${basis.ceiling_ft} ft (${fmt(basis.clearance_ft, 1)} ft clearance, ${st.storageAboveTopInRack_ft} ft above the top in-rack level)`;
  const all = tableOptions(basis.table, basis.ceiling_ft, { systemType: s.systemType });
  if (!all.length)
    return { status: "fail", location: a.name, message: `Table ${basis.table} has no ${system}-system design at the ${basis.ceiling_ft} ft row for ${label} with in-rack sprinklers.`, required: where, actual: `${system} system`, recommendation: "Use a wet ceiling system." };
  const matching = tableOptions(basis.table, basis.ceiling_ft, { ...s, response });
  const best = (matching.length ? matching : all).slice(0, 3).map(describeOption);
  if (!matching.length)
    return { status: "fail", location: a.name, message: `With in-rack sprinklers, ${where} lists no design for K${s.kFactor ?? "?"} ${s.orientation ?? ""} ${response ?? ""} sprinklers.`.replace(/\s+/g, " "), required: best.join("; "), actual: `K${s.kFactor ?? "?"}`, recommendation: `Use a sprinkler with a listed design, for example ${best[0]}.` };
  const n = needs({ kFactor: s.kFactor, "sprinkler.designSprinklerCount": s.designSprinklerCount, "sprinkler.designPressure_psi": s.designPressure_psi }, a.name);
  if (n) return { ...n, message: `${n.message} With in-rack sprinklers the ceiling design comes from ${where}: ${best.join("; ")}.` };
  const met = matching.find((o) => s.designSprinklerCount! >= o.sprinklers && s.designPressure_psi! >= o.psi - 1e-9);
  const actual = `${s.designSprinklerCount} sprinklers @ ${s.designPressure_psi} psi`;
  if (met) return { status: "pass", location: a.name, message: `Ceiling design with in-rack sprinklers meets ${describeOption(met)}, per ${where}.`, required: `≥ ${met.sprinklers} @ ${met.psi} psi`, actual };
  return { status: "fail", location: a.name, message: `The ceiling design (${actual}) is below every option in ${where}.`, required: best.join("; "), actual, recommendation: `Design for ${best[0]}.` };
}

/** Worst-case sprinkler + hose demand over areas with a density/area design basis. */
export function governingDemand(designAreas: BuildingModel["areas"]) {
  let worst = { name: "", demand: 0, sprinkler: 0, hose: 0 };
  for (const a of designAreas) {
    const s = a.sprinkler!;
    const crit = nonstorageDesign(a.hazardCategory!, a.ceilingHeight_ft, s.systemType, s);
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
        const onFile = r.method === "calc-on-file";
        const required = onFile
          ? `${fmt(r.requiredPressure_psi, 1)} psi at ${fmt(r.totalFlow_gpm)} gpm (calculation on file + ${r.hose_gpm} gpm hose)`
          : `${fmt(r.requiredPressure_psi, 1)} psi at ${fmt(r.totalFlow_gpm)} gpm (${r.sprinklers} sprinklers on ${r.branchLines} lines${r.inRackFlow_gpm ? ` incl. ${fmt(r.inRackFlow_gpm)} gpm in-rack` : ""} + ${r.hose_gpm} gpm hose); likely ${fmt(r.band!.low_psi, 1)}–${fmt(r.band!.high_psi, 1)} psi`;
        const actual = `${fmt(r.available_psi!, 1)} psi available at that flow`;
        const how = onFile
          ? r.estimate
            ? `From the hydraulic calculation on file (this app's estimate: ${fmt(r.estimate.requiredPressure_psi, 1)} psi at ${fmt(r.estimate.sprinklerFlow_gpm)} gpm sprinkler flow${Math.abs(r.estimate.requiredPressure_psi - r.requiredPressure_psi) > 0.25 * r.requiredPressure_psi ? "; the two differ by more than 25%, so check the calc's inputs" : ""}).`
            : "From the hydraulic calculation on file."
          : `Estimated: end sprinkler ${fmt(r.endPressure_psi, 1)} psi / ${fmt(r.endFlow_gpm, 1)} gpm; assumes ${r.assumptions.join("; ")}. The range comes from varying the piping assumptions; ${r.band!.drivers.length ? `${r.band!.drivers.join(" and ")} matter most` : "none dominates"}.`;
        const avail = r.available_psi!;
        if (onFile) {
          if (r.margin_psi! >= 0) return { status: "pass", location: r.areaName, message: `Supply exceeds the calculated demand by ${fmt(r.margin_psi!, 1)} psi. ${how}`, required, actual };
          return { status: "fail", location: r.areaName, message: `Supply is ${fmt(-r.margin_psi!, 1)} psi short of the calculated demand. ${how}`, required, actual, recommendation: "Add or upsize a fire pump (DS 3-7), enlarge the piping, or reduce the design demand." };
        }
        if (avail >= r.band!.high_psi)
          return { status: "pass", location: r.areaName, message: `Supply exceeds the estimated demand by ${fmt(r.margin_psi!, 1)} psi, more than the estimate's uncertainty. ${how}`, required, actual };
        if (avail >= r.band!.low_psi)
          return {
            status: "warning",
            location: r.areaName,
            message: `Too close to call: the supply (${fmt(avail, 1)} psi) is within the estimate's range of ${fmt(r.band!.low_psi, 1)}–${fmt(r.band!.high_psi, 1)} psi. ${how}`,
            required,
            actual,
            recommendation: "Get a full hydraulic calculation and enter its flow and pressure (sprinkler.calcFlow_gpm, sprinkler.calcPressure_psi) to settle it.",
          };
        return {
          status: "fail",
          location: r.areaName,
          message: `Supply is ${fmt(-r.margin_psi!, 1)} psi short, below even the low end of the estimate (${fmt(r.band!.low_psi, 1)} psi). ${how}`,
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
