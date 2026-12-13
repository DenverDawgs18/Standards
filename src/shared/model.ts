import { z } from "zod";

/**
 * The building model every importer (JSON, IFC) produces
 * and the rules engine consumes.
 *
 * Units are US customary (ft, ft², gpm, psi, psf, mph, °F, gal) because the
 * FM data sheets publish US values first. A `null` means "not known yet": the
 * engine reports such checks as "Needs info" instead of guessing.
 */

const num = z.number().nullable();
const bool = z.boolean().nullable();

export const HazardCategory = z.enum(["HC-1", "HC-2", "HC-3"]);
export type HazardCategory = z.infer<typeof HazardCategory>;

export const Occupancy = z.enum([
  "office",
  "manufacturing",
  "warehouse",
  "data-center",
  "laboratory",
  "ignitable-liquid-storage",
  "electrical-room",
  "other",
]);
export type Occupancy = z.infer<typeof Occupancy>;

export const Sprinkler = z.object({
  systemType: z.enum(["wet", "dry", "preaction"]).nullable(),
  sprinklerType: z.enum(["standard-spray", "esfr", "control-mode-storage"]).nullable(),
  kFactor: num,
  orientation: z.enum(["pendent", "upright"]).nullable().default(null),
  response: z.enum(["quick", "standard"]).nullable().default(null).describe("Thermal response: quick (QR, incl. ESFR) or standard (SR)"),
  coverage: z.enum(["standard", "extended"]).nullable().default(null).describe("Standard or extended coverage (EC) sprinklers"),
  waterDeliveryTime_s: num.default(null).describe("Dry/preaction systems: measured time from sprinkler operation to water at the test outlet"),
  waterDeliveryBasis: z
    .enum(["1-sprinkler", "2-sprinklers", "4-sprinklers"])
    .nullable()
    .default(null)
    .describe("How many remote sprinklers were opened for the water delivery test"),
  temperatureRating_F: num,
  maxSpacing_ft: num.describe("Largest distance between adjacent sprinklers on a branch line or between lines"),
  minSpacing_ft: num.describe("Smallest distance between adjacent sprinklers"),
  maxCoveragePerSprinkler_ft2: num,
  designDensity_gpm_ft2: num,
  designArea_ft2: num,
  designSprinklerCount: num.describe("For number-of-sprinklers designs (ESFR, storage tables): sprinklers flowing"),
  designPressure_psi: num.describe("For number-of-sprinklers designs: minimum pressure at each flowing sprinkler"),
  calcFlow_gpm: num.default(null).describe("From the engineer's hydraulic calculation: sprinkler demand flow at the base of the riser (without hose)"),
  calcPressure_psi: num.default(null).describe("From the engineer's hydraulic calculation: pressure needed at the base of the riser"),
  deflectorToTopOfStorage_ft: num.describe("Vertical clearance between sprinkler deflectors and the top of storage"),
});
export type Sprinkler = z.infer<typeof Sprinkler>;

