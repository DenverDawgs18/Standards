import { HYDRAULICS,
  EXTINGUISHER_MAX_TRAVEL_FT,
  FLOOD,
  ignitableCutoffRating,
  inRackCeilingBasis,
  inRackDemand,
  inRackMaxIncrement,
  LITHIUM_ION,
  MIN_HAZARD_BY_OCCUPANCY,
  NONSTORAGE_DEMAND,
  nonstorageDesign,
  STORAGE,
  requiredOpeningRating,
  transformerSeparation,
  type DataSheetId,
} from "./criteria";
import { evaluate, SEVERITY_ORDER } from "./engine";
import { describeOption, lowPiledOptions, maxTableCeiling, optionFlow, storageCategory, storageOptions, tableCommodity, tableOptions } from "./storage-tables";
import { layoutSprinklers, spacingLimits, type SprinklerLayout } from "./layout";
import type { Area, BuildingModel, HazardCategory, Sprinkler } from "./model";
import { fieldKind, fieldLabel, getPath, setPath, type FieldKind, type Path } from "./paths";
import { requiredRoofSnow, requiredWindClass } from "./rules/building";
import { densityDesignAreas, governingDemand } from "./rules/storage-water";
import { calculateBuilding, hoseAndDuration, supplyPressureAt } from "./hydraulics";
import type { Finding, Severity } from "./types";

export interface Change {
  path: Path;
  from: unknown;
  to: unknown;
}

export interface InfoField {
  path: Path;
  label: string;
  field: FieldKind;
  current: unknown;
}

export interface Step {
  id: string;
  kind: "fix" | "info";
  ruleId: string;
  dataSheet: DataSheetId;
  severity: Severity;
  title: string;
  location?: string;
  /** Why this matters / what the finding was. */
  problem: string;
  /** What the fix is, in plain words (fix steps). */
  action?: string;
  changes: Change[];
  layout?: SprinklerLayout & { areaName: string };
  fields?: InfoField[];
  /** Caveats the user should know before accepting. */
  notes: string[];
}

/** Build a step-by-step plan from the current model: fixes first (worst first), then questions. */
export function planFixes(model: BuildingModel): Step[] {
  const report = evaluate(model);
  const fixes: Step[] = [];
  const infos: Step[] = [];
  const askedPaths = new Set<Path>();
  for (const f of report.findings) {
    if (f.status === "fail" || f.status === "warning") {
      const step = fixFor(model, f);
      if (step) fixes.push(step);
    } else if (f.status === "unknown") {
      const suggestion = suggestFor(model, f, askedPaths);
      if (suggestion) fixes.push(suggestion);
      else {
        const step = infoFor(model, f, askedPaths);
        if (step) infos.push(step);
      }
    }
  }
  const rank = (s: Step) => SEVERITY_ORDER.indexOf(s.severity);
  // Water-supply fixes size pumps and tanks from the sprinkler design, so they come after the design fixes.
  const water = (s: Step) => (WATER_RULES.has(s.ruleId) ? 1 : 0);
  fixes.sort((a, b) => water(a) - water(b) || rank(a) - rank(b));
  infos.sort((a, b) => rank(a) - rank(b));
  return dedupe([...fixes, ...infos]);
}

const WATER_RULES = new Set(["water-supply-flow", "water-supply-pressure", "hydraulic-demand", "fire-pump-capacity", "tank-capacity", "water-supply-duration", "fire-pump-approved"]);

/** Apply a list of changes to a model, in order. */
export function applyChanges(model: BuildingModel, changes: Change[]): BuildingModel {
  return changes.reduce((m, c) => setPath(m, c.path, c.to), model);
}

// --------------------------------------------------------------- fixes

type Ctx = { m: BuildingModel; f: Finding; i: number; area?: Area };

function fixFor(m: BuildingModel, f: Finding): Step | null {
  const i = f.location ? m.areas.findIndex((a) => a.name === f.location) : -1;
  const ctx: Ctx = { m, f, i, area: i >= 0 ? m.areas[i] : undefined };
  const gen = FIXES[f.ruleId];
  const partial = gen?.(ctx);
  if (!partial) return null;
  const changes = partial.changes.map((c) => ({ ...c, from: getPath(m, c.path) ?? null })).filter((c) => JSON.stringify(c.from) !== JSON.stringify(c.to));
  if (!changes.length) return null;
  return {
    id: `${f.ruleId}:${f.location ?? ""}`,
    kind: "fix",
    ruleId: f.ruleId,
    dataSheet: f.dataSheet,
    severity: f.severity,
    title: f.title,
    location: f.location,
    problem: f.message,
    action: partial.action,
    changes,
    layout: partial.layout,
    notes: partial.notes ?? [],
  };
}

type Partial = { action: string; changes: Omit<Change, "from">[]; layout?: Step["layout"]; notes?: string[] };
const set = (path: Path, to: unknown) => ({ path, to });
const ap = (i: number, rel: string) => `areas[${i}].${rel}`;