export const Storage = z.object({
  arrangement: z.enum(["none", "rack", "solid-pile", "palletized", "shelf"]).nullable(),
  height_ft: num,
  area_ft2: num.default(null).describe("Floor area the storage occupies (piles or racks and the aisles between them)"),
  commodity: z
    .enum([
      "class-1-2",
      "class-3",
      "class-4",
      "cartoned-unexpanded-plastic",
      "cartoned-expanded-plastic",
      "uncartoned-unexpanded-plastic",
      "uncartoned-expanded-plastic",
      // Older values, still read: treated as Class 3 and uncartoned expanded plastic (the worse case).
      "class-1-3",
      "uncartoned-plastic",
    ])
    .nullable()
    .describe("Highest commodity hazard stored (DS 8-9 2.2.2.2)"),
  inRackSprinklers: bool,
  rackType: z.enum(["single-row", "double-row", "multiple-row"]).nullable(),
  inRackLevels: num,
  inRackVerticalSpacing_ft: num.describe("Largest vertical distance between in-rack sprinkler levels (or floor to first level)"),
  // Rack geometry and flue spaces (DS 8-9 2.2.3.2)
  rackDepth_ft: num.default(null).describe("Rack depth back to back, between aisles of at least 4 ft (≤ 6 ft single-row, ≤ 12 ft double-row)"),
  shelving: z.enum(["none", "open-70", "solid"]).nullable().default(null).describe("Shelves in the rack: none (open frame), mesh/grated/slatted with at least 70% open, or solid"),
  solidShelfArea_ft2: num.default(null).describe("Largest solid shelf area bounded by flue spaces (2.2.3.2.1.9)"),
  transverseFlue_in: num.default(null).describe("Narrowest net transverse flue width"),
  transverseFlueSpacing_ft: num.default(null).describe("Largest horizontal distance between transverse flues"),
  longitudinalFlue_in: num.default(null).describe("Net longitudinal flue width (double- and multiple-row racks)"),
  fluesAligned: bool.default(null).describe("Transverse flues vertically aligned through the full storage height"),
  // In-rack sprinkler design (DS 8-9 2.3.4.8, Tables 12 and 13)
  inRackArrangement: z.enum(["EO", "E"]).nullable().default(null).describe("Horizontal in-rack arrangement: IRAS(EO) or IRAS(E) (IRAS(E) also with horizontal barriers or solid shelves)"),
  storageAboveTopInRack_ft: num.default(null).describe("Storage height above the top level of in-rack sprinklers"),
  inRackDesignSprinklers: num.default(null).describe("In-rack sprinklers in the hydraulic design"),
  inRackFlowPerSprinkler_gpm: num.default(null).describe("Design flow at the most remote in-rack sprinkler"),
  inRackPressure_psi: num.default(null).describe("Design pressure at the most remote in-rack sprinkler"),
  inRackKFactor: num.default(null),
});
export type Storage = z.infer<typeof Storage>;

export function emptyStorage(): Storage {
  return { arrangement: null, height_ft: null, area_ft2: null, commodity: null, inRackSprinklers: null, rackType: null, inRackLevels: null, inRackVerticalSpacing_ft: null,
    rackDepth_ft: null, shelving: null, solidShelfArea_ft2: null, transverseFlue_in: null, transverseFlueSpacing_ft: null, longitudinalFlue_in: null, fluesAligned: null,
    inRackArrangement: null, storageAboveTopInRack_ft: null, inRackDesignSprinklers: null, inRackFlowPerSprinkler_gpm: null, inRackPressure_psi: null, inRackKFactor: null };
}

const Point = z.object({ x_ft: z.number(), y_ft: z.number() });

export const Obstruction = z.object({
  kind: z.enum(["beam", "column", "duct", "cable-tray", "light", "other"]),
  name: z.string().nullable(),
  /** Plan outline in the room's own coordinates. */
  outline: z.array(Point),
  /** Height of the obstruction's underside above the floor. */
  bottom_ft: num,
});
export type Obstruction = z.infer<typeof Obstruction>;

export const IgnitableLiquids = z.object({
  quantity_gal: num,
  cutoffRoom: bool,
  cutoffRating_hr: num.describe("Fire rating of the cutoff room wall facing the rest of the building (wall B in DS 7-29 Fig. 2.2.1.1)"),
  spillContainment: bool,
  /** DS 7-29 Table 2.2.1.1.B inputs. */
  containerType: z.enum(["metal", "plastic-glass", "fm-approved-composite-ibc"]).nullable().default(null),
  containerSize_gal: num.default(null).describe("Largest container"),
  flashPointAbove200F: bool.default(null).describe("Flash point at or above 200°F (93°C)"),
  waterMiscible: bool.default(null).describe("Water-miscible liquid (plastic or glass containers)"),
});