/** A complete, compliant sprinkler design for an area, with a layout. */
function designSprinklers(m: BuildingModel, i: number, opts: { systemType?: Sprinkler["systemType"]; hazard?: HazardCategory } = {}): Partial {
  const a = m.areas[i];
  const notes: string[] = [];
  const changes: Omit<Change, "from">[] = [];
  const category = storageCategory(a);
  const storageHigh = category === "ds8-9" && a.storage?.height_ft != null;
  const hazard: HazardCategory = opts.hazard ?? a.hazardCategory ?? (a.occupancy ? MIN_HAZARD_BY_OCCUPANCY[a.occupancy] : undefined) ?? "HC-2";
  if (!a.hazardCategory || opts.hazard) {
    changes.push(set(ap(i, "hazardCategory"), hazard));
    if (!a.hazardCategory) notes.push(`Hazard category assumed ${hazard}; confirm it against DS 3-26.`);
  }
  let type: NonNullable<Sprinkler["sprinklerType"]>;
  let system: NonNullable<Sprinkler["systemType"]> = opts.systemType ?? a.sprinkler?.systemType ?? "wet";
  const s: Partial["changes"] = [];
  const commodity = a.storage?.commodity ?? "cartoned-unexpanded-plastic";
  const optionsFor = (sys: typeof system) =>
    storageHigh && a.ceilingHeight_ft !== null
      ? storageOptions(commodity, a.storage!.arrangement, a.ceilingHeight_ft, { systemType: sys })
          // Least water first: sprinkler flow plus hose allowance; ties to fewer sprinklers.
          .sort((x, y) => optionFlow(x) + x.hose_gpm - (optionFlow(y) + y.hose_gpm) || x.sprinklers - y.sprinklers)
      : [];
  const lowPiled = category === "low-piled" && a.ceilingHeight_ft !== null && !!a.storage?.commodity;
  let options = optionsFor(system);
  if (lowPiled) {
    // DS 3-26 Table 2.3.3.1 (wet only) or, under 30 ft, DS 8-9 solid-pile tables; hose by hazard category, 60 min.
    const lp = (sys: typeof system) => lowPiledOptions(a.storage!.commodity!, a.ceilingHeight_ft!, { systemType: sys }).sort((x, y) => optionFlow(x) - optionFlow(y) || x.sprinklers - y.sprinklers);
    options = lp(system);
    if (!options.length && system !== "wet" && lp("wet").length) {
      options = lp("wet");
      system = "wet";
      notes.push("DS 3-26 Table 2.3.3.1 covers wet systems only, so a wet system is proposed.");
    }
  }
  if (!lowPiled && !options.length && system !== "wet" && !opts.systemType && optionsFor("wet").length) {
    options = optionsFor("wet");
    system = "wet";
    notes.push("DS 8-9 has no ceiling-only dry-system design here, but a wet one exists: a wet system is proposed. The area must be kept above 40 °F (4 °C).");
  }
  if (storageHigh && !a.storage?.commodity) notes.push("Commodity assumed to be cartoned unexpanded plastic; confirm it, as the DS 8-9 design depends on it.");
  if ((storageHigh || lowPiled) && options.length) {
    const o = options[0];
    type = o.response === "quick" && o.orientation === "pendent" && o.k >= 14 ? "esfr" : "control-mode-storage";
    s.push(
      set("kFactor", o.k),
      set("orientation", o.orientation),
      set("response", o.response),
      set("temperatureRating_F", o.system === "wet" ? 160 : 280),
      set("designSprinklerCount", o.sprinklers),
      set("designPressure_psi", o.psi),
      set("designDensity_gpm_ft2", null),
      set("designArea_ft2", null),
    );
    const clearance = a.ceilingHeight_ft! - 1 - (a.storage!.height_ft ?? 0);
    if (lowPiled) s.push(set("deflectorToTopOfStorage_ft", round(clearance)));
    else if (clearance < STORAGE.minDeflectorClearance_ft) {
      const newHeight = Math.floor(a.ceilingHeight_ft! - 1 - STORAGE.minDeflectorClearance_ft);
      changes.push(set(ap(i, "storage.height_ft"), newHeight));
      s.push(set("deflectorToTopOfStorage_ft", round(a.ceilingHeight_ft! - 1 - newHeight)));
      notes.push(`Storage limited to ${newHeight} ft to keep ${STORAGE.minDeflectorClearance_ft} ft below the deflectors (assumed 1 ft below the ceiling; DS 8-9 2.2.6).`);
    } else s.push(set("deflectorToTopOfStorage_ft", round(clearance)));
    notes.push(
      lowPiled
        ? `Low-piled storage, ${o.table.startsWith("3-26") ? "DS 3-26 Table 2.3.3.1" : "DS 8-9 solid-pile table (DS 3-26 2.3.3.1.1)"}: ${describeOption(o)}; hose by hazard category, 60 min.${o.note ? ` ${o.note}` : ""}`
        : `Design from DS 8-9: ${describeOption(o)}, with ${o.hose_gpm} gpm hose for ${o.duration_min} min.${o.maxWaterDelivery_s ? ` Water delivery within ${o.maxWaterDelivery_s} s; aisles at least ${o.minAisle_ft} ft.` : ""}`,
    );
    const alt = options.slice(1, 3).map(describeOption);
    if (alt.length) notes.push(`Other listed options: ${alt.join("; ")}.`);
  } else if (storageHigh) {
    type = "control-mode-storage";
    const max = maxTableCeiling(commodity, a.storage!.arrangement, system === "wet" ? "wet" : "dry");
    s.push(set("temperatureRating_F", system === "wet" ? 160 : 280));
    changes.push(set(ap(i, "storage.inRackSprinklers"), true));
    notes.push(`DS 8-9 lists no ceiling-only design for this commodity at ${a.ceilingHeight_ft ?? "an unknown"} ft${max ? ` (the tables go to ${max} ft)` : ""}, so in-rack sprinklers are proposed (2.3.3.7.3).`);
    const ir = proposeInRack(a, system === "wet" ? "wet" : "dry");
    if (ir) {
      changes.push(...ir.storage.map((c) => set(ap(i, `storage.${c.path}`), c.to)));
      s.push(...ir.sprinkler);
      notes.push(...ir.notes);
    } else {
      s.push(set("kFactor", 16.8));
      notes.push("Design the ceiling sprinklers per Table 13 and the in-rack levels per 2.3.4 once the storage height is known.");
    }
  } else {
    type = "standard-spray";
    const crit = nonstorageDesign(hazard, a.ceilingHeight_ft, system);
    if (!crit) notes.push("DS 3-26 Table 2 gives no dry-system design above 60 ft; a wet system or a special design is needed.");
    const dens = crit?.density_gpm_ft2 ?? 0.6;
    s.push(
      set("kFactor", dens >= 0.45 ? 16.8 : dens >= 0.25 ? 11.2 : hazard === "HC-1" ? 5.6 : 8.0),
      set("temperatureRating_F", system === "wet" ? 160 : hazard === "HC-3" ? 280 : 165),
      set("designDensity_gpm_ft2", dens),
      set("designArea_ft2", crit?.area_ft2 ?? 1200),
    );
  }
  s.push(set("systemType", system), set("sprinklerType", type));
  const limits = spacingLimits(type, hazard, a.ceilingHeight_ft);
  const kFactor = s.find((c) => c.path === "kFactor")?.to as number | undefined;
  const layout = layoutSprinklers(a, limits, { sprinklerType: type, kFactor });
  if (layout) {
    s.push(
      set("maxSpacing_ft", Math.max(layout.spacingX_ft, layout.spacingY_ft)),
      set("minSpacing_ft", layout.minDistance_ft),
      set("maxCoveragePerSprinkler_ft2", layout.coverage_ft2),
    );
    changes.push(set(ap(i, "proposedSprinklers"), layout.positions), set(ap(i, "proposedPipes"), layout.pipes));
    notes.push(...layoutNotes(layout));
  } else {
    s.push(set("maxSpacing_ft", limits.maxSpacing_ft), set("maxCoveragePerSprinkler_ft2", limits.maxCoverage_ft2));
    notes.push("Floor area is unknown, so no layout could be drawn; spacing is set to the DS 2-0 maximum.");
  }
  changes.push(...s.map((c) => set(ap(i, `sprinkler.${c.path}`), c.to)));
  return {
    action: `Provide ${type === "esfr" ? "ESFR" : type === "control-mode-storage" ? "control-mode storage" : "standard-spray"} sprinklers on a ${system} system${layout ? `: ${describeLayout(layout)}` : ""}.`,
    changes,
    layout: layout ? { ...layout, areaName: a.name } : undefined,
    notes,
  };
}

const FIXES: Record<string, (c: Ctx) => Partial | null> = {
  "sprinklers-throughout": ({ m, i, area }) => {
    if (!area) return null;
    const p = designSprinklers(m, i, { systemType: area.occupancy === "data-center" ? "preaction" : undefined });
    return { ...p, changes: [set(ap(i, "sprinklered"), true), ...p.changes] };
  },
  "data-center": ({ m, i, area }) => {
    if (!area) return null;
    const changes: Partial["changes"] = [set(ap(i, "smokeDetection"), true)];
    let p: Partial | null = null;
    if (!area.sprinklered) {
      p = designSprinklers(m, i, { systemType: "preaction" });
      changes.unshift(set(ap(i, "sprinklered"), true), ...p.changes);
    }
    return { action: `${p ? "Provide preaction sprinklers and " : "Add "}early-warning smoke detection.`, changes, layout: p?.layout, notes: p?.notes };
  },
  "sprinkler-spacing": ({ m, i, area }) => {
    if (!area?.sprinkler?.sprinklerType || !area.hazardCategory) return null;
    const limits = spacingLimits(area.sprinkler.sprinklerType, area.hazardCategory, area.ceilingHeight_ft);
    // The existing sprinklers are what fails here, so lay the room out from scratch.
    const layout = layoutSprinklers({ ...area, existingSprinklers: null }, limits, { sprinklerType: area.sprinkler.sprinklerType, kFactor: area.sprinkler.kFactor });
    if (!layout)
      return { action: "Reduce spacing to the DS 2-0 limits.", changes: [set(ap(i, "sprinkler.maxSpacing_ft"), limits.maxSpacing_ft), set(ap(i, "sprinkler.maxCoveragePerSprinkler_ft2"), limits.maxCoverage_ft2)], notes: ["Floor area unknown: no layout drawn."] };
    return {
      action: `Re-lay out the room: ${describeLayout(layout)} (≤ ${limits.maxSpacing_ft} ft, ≤ ${limits.maxCoverage_ft2} ft² each).`,
      changes: [
        set(ap(i, "sprinkler.maxSpacing_ft"), Math.max(layout.spacingX_ft, layout.spacingY_ft)),
        set(ap(i, "sprinkler.minSpacing_ft"), layout.minDistance_ft),
        set(ap(i, "sprinkler.maxCoveragePerSprinkler_ft2"), layout.coverage_ft2),
        set(ap(i, "proposedSprinklers"), layout.positions),
        set(ap(i, "proposedPipes"), layout.pipes),
      ],
      layout: { ...layout, areaName: area.name },
      notes: [
        ...(area.existingSprinklers?.length ? [`Replaces the ${area.existingSprinklers.length} sprinklers now in the room; remove them from the model when the new ones go in.`] : []),
        ...layoutNotes(layout),
      ],
    };
  },
  "nonstorage-design-density": ({ i, area }) => {
    if (!area?.hazardCategory || !area.sprinkler) return null;
    const crit = nonstorageDesign(area.hazardCategory, area.ceilingHeight_ft, area.sprinkler.systemType);
    if (!crit)
      return {
        action: "Convert to a wet system: DS 3-26 Table 2 gives no dry-system design for ceilings above 60 ft.",
        changes: [set(ap(i, "sprinkler.systemType"), "wet")],
        notes: ["The area must be kept above 40 °F (4 °C) for a wet system."],
      };
    const reqArea = crit.area_ft2;
    return {
      action: `Redesign for ${crit.density_gpm_ft2} gpm/ft² over ${reqArea} ft².`,
      changes: [
        set(ap(i, "sprinkler.designDensity_gpm_ft2"), Math.max(crit.density_gpm_ft2, area.sprinkler.designDensity_gpm_ft2 ?? 0)),
        set(ap(i, "sprinkler.designArea_ft2"), Math.max(reqArea, area.sprinkler.designArea_ft2 ?? 0)),
      ],
      notes: ["A higher density usually needs larger K-factor sprinklers or pipe; confirm with a new hydraulic calculation."],
    };
  },
  "esfr-wet-only": ({ i }) => ({
    action: "Convert the system to wet pipe.",
    changes: [set(ap(i, "sprinkler.systemType"), "wet")],
    notes: ["The area must be kept above 40 °F (4 °C) for a wet system. If it cannot be heated, redesign with dry-system storage sprinklers per DS 8-9 instead."],
  }),
  "esfr-limits": ({ i, area }) => {
    if (!area?.sprinkler || area.ceilingHeight_ft === null) return null;
    const clearance = area.sprinkler.deflectorToTopOfStorage_ft ?? 0;
    const deficit = STORAGE.minDeflectorClearance_ft - clearance;
    if (deficit <= 0 || area.storage?.height_ft == null) return null;
    const newHeight = Math.floor(area.storage.height_ft - deficit);
    return {
      action: `Lower the top of storage from ${area.storage.height_ft} ft to ${newHeight} ft.`,
      changes: [set(ap(i, "storage.height_ft"), newHeight), set(ap(i, "sprinkler.deflectorToTopOfStorage_ft"), round(clearance + (area.storage.height_ft - newHeight)))],
      notes: ["Mark the maximum storage height on the racks and enforce it."],
    };
  },
  "storage-design-basis": ({ m, i, area }) => {
    if (!area?.storage) return null;
    return designSprinklers(m, i);
  },
  "low-piled-storage": ({ m, i, area }) => {
    if (!area?.sprinkler) return null;
    return designSprinklers(m, i);
  },
  "dry-water-delivery": ({ i, area, f }) => {
    if (!area?.sprinkler || f.status === "warning") return null;
    const limit = Number(/≤ (\d+) s/.exec(f.required ?? "")?.[1] ?? 40);
    return {
      action: `Bring the water delivery time down to ${limit} s or less.`,
      changes: [set(ap(i, "sprinkler.waterDeliveryTime_s"), limit), set(ap(i, "sprinkler.waterDeliveryBasis"), area.sprinkler.waterDeliveryBasis ?? "4-sprinklers")],
      notes: ["Options: an accelerator or quick-opening device, a smaller system (split it), or conversion to wet. Confirm with a full-flow trip test."],
    };
  },
  "nonstorage-sprinkler-selection": ({ i, area }) => {
    const s = area?.sprinkler;
    if (!s) return null;
    const changes: Partial["changes"] = [];
    const notes: string[] = [];
    const dry = s.systemType === "dry" || s.systemType === "preaction";
    if ((area!.ceilingHeight_ft ?? 0) > 60 && s.response === "standard") changes.push(set(ap(i, "sprinkler.response"), "quick"));
    if ((area!.ceilingHeight_ft ?? 0) > 60 && s.kFactor != null && s.kFactor < 14) changes.push(set(ap(i, "sprinkler.kFactor"), 16.8));
    if (s.designPressure_psi != null && s.designPressure_psi < HYDRAULICS.minEndPressure_psi) changes.push(set(ap(i, "sprinkler.designPressure_psi"), HYDRAULICS.minEndPressure_psi));
    if (dry && s.coverage === "extended") changes.push(set(ap(i, "sprinkler.coverage"), "standard"));
    if (dry && s.response === "quick" && area!.hazardCategory === "HC-3") {
      if ((area!.ceilingHeight_ft ?? 0) > 60) {
        changes.push(set(ap(i, "sprinkler.systemType"), "wet"));
        notes.push("Above 60 ft quick response is required, and HC-3 dry systems need standard response, so the system becomes wet.");
      } else changes.push(set(ap(i, "sprinkler.response"), "standard"));
    }
    if (!changes.length) return null;
    return { action: "Change the sprinkler selection to suit the system and ceiling height.", changes, notes };
  },
  "sprinkler-wall-distance": ({ m, i, area }) => {
    // Existing sprinklers have to be moved on site; proposed ones can be re-laid out.
    if (!area || area.existingSprinklers?.length) return null;
    return designSprinklers(m, i);
  },
  "hazard-category-plausible": ({ i, area }) => {
    const min = area?.occupancy ? MIN_HAZARD_BY_OCCUPANCY[area.occupancy] : undefined;
    if (!min) return null;
    return { action: `Classify the area as ${min}.`, changes: [set(ap(i, "hazardCategory"), min)], notes: ["Re-check the sprinkler density for the new category afterwards."] };
  },
  "temperature-rating": ({ i, area }) => ({
    action: "Use ordinary-temperature sprinklers.",
    changes: [set(ap(i, "sprinkler.temperatureRating_F"), area?.sprinkler?.sprinklerType === "esfr" ? 165 : 155)],
    notes: ["Keep higher ratings only where ceiling temperatures require them (near heaters, skylights)."],
  }),
  "water-supply-flow": ({ m, f }) => {
    if (f.status !== "fail") return null;
    const { demand } = governingDemand(densityDesignAreas(m));
    const req = Math.ceil(demand / 50) * 50;
    return {
      action: `Increase the available flow to at least ${req} gpm, typically with an FM Approved fire pump.`,
      changes: [set("waterSupply.availableFlow_gpm", req), set("waterSupply.firePumpPresent", true), set("waterSupply.firePumpFmApproved", true)],
      notes: ["Confirm with a new flow test and hydraulic calculation (DS 3-7, DS 3-10)."],
    };
  },
  "water-supply-pressure": ({ m }) => {
    const w = m.waterSupply;
    const boost = Math.ceil((w.requiredSystemPressure_psi! - w.residualPressure_psi! + 10) / 5) * 5;
    return {
      action: `${w.firePumpPresent ? "Upsize the fire pump" : "Add an FM Approved fire pump"} to boost pressure by at least ${boost} psi.`,
      changes: [
        set("waterSupply.firePumpPresent", true),
        set("waterSupply.firePumpFmApproved", true),
        set("waterSupply.firePumpRatedPressure_psi", Math.max(w.firePumpRatedPressure_psi ?? 0, boost)),
      ],
      notes: ["Includes a 10 psi margin. Size the pump flow from the hydraulic calculation (DS 3-7)."],
    };
  },
  "hydraulic-demand": ({ m, f }) => {
    if (f.status !== "fail") return null;
    const r = calculateBuilding(m).find((x) => x.areaName === f.location);
    if (!r) return null;
    const city = supplyPressureAt({ ...m.waterSupply, firePumpPresent: false }, r.totalFlow_gpm) ?? 0;
    const ratedFlow = Math.max(m.waterSupply.firePumpRatedFlow_gpm ?? 0, Math.ceil(r.totalFlow_gpm / 250) * 250);
    // Size to the top of the estimate's range, so the result isn't left too close to call.
    const need = r.band?.high_psi ?? r.requiredPressure_psi;
    const ratedPressure = Math.max(m.waterSupply.firePumpRatedPressure_psi ?? 0, Math.ceil((need - city + 10) / 5) * 5);
    return {
      action: `${m.waterSupply.firePumpPresent ? "Upsize the" : "Add an FM Approved"} fire pump to ${ratedFlow} gpm at ${ratedPressure} psi.`,
      changes: [
        set("waterSupply.firePumpPresent", true),
        set("waterSupply.firePumpFmApproved", true),
        set("waterSupply.firePumpRatedFlow_gpm", ratedFlow),
        set("waterSupply.firePumpRatedPressure_psi", ratedPressure),
        set("waterSupply.requiredSystemPressure_psi", r.requiredPressure_psi),
      ],
      notes: [`Sized for ${r.areaName}: ${r.totalFlow_gpm} gpm at ${need} psi${r.band ? " (top of the estimate's range)" : ""} with a 10 psi margin over the city supply. Larger pipe can reduce the pressure needed instead.`, "Confirm with a full hydraulic calculation (DS 3-7)."],
    };
  },
  "fire-pump-capacity": ({ m }) => {
    const flow = Math.max(...calculateBuilding(m).map((r) => r.totalFlow_gpm));
    const rated = Math.ceil(flow / 250) * 250;
    return { action: `Use a fire pump rated for ${rated} gpm.`, changes: [set("waterSupply.firePumpRatedFlow_gpm", rated)] };
  },
  "tank-capacity": ({ m }) => {
    const flow = Math.max(...calculateBuilding(m).map((r) => r.totalFlow_gpm));
    const duration = m.waterSupply.duration_min ?? 60;
    const need = Math.ceil((flow * duration) / 1000) * 1000;
    return { action: `Enlarge the tank to ${need.toLocaleString("en-US")} gal.`, changes: [set("waterSupply.tankCapacity_gal", need)] };
  },
  "water-supply-duration": ({ m }) => {
    const req = Math.max(0, ...m.areas.map((a) => hoseAndDuration(a)?.duration_min ?? 0));
    return { action: `Provide at least ${req} minutes of water, for example with a suction tank.`, changes: [set("waterSupply.duration_min", req)] };
  },
  "in-rack-vertical-spacing": ({ i, area }) => {
    if (!area?.storage) return null;
    const h = area.storage.height_ft;
    const max = inRackMaxIncrement(area.storage.commodity);
    const levels = h ? Math.max(1, Math.ceil(h / max) - 1) : null;
    const spacing = h && levels ? Math.round((h / (levels + 1)) * 10) / 10 : max;
    return {
      action: levels ? `Use ${levels} in-rack levels, ${spacing} ft apart.` : `Add in-rack levels no more than ${max} ft apart.`,
      changes: [...(levels ? [set(ap(i, "storage.inRackLevels"), levels)] : []), set(ap(i, "storage.inRackVerticalSpacing_ft"), spacing)],
    };
  },
  "rack-flue-spaces": ({ i, area }) => {
    if (!area?.storage) return null;
    const st = area.storage;
    const changes = [set(ap(i, "storage.transverseFlue_in"), 6), set(ap(i, "storage.transverseFlueSpacing_ft"), 4.5), set(ap(i, "storage.fluesAligned"), true)];
    if (st.rackType && st.rackType !== "single-row") changes.push(set(ap(i, "storage.longitudinalFlue_in"), st.rackType === "double-row" ? 3 : 6));
    if (st.shelving === "solid") changes.push(set(ap(i, "storage.shelving"), "open-70"));
    return {
      action: `Keep 6 in vertically aligned transverse flues every 4½ ft${st.rackType && st.rackType !== "single-row" ? ` and ${st.rackType === "double-row" ? 3 : 6} in longitudinal flues` : ""}${st.shelving === "solid" ? ", and replace solid shelves with mesh or slats at least 70% open" : ""} (DS 8-9 2.2.3.2).`,
      changes,
    };
  },
  "in-rack-design": ({ i, area }) => {
    const st = area?.storage;
    if (!st?.commodity || !st.inRackLevels) return null;
    if (st.storageAboveTopInRack_ft != null && st.storageAboveTopInRack_ft > 10)
      return { action: "Add an in-rack level so no more than 10 ft of storage sits above the top one.", changes: [set(ap(i, "storage.inRackLevels"), st.inRackLevels + 1), set(ap(i, "storage.storageAboveTopInRack_ft"), 10)] };
    const d = inRackDemand(st.commodity, st.inRackLevels);
    const k = Math.max(st.inRackKFactor ?? 8, d.flow_gpm > 30 ? 8 : 0);
    const psi = Math.max(d.minPressure_psi, Math.round((d.flow_gpm / k) ** 2 * 10) / 10);
    return {
      action: `Design the in-rack system for ${d.sprinklers} sprinklers at ${d.flow_gpm} gpm each (${psi} psi on K${k}), DS 8-9 Table 12.`,
      changes: [
        set(ap(i, "storage.inRackDesignSprinklers"), d.sprinklers),
        set(ap(i, "storage.inRackFlowPerSprinkler_gpm"), Math.max(d.flow_gpm, Math.round(k * Math.sqrt(psi) * 10) / 10)),
        set(ap(i, "storage.inRackPressure_psi"), psi),
        set(ap(i, "storage.inRackKFactor"), k),
      ],
    };
  },
  "draft-curtains": ({ m }) =>
    m.systems.draftCurtains
      ? { action: "Remove the draft curtains inside the ESFR area.", changes: [set("systems.draftCurtains", false)] }
      : { action: "Install a draft curtain where the ESFR area meets other sprinklers.", changes: [set("systems.draftCurtains", true)] },
  "roof-solar": () => ({
    action: "Use FM Approved PV modules and racking on an FM Approved Class 1 roof.",
    changes: [set("construction.roof.solarFmApproved", true), set("construction.roof.fmApprovedAssembly", true)],
  }),
  "lithium-ion": ({ m, i, area }) => {
    if (!area) return null;
    const changes: Partial["changes"] = [];
    let p: Partial | null = null;
    if (!area.sprinklered) {
      p = designSprinklers(m, i, {});
      changes.push(set(ap(i, "sprinklered"), true), ...p.changes);
    }
    const ess = area.lithiumIon === "energy-storage-system";
    if (ess && (area.lithiumIonCutoffRating_hr ?? 0) < LITHIUM_ION.essCutoff_hr) changes.push(set(ap(i, "lithiumIonCutoffRating_hr"), LITHIUM_ION.essCutoff_hr));
    if (ess && !area.smokeDetection) changes.push(set(ap(i, "smokeDetection"), true));
    if (ess) {
      // DS 5-33 2.4.1: 0.3 gpm/ft² over the whole room (applied after any design above).
      const s = { ...area.sprinkler, ...Object.fromEntries((p?.changes ?? []).map((c) => [c.path.split(".").pop(), c.to])) } as Record<string, unknown>;
      if (((s.designDensity_gpm_ft2 as number | null) ?? 0) < LITHIUM_ION.essDensity_gpm_ft2) changes.push(set(ap(i, "sprinkler.designDensity_gpm_ft2"), LITHIUM_ION.essDensity_gpm_ft2));
      if (area.floorArea_ft2 && ((s.designArea_ft2 as number | null) ?? 0) < area.floorArea_ft2) changes.push(set(ap(i, "sprinkler.designArea_ft2"), area.floorArea_ft2));
    }
    if (!changes.length) return null;
    return {
      action:
        [
          p ? "Sprinkler the battery area" : null,
          changes.some((c) => c.path.endsWith("CutoffRating_hr")) ? `enclose it in a ${LITHIUM_ION.essCutoff_hr} hr room` : null,
          changes.some((c) => c.path.endsWith("smokeDetection")) ? "add smoke detection" : null,
          changes.some((c) => c.path.endsWith("designDensity_gpm_ft2") && c.to === LITHIUM_ION.essDensity_gpm_ft2) ? `design for ${LITHIUM_ION.essDensity_gpm_ft2} gpm/ft² over the room` : null,
        ]
          .filter(Boolean)
          .join(", ")
          .replace(/^./, (c) => c.toUpperCase()) + ".",
      changes,
      layout: p?.layout,
      notes: p?.notes,
    };
  },
  "fire-pump-approved": () => ({ action: "Replace with an FM Approved fire pump, driver and controller.", changes: [set("waterSupply.firePumpFmApproved", true)] }),
  "exterior-wall-combustible-insulation": () => ({
    action: "Replace the wall panels with an FM Approved Class 1 assembly.",
    changes: [set("construction.exteriorWalls.fmApproved", true)],
    notes: ["Alternatively use noncombustible (mineral wool) insulation."],
  }),
  "roof-combustible-insulation": () => ({ action: "Use an FM Approved Class 1 roof assembly.", changes: [set("construction.roof.fmApprovedAssembly", true)] }),
  "concealed-spaces": () => ({ action: "Sprinkler the combustible concealed spaces.", changes: [set("construction.concealedSpaces.sprinklered", true)] }),
  "fire-wall-openings": ({ m, f }) => {
    for (const [wi, w] of m.fireWalls.entries())
      for (const [oi, o] of w.openings.entries()) {
        if (f.location !== `${w.name} — ${o.type} ${o.id}` || w.rating_hr === null) continue;
        const req = o.type === "door" || o.type === "window" ? requiredOpeningRating(w.rating_hr) : w.rating_hr;
        return {
          action: o.type === "door" ? `Install a ${req}-hr FM Approved fire door, self-closing or automatic-closing.` : `Protect the ${o.type} with a ${req}-hr FM Approved firestop or damper.`,
          changes: [set(`fireWalls[${wi}].openings[${oi}].rating_hr`, req)],
        };
      }
    return null;
  },
  "roof-wind-rating": ({ m }) => {
    const { ratingClass } = requiredWindClass(m.site.designWindSpeed_mph!, m.construction.roofHeight_ft!, m.site.windExposure ?? "C");
    return {
      action: `Specify an FM Approved Class 1-${ratingClass} roof assembly.`,
      changes: [set("construction.roof.windRatingClass", ratingClass)],
      notes: ["Perimeter and corner zones need enhanced securement per DS 1-29."],
    };
  },
  "roof-hail": ({ m }) => ({
    action: `Use a ${{ "very-severe": "very-severe-hail (VSH)", severe: "severe-hail (SH)", moderate: "moderate-hail (MH)" }[m.site.hailZone as "severe"] ?? "hail"} rated roof assembly.`,
    changes: [set("construction.roof.hailRating", ({ "very-severe": "VSH", severe: "SH", moderate: "MH" } as const)[m.site.hailZone as "severe"] ?? "SH")],
  }),
  "roof-snow": ({ m }) => {
    const req = Math.ceil(requiredRoofSnow(m.site.groundSnowLoad_psf!));
    return { action: `Strengthen the roof for ${req} psf uniform snow load.`, changes: [set("construction.roof.designSnowLoad_psf", req)], notes: ["A structural engineer must check drifts and rain-on-snow (DS 1-54)."] };
  },
  "flood-critical-equipment": ({ m }) => {
    const req = round(m.site.designFloodElevation_ft! + FLOOD.freeboard_ft);
    return { action: `Raise switchgear, fire pumps and generators to elevation ${req} ft or higher.`, changes: [set("criticalEquipment.lowestElevation_ft", req)], notes: ["Alternatively protect them with FM Approved flood barriers and a flood response plan (DS 1-40)."] };
  },
  "seismic-sprinkler-bracing": () => ({
    action: "Add sway bracing and flexible couplings to sprinkler piping.",
    changes: [set("systems.sprinklerSeismicBracing", true), set("systems.flexibleCouplings", true)],
  }),
  "valve-supervision": () => ({ action: "Add tamper switches on control valves, monitored by the alarm system.", changes: [set("systems.controlValvesSupervised", true)] }),
  "waterflow-alarm": () => ({
    action: "Transmit waterflow alarms to an FM Approved central station.",
    changes: [set("systems.waterflowAlarm", true), set("systems.centralStationMonitoring", true)],
  }),
  "extinguisher-travel": () => ({ action: `Add extinguishers so no point is more than ${EXTINGUISHER_MAX_TRAVEL_FT} ft from one.`, changes: [set("systems.extinguisherMaxTravel_ft", EXTINGUISHER_MAX_TRAVEL_FT)] }),
  "smoke-vents": () => ({ action: "Fit vent thermal elements rated 360°F (180°C) or convert roof vents to manual operation.", changes: [set("systems.smokeVentsAutomatic", false)] }),
  "ignitable-liquids": ({ m, i, area }) => {
    if (!area) return null;
    const il = area.ignitableLiquids;
    const req = il?.containerType && il.containerSize_gal != null ? ignitableCutoffRating(il.containerType, il.containerSize_gal, il.flashPointAbove200F, il.waterMiscible) : null;
    const hours = req?.hours ?? 2;
    const cutoff = !req?.warehouseOk || !!il?.cutoffRoom;
    const changes: Partial["changes"] = cutoff
      ? [
          set(ap(i, "ignitableLiquids.cutoffRoom"), true),
          set(ap(i, "ignitableLiquids.cutoffRating_hr"), Math.max(hours, il?.cutoffRating_hr ?? 0)),
          set(ap(i, "ignitableLiquids.spillContainment"), true),
        ]
      : [];
    let notes = cutoff ? ["Size drainage or containment per DS 7-29 Tables 2.2.2.1.A/B."] : [];
    if (!req) notes.push("Container type and size weren't known, so a 2-hr cutoff is assumed (the most DS 7-29 Table 2.2.1.1.B asks for).");
    let layout;
    if (area.hazardCategory !== "HC-3" && area.sprinklered) {
      const p = designSprinklers(m, i, { hazard: "HC-3" });
      changes.push(...p.changes);
      layout = p.layout;
      notes = [...notes, ...p.notes!, "HC-3 is a stand-in: take the sprinkler design for the liquid and container from DS 7-29 section 2.3."];
    }
    if (!changes.length) return null;
    return {
      action: cutoff ? `Keep the liquids in a cutoff room with a ${hours ? `${hours}-hr` : "noncombustible"} wall and containment${layout ? ", with HC-3 sprinkler protection" : ""}.` : "Upgrade the sprinkler protection for the ignitable liquids.",
      changes,
      layout,
      notes,
    };
  },
  "transformer-separation": ({ m, f }) => {
    const ti = m.transformers.findIndex((t) => t.name === f.location);
    const t = m.transformers[ti];
    if (!t || t.fluid === "dry-type" || t.fluid === null || t.volume_gal === null || t.distanceToBuilding_ft === null) return null;
    const withWall = transformerSeparation(t.fluid, t.volume_gal, "2-hr-fire-rated");
    if (t.distanceToBuilding_ft >= withWall && t.adjacentWall !== "2-hr-fire-rated")
      return {
        action: "Upgrade the exposed building wall to 2-hr fire-rated construction.",
        changes: [set(`transformers[${ti}].adjacentWall`, "2-hr-fire-rated")],
        notes: ["Extend the rated wall beyond the transformer per DS 5-4. Moving the transformer or adding water spray are alternatives."],
      };
    const req = transformerSeparation(t.fluid, t.volume_gal, t.adjacentWall ?? "combustible");
    return { action: `Relocate the transformer at least ${req} ft from the building.`, changes: [set(`transformers[${ti}].distanceToBuilding_ft`, req)] };
  },
};