export const Area = z.object({
  id: z.string(),
  name: z.string(),
  occupancy: Occupancy.nullable(),
  hazardCategory: HazardCategory.nullable(),
  floorArea_ft2: num,
  width_ft: num.describe("Room dimension along x, used to lay out sprinklers"),
  length_ft: num.describe("Room dimension along y, used to lay out sprinklers"),
  ceilingHeight_ft: num,
  sprinklered: bool,
  sprinkler: Sprinkler.nullable(),
  storage: Storage.nullable(),
  ignitableLiquids: IgnitableLiquids.nullable(),
  smokeDetection: bool,
  plan: z
    .object({ x_ft: z.number(), y_ft: z.number(), rotation_deg: z.number() })
    .nullable()
    .describe("Where the room's own coordinates sit on the building plan"),
  ceilingSlope_deg: num.describe("Ceiling/roof slope above the room (0 = flat)"),
  obstructions: z.array(Obstruction).nullable().describe("Beams, columns, ducts and lights near the ceiling"),
  lithiumIon: z.enum(["none", "storage", "energy-storage-system", "charging"]).nullable(),
  lithiumIonCutoffRating_hr: num.describe("Fire rating of the room enclosing lithium-ion batteries"),
  footprint: z
    .array(z.object({ x_ft: z.number(), y_ft: z.number() }))
    .nullable()
    .describe("Room outline in plan (ft, in the room's own coordinates); read from IFC geometry"),
  existingSprinklers: z
    .array(z.object({ x_ft: z.number(), y_ft: z.number() }))
    .nullable()
    .describe("Sprinklers already installed or designed, in the same coordinates as the footprint"),
  proposedSprinklers: z
    .array(z.object({ x_ft: z.number(), y_ft: z.number(), below: z.string().optional().describe("Name of the obstruction this sprinkler sits under") }))
    .nullable()
    .describe("Sprinkler positions proposed by the fix plan, in the same coordinates as the footprint (or from the room's corner)"),
  proposedPipes: z
    .array(
      z.object({
        kind: z.enum(["branch", "cross-main", "riser"]),
        x1_ft: z.number(),
        y1_ft: z.number(),
        x2_ft: z.number(),
        y2_ft: z.number(),
        size_in: z.number(),
      }),
    )
    .nullable()
    .describe("Proposed sprinkler piping: branch lines, cross main and riser location"),
});
export type Area = z.infer<typeof Area>;

export const Opening = z.object({
  id: z.string(),
  type: z.enum(["door", "duct", "penetration", "window"]),
  rating_hr: num,
});

export const FireWall = z.object({
  id: z.string(),
  name: z.string(),
  rating_hr: num,
  separates: z.array(z.string()).describe("Area ids on either side"),
  openings: z.array(Opening),
});
export type FireWall = z.infer<typeof FireWall>;

export const Transformer = z.object({
  id: z.string(),
  name: z.string(),
  /** less-flammable = FM Approved fluid in a transformer that is not itself FM Approved; fm-approved-transformer = an FM Approved transformer. */
  fluid: z.enum(["mineral-oil", "less-flammable", "fm-approved-transformer", "dry-type"]).nullable(),
  volume_gal: num,
  distanceToBuilding_ft: num,
  adjacentWall: z.enum(["2-hr-fire-rated", "noncombustible", "combustible"]).nullable(),
});
export type Transformer = z.infer<typeof Transformer>;