function describeLayout(l: SprinklerLayout): string {
  const grid = `${l.snapped ? "corner-aligned " : ""}grid of at most ${l.spacingX_ft} × ${l.spacingY_ft} ft`;
  if (l.existing.length) return `${l.positions.length} new sprinklers added to the ${l.existing.length} already there, on a ${grid}`;
  return `${l.positions.length} sprinklers on a ${grid}`;
}

/** Plain-language notes on how the layout was arrived at. */
export function layoutNotes(l: SprinklerLayout): string[] {
  const out: string[] = [];
  if (l.basis === "geometry") out.push("Laid out on the room outline from the IFC model.");
  if (l.basis === "assumed")
    out.push(
      `Room size is unknown, so the layout assumes a ${l.assumedAspect}:1 room of the same floor area (typical for this occupancy). Enter width and length, or import an IFC with space geometry, for an exact layout.`,
    );
  if (l.snapped) out.push("Grid lines fall on the room's corners, with even spacing within each part of the room, so every sprinkler sits on a regular branch line.");
  if (l.rotation_deg) out.push(`Grid turned ${l.rotation_deg}° to run parallel to the longest wall.`);
  if (l.adjusted) out.push(`${l.adjusted} sprinkler${l.adjusted === 1 ? "" : "s"} moved off the grid to sit inside the room's irregular edges.`);
  if (l.slope_deg) out.push(`Ceiling slopes ${l.slope_deg}°: spacing and coverage are measured along the slope.`);
  if (l.moved) out.push(`${l.moved} sprinkler${l.moved === 1 ? "" : "s"} shifted to keep clear of beams, columns, ducts or lights (DS 2-0 obstruction distances).`);
  if (l.conflicts.length) out.push(`Could not keep clear of: ${l.conflicts.join(", ")}. A designer should resolve these, e.g. with an extra sprinkler or a sidewall head.`);
  const below = l.positions.filter((p) => p.below).length;
  if (below) out.push(`${below} sprinkler${below === 1 ? "" : "s"} added under ${l.wideObstructions.join(", ")}, which ${l.wideObstructions.length === 1 ? "is" : "are"} wider than 4 ft.`);
  if (l.pipes.length) out.push(`Piping proposed: ${l.pipes.filter((p) => p.kind === "branch").length} branch-line runs on one cross main (sizes indicative; the hydraulic calculation governs).`);
  if (l.existing.length) out.push(`The ${l.existing.length} existing sprinklers are kept; grid cells they already cover get no new sprinkler. Check the spacing between old and new heads on site.`);
  return out;
}

// --------------------------------------------- suggestions for unknowns

const DESIGN_RULES = new Set(["sprinkler-spacing", "nonstorage-design-density", "temperature-rating", "storage-design-basis", "low-piled-storage"]);

/**
 * A check that can't run because the design isn't in the model still gets a
 * concrete proposal (a compliant design and layout, a hazard category from the
 * occupancy), with the questions attached so the user can give real values instead.
 */
function suggestFor(m: BuildingModel, f: Finding, asked: Set<Path>): Step | null {
  const i = f.location ? m.areas.findIndex((a) => a.name === f.location) : -1;
  const a = m.areas[i];
  if (!a) return null;
  let partial: Partial | null = null;
  let id = `suggest:${f.ruleId}:${i}`;
  let title = f.title;
  if (DESIGN_RULES.has(f.ruleId) && a.sprinklered && a.floorArea_ft2) {
    partial = designSprinklers(m, i);
    id = `design:${i}`; // one design step per area, whichever check asked first
    title = "Sprinkler design";
    partial.notes = ["If the area already has a sprinkler design, skip this and enter its values on the Model tab, or answer below.", ...(partial.notes ?? [])];
  } else if (f.ruleId === "hazard-category-plausible" && a.occupancy && MIN_HAZARD_BY_OCCUPANCY[a.occupancy]) {
    const hc = MIN_HAZARD_BY_OCCUPANCY[a.occupancy]!;
    partial = { action: `Classify the area as ${hc} (the minimum for ${a.occupancy} occupancy).`, changes: [set(ap(i, "hazardCategory"), hc)], notes: ["Use a higher category if the contents or processes call for it (DS 3-26)."] };
  }
  if (!partial) return null;
  const changes = partial.changes.map((c) => ({ ...c, from: getPath(m, c.path) ?? null })).filter((c) => JSON.stringify(c.from) !== JSON.stringify(c.to));
  if (!changes.length) return null;
  const fields = resolveMissing(m, f).filter((p) => !asked.has(p));
  fields.forEach((p) => asked.add(p));
  return {
    id,
    kind: "fix",
    ruleId: f.ruleId,
    dataSheet: f.dataSheet,
    severity: f.severity,
    title,
    location: f.location,
    problem: `Not in the model yet (${f.missing?.map((k) => fieldLabel(k).toLowerCase()).join(", ") || "design data"}), so this can't be checked. Here is a design that meets the criteria.`,
    action: partial.action,
    changes,
    layout: partial.layout,
    fields: fields.map((p) => ({ path: p, label: fieldLabel(p), field: fieldKind(p), current: getPath(m, p) ?? null })),
    notes: partial.notes ?? [],
  };
}