export const BuildingModel = z.object({
  name: z.string(),
  site: z.object({
    designWindSpeed_mph: num.describe("3-second gust basic wind speed for the site"),
    windExposure: z.enum(["B", "C", "D"]).nullable(),
    groundSnowLoad_psf: num,
    hailZone: z.enum(["none", "moderate", "severe", "very-severe"]).nullable().describe("DS 1-34 hail hazard area (Appendix C map)"),
    earthquakeZone: z.enum(["none", "500-yr", "250-yr", "100-yr", "50-yr"]).nullable(),
    floodZone: z.enum(["none", "500-yr", "100-yr"]).nullable(),
    designFloodElevation_ft: num.describe("Predicted 0.2% annual exceedance (500-year) flood elevation (DS 1-40 2.2.4.1)"),
  }),
  construction: z.object({
    stories: num,
    roofHeight_ft: num,
    exteriorWalls: z.object({
      material: z.enum(["concrete", "masonry", "metal-panel", "insulated-metal-panel", "wood-frame", "eifs", "other"]).nullable(),
      combustibleInsulation: bool,
      fmApproved: bool.describe("Wall assembly is FM Approved (Class 1)"),
    }),
    roof: z.object({
      deckType: z.enum(["steel", "concrete", "wood", "other"]).nullable(),
      fmApprovedAssembly: bool,
      windRatingClass: num.describe("FM Approvals wind uplift class, e.g. 90 for Class 1-90"),
      hailRating: z.enum(["VSH", "SH", "MH", "none"]).nullable(),
      designSnowLoad_psf: num,
      combustibleInsulation: bool,
      pitch_deg: num.describe("Roof slope"),
      solarPanels: bool,
      solarFmApproved: bool.describe("Roof-mounted PV modules and mounting are FM Approved for the roof assembly"),
    }),
    concealedSpaces: z.object({
      combustible: bool,
      sprinklered: bool,
    }),
  }),
  areas: z.array(Area),
  fireWalls: z.array(FireWall),
  waterSupply: z.object({
    staticPressure_psi: num.describe("Pressure with no water flowing (from the flow test)"),
    availableFlow_gpm: num.describe("Flow available at the residual pressure below"),
    residualPressure_psi: num,
    requiredSystemPressure_psi: num.describe("Hydraulically calculated pressure the most demanding system needs"),
    duration_min: num,
    firePumpPresent: bool,
    firePumpFmApproved: bool,
    firePumpRatedFlow_gpm: num,
    firePumpRatedPressure_psi: num,
    tankCapacity_gal: num.describe("Usable water in a suction or gravity tank, if the supply relies on one"),
  }),
  systems: z.object({
    controlValvesSupervised: bool,
    waterflowAlarm: bool,
    centralStationMonitoring: bool,
    sprinklerSeismicBracing: bool,
    flexibleCouplings: bool,
    smokeVentsPresent: bool,
    smokeVentsAutomatic: bool,
    smokeVentOperatingTemp_F: num,
    extinguisherMaxTravel_ft: num,
    draftCurtains: bool,
  }),
  criticalEquipment: z.object({
    lowestElevation_ft: num.describe("Elevation of the lowest critical equipment (switchgear, pumps, generators)"),
  }),
  transformers: z.array(Transformer),
});
export type BuildingModel = z.infer<typeof BuildingModel>;

/** An empty model with every value unknown — the starting point for importers. */
export function emptyModel(name = "Untitled building"): BuildingModel {
  return {
    name,
    site: {
      designWindSpeed_mph: null,
      windExposure: null,
      groundSnowLoad_psf: null,
      hailZone: null,
      earthquakeZone: null,
      floodZone: null,
      designFloodElevation_ft: null,
    },
    construction: {
      stories: null,
      roofHeight_ft: null,
      exteriorWalls: { material: null, combustibleInsulation: null, fmApproved: null },
      roof: {
        deckType: null,
        fmApprovedAssembly: null,
        windRatingClass: null,
        hailRating: null,
        designSnowLoad_psf: null,
        combustibleInsulation: null,
        pitch_deg: null,
        solarPanels: null,
        solarFmApproved: null,
      },
      concealedSpaces: { combustible: null, sprinklered: null },
    },
    areas: [],
    fireWalls: [],
    waterSupply: {
      staticPressure_psi: null,
      availableFlow_gpm: null,
      residualPressure_psi: null,
      requiredSystemPressure_psi: null,
      duration_min: null,
      firePumpPresent: null,
      firePumpFmApproved: null,
      firePumpRatedFlow_gpm: null,
      firePumpRatedPressure_psi: null,
      tankCapacity_gal: null,
    },
    systems: {
      controlValvesSupervised: null,
      waterflowAlarm: null,
      centralStationMonitoring: null,
      sprinklerSeismicBracing: null,
      flexibleCouplings: null,
      smokeVentsPresent: null,
      smokeVentsAutomatic: null,
      smokeVentOperatingTemp_F: null,
      extinguisherMaxTravel_ft: null,
      draftCurtains: null,
    },
    criticalEquipment: { lowestElevation_ft: null },
    transformers: [],
  };
}