// ----------------------------------------------------------- questions

const AREA_KEYS = /^(sprinklered|hazardCategory|occupancy|ceilingHeight_ft|floorArea_ft2|smokeDetection|(sprinkler|storage|ignitableLiquids)\.\w+)$/;
const PREFIX: [RegExp, string][] = [
  [/^roof\./, "construction.roof."],
  [/^exteriorWalls\./, "construction.exteriorWalls."],
  [/^concealedSpaces\./, "construction.concealedSpaces."],
];

/** Turn a finding's "missing" keys into model paths. */
export function resolveMissing(m: BuildingModel, f: Finding): Path[] {
  const out: Path[] = [];
  for (const key of f.missing ?? []) {
    const ai = f.location ? m.areas.findIndex((a) => a.name === f.location) : -1;
    const ti = f.location ? m.transformers.findIndex((t) => t.name === f.location) : -1;
    const wi = f.location ? m.fireWalls.findIndex((w) => w.name === f.location) : -1;
    if (ai >= 0 && AREA_KEYS.test(key)) out.push(ap(ai, key));
    else if (ti >= 0) out.push(`transformers[${ti}].${key}`);
    else if (key === "rating_hr" && wi >= 0) out.push(`fireWalls[${wi}].rating_hr`);
    else if (key === "opening.rating_hr") {
      m.fireWalls.forEach((w, wj) =>
        w.openings.forEach((o, oj) => {
          if (f.location === `${w.name} — ${o.type} ${o.id}`) out.push(`fireWalls[${wj}].openings[${oj}].rating_hr`);
        }),
      );
    } else if (key.startsWith("areas[].")) {
      const rel = key.slice("areas[].".length);
      m.areas.forEach((a, j) => {
        const relevant = rel.startsWith("sprinkler.") ? a.sprinklered : true;
        if (relevant && getPath(a, rel) == null) out.push(ap(j, rel));
      });
    } else if (/^(site|construction|waterSupply|systems|criticalEquipment)\./.test(key)) out.push(key);
    else {
      const p = PREFIX.find(([re]) => re.test(key));
      if (p) out.push(key.replace(p[0], p[1]));
    }
  }
  return out.filter((p) => fieldKind(p).kind !== "other");
}