export function emptyArea(id: string, name: string): Area {
  return {
    id,
    name,
    occupancy: null,
    hazardCategory: null,
    floorArea_ft2: null,
    width_ft: null,
    length_ft: null,
    ceilingHeight_ft: null,
    sprinklered: null,
    sprinkler: null,
    storage: null,
    ignitableLiquids: null,
    smokeDetection: null,
    plan: null,
    ceilingSlope_deg: null,
    obstructions: null,
    lithiumIon: null,
    lithiumIonCutoffRating_hr: null,
    footprint: null,
    existingSprinklers: null,
    proposedSprinklers: null,
    proposedPipes: null,
  };
}

/**
 * Parse loosely-shaped JSON into a full model: missing keys become null so a
 * hand-written file only needs the facts it knows.
 */
export function normalizeModel(input: unknown): { model: BuildingModel; issues: string[] } {
  const base = emptyModel();
  const merged = deepMerge(base, input) as BuildingModel;
  if (Array.isArray(merged.areas)) {
    merged.areas = merged.areas.map((a, i) =>
      deepMerge(emptyArea(String((a as Area)?.id ?? `area-${i + 1}`), String((a as Area)?.name ?? `Area ${i + 1}`)), a) as Area,
    );
    for (const a of merged.areas) {
      if (a.sprinkler) a.sprinkler = deepMerge(emptySprinkler(), a.sprinkler) as Sprinkler;
      if (a.storage) a.storage = deepMerge(emptyStorage(), a.storage) as Storage;
      if (a.ignitableLiquids)
        a.ignitableLiquids = deepMerge(
          { quantity_gal: null, cutoffRoom: null, cutoffRating_hr: null, spillContainment: null },
          a.ignitableLiquids,
        ) as Area["ignitableLiquids"];
    }
  }
  if (Array.isArray(merged.fireWalls)) {
    merged.fireWalls = merged.fireWalls.map((w, i) => ({
      id: w?.id ?? `fw-${i + 1}`,
      name: w?.name ?? `Fire wall ${i + 1}`,
      rating_hr: w?.rating_hr ?? null,
      separates: Array.isArray(w?.separates) ? w.separates : [],
      openings: Array.isArray(w?.openings)
        ? w.openings.map((o, j) => ({ id: o?.id ?? `${w?.id ?? i}-op-${j + 1}`, type: o?.type ?? "door", rating_hr: o?.rating_hr ?? null }))
        : [],
    }));
  }
  if (Array.isArray(merged.transformers)) {
    merged.transformers = merged.transformers.map((t, i) => ({
      id: t?.id ?? `tx-${i + 1}`,
      name: t?.name ?? `Transformer ${i + 1}`,
      fluid: t?.fluid ?? null,
      volume_gal: t?.volume_gal ?? null,
      distanceToBuilding_ft: t?.distanceToBuilding_ft ?? null,
      adjacentWall: t?.adjacentWall ?? null,
    }));
  }
  const parsed = BuildingModel.safeParse(merged);
  if (parsed.success) return { model: parsed.data, issues: [] };
  return {
    model: merged,
    issues: parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`),
  };
}

export function emptySprinkler(): Sprinkler {
  return {
    systemType: null,
    sprinklerType: null,
    kFactor: null,
    orientation: null,
    response: null,
    coverage: null,
    waterDeliveryTime_s: null,
    waterDeliveryBasis: null,
    temperatureRating_F: null,
    maxSpacing_ft: null,
    minSpacing_ft: null,
    maxCoveragePerSprinkler_ft2: null,
    designDensity_gpm_ft2: null,
    designArea_ft2: null,
    designSprinklerCount: null,
    designPressure_psi: null,
    calcFlow_gpm: null,
    calcPressure_psi: null,
    deflectorToTopOfStorage_ft: null,
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function deepMerge(base: unknown, over: unknown): unknown {
  if (over === undefined) return base;
  if (isPlainObject(base) && isPlainObject(over)) {
    const out: Record<string, unknown> = { ...base };
    for (const [k, v] of Object.entries(over)) out[k] = k in base ? deepMerge(base[k], v) : v;
    return out;
  }
  return over;
}