function infoFor(m: BuildingModel, f: Finding, asked: Set<Path>): Step | null {
  const paths = resolveMissing(m, f).filter((p) => !asked.has(p));
  if (!paths.length) return null;
  paths.forEach((p) => asked.add(p));
  return {
    id: `info:${f.ruleId}:${f.location ?? ""}`,
    kind: "info",
    ruleId: f.ruleId,
    dataSheet: f.dataSheet,
    severity: f.severity,
    title: f.title,
    location: f.location,
    problem: "This check can't run until these values are known.",
    changes: [],
    fields: paths.map((p) => ({ path: p, label: fieldLabel(p), field: fieldKind(p), current: getPath(m, p) ?? null })),
    notes: [],
  };
}

function dedupe(steps: Step[]): Step[] {
  const seen = new Set<string>();
  return steps.filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)));
}

const round = (n: number) => Math.round(n * 10) / 10;

/**
 * DS 8-9 2.3.4: a complete in-rack proposal: levels at the Fig. 15 increment with no more than
 * 10 ft of storage above the top level, the Table 12 in-rack design and the Table 13 ceiling design.
 */
function proposeInRack(a: Area, system: "wet" | "dry") {
  const st = a.storage;
  if (!st?.commodity || st.height_ft == null || a.ceilingHeight_ft == null) return null;
  const h = st.height_ft;
  const inc = inRackMaxIncrement(st.commodity);
  const levels = h <= 10 ? 1 : Math.max(1, Math.ceil((h - 10) / inc - 1e-9));
  const spacing = Math.round((h <= 10 ? h / 2 : (h - 10) / levels) * 10) / 10;
  const above = Math.round((h - levels * spacing) * 10) / 10;
  const arrangement = st.shelving === "solid" ? "E" : "EO";
  const basis = inRackCeilingBasis(tableCommodity(st.commodity), arrangement, above, a.ceilingHeight_ft - h);
  if (!basis) return null;
  const ceiling = tableOptions(basis.table, basis.ceiling_ft, { systemType: system })[0];
  const d = inRackDemand(st.commodity, levels);
  const k = d.flow_gpm > 30 ? 8 : 5.6;
  const psi = Math.max(d.minPressure_psi, Math.round((d.flow_gpm / k) ** 2 * 10) / 10);
  const storage: { path: string; to: unknown }[] = [
    { path: "inRackLevels", to: levels },
    { path: "inRackVerticalSpacing_ft", to: spacing },
    { path: "storageAboveTopInRack_ft", to: above },
    { path: "inRackArrangement", to: arrangement },
    { path: "inRackDesignSprinklers", to: d.sprinklers },
    { path: "inRackFlowPerSprinkler_gpm", to: d.flow_gpm },
    { path: "inRackPressure_psi", to: psi },
    { path: "inRackKFactor", to: k },
  ];
  const sprinkler = ceiling
    ? [set("kFactor", ceiling.k), set("orientation", ceiling.orientation), set("response", ceiling.response), set("coverage", ceiling.extendedCoverage ? "extended" : "standard"), set("designSprinklerCount", ceiling.sprinklers), set("designPressure_psi", ceiling.psi)]
    : [set("kFactor", 16.8)];
  const notes = [
    `In-rack: ${levels} level${levels > 1 ? "s" : ""} ${spacing} ft apart (Fig. 15 allows ${inc} ft), leaving ${above} ft of storage above the top level; IRAS(${arrangement}) arrangement; quick-response 160°F in-rack sprinklers, K${k}.`,
    `In-rack design (Table 12): ${d.sprinklers} sprinklers${d.perLevel ? ` (${d.perLevel} on each of the top 2 levels)` : ""} at ${d.flow_gpm} gpm and at least ${psi} psi, balanced with the ceiling demand.`,
    ceiling ? `Ceiling design (Table 13 → Table ${basis.table} at ${basis.ceiling_ft} ft): ${describeOption(ceiling)}.` : `Table 13 points to Table ${basis.table} at ${basis.ceiling_ft} ft, which lists no ${system} design; use a wet system.`,
  ];
  return { storage, sprinkler, notes };
}
