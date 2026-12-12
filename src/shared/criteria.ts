/**
 * Numeric criteria the checks compare against, grouped by FM data sheet.
 *
 * IMPORTANT: FM Property Loss Prevention Data Sheets are revised often and are
 * published by FM (fm.com). These values are a simplified encoding of
 * published criteria and must be confirmed against the current edition of each
 * sheet before they are relied on for design or underwriting. Each block
 * records the edition it was taken from and whether it has been confirmed, and
 * the dashboard shows that status next to every finding.
 *
 * To update a value: edit it here, set `confirmed: true` and `edition` to the
 * edition you checked it against.
 */

export interface CriteriaSource {
  dataSheet: string;
  title: string;
  edition: string;
  /** True when the values were checked against the data sheet itself, not a summary. */
  confirmed: boolean;
  /** Date (YYYY-MM-DD) the values were last checked against that edition. */
  checked?: string;
  note?: string;
}

export const SOURCES = {
  "1-2": { dataSheet: "1-2", title: "Earthquakes", edition: "April 2018, interim revision January 2024", confirmed: true, checked: "2026-12-12", note: "Cited only for FM earthquake zones and building anchorage; no values are taken from it." },
  "1-10": {
    dataSheet: "1-10",
    title: "Smoke and Heat Venting in Sprinklered Buildings",
    edition: "January 2011",
    confirmed: true,
    checked: "2026-12-12",
    note: "Automatic vents: thermal element of at least 360°F (180°C) or manual operation kept closed, per DS 2-0 Fig. 2.5.2.1.3.2 (April 2025); DS 1-10 2.2 covers FM Approved vents where the AHJ requires them.",
  },
  "1-15": {
    dataSheet: "1-15",
    title: "Roof-Mounted Solar Photovoltaic Panels",
    edition: "July 2014, interim revision October 2025",
    confirmed: true,
    checked: "2026-12-12",
    note: "FM Approved PV and mounting (2.1.1) over an FM Approved Class 1 roof (2.1.2) checked; wind pressure design for the array is not modelled.",
  },
  "1-12": {
    dataSheet: "1-12",
    title: "Ceilings and Concealed Spaces",
    edition: "April 2020, interim revision April 2025",
    confirmed: true,
    checked: "2026-12-12",
    note: "Sprinklers in combustible concealed spaces (2.3.3, Figs. 2.2.2-1/2.2.2-2) checked; firestop intervals are not modelled.",
  },
  "1-23": { dataSheet: "1-23", title: "Protection of Openings in Fire Subdivisions", edition: "not confirmed", confirmed: false, note: "This data sheet was not in the uploaded set; values come from published summaries." },
  "1-28": {
    dataSheet: "1-28",
    title: "Wind Design",
    edition: "October 2015, interim revision October 2025",
    confirmed: true,
    checked: "2026-12-12",
    note: "Velocity pressure, importance factor 1.15 and component pressure coefficients by roof zone checked against Example 3.2.2 (110 mph, Exposure C, 30 ft: zones 1/2/3 = 75/120/150/210 psf rating).",
  },
  "1-29": { dataSheet: "1-29", title: "Roof Deck Securement and Above-Deck Roof Components", edition: "January 2016, interim revision July 2022", confirmed: true, checked: "2026-12-12", note: "Cited for perimeter and corner securement; the required ratings come from DS 1-28." },
  "1-34": {
    dataSheet: "1-34",
    title: "Hail Damage",
    edition: "March 2018, interim revision October 2025",
    confirmed: true,
    checked: "2026-12-12",
    note: "Roof cover ratings by hail zone (VSH in very-severe, SH or better in severe, MH or better in moderate) checked.",
  },
  "1-40": {
    dataSheet: "1-40",
    title: "Flood",
    edition: "October 2016, interim revision October 2025",
    confirmed: true,
    checked: "2026-12-12",
    note: "Critical equipment at the 500-year flood elevation plus 1 ft freeboard, 2 ft recommended (2.2.4.1), checked.",
  },
  "1-54": {
    dataSheet: "1-54",
    title: "Roof Loads and Drainage",
    edition: "April 2021, interim revision October 2024",
    confirmed: true,
    checked: "2026-12-12",
    note: "Flat-roof snow load 0.7·Ce·Ct·Is·pg with Ct 1.1 and the 20 psf minimum checked.",
  },
  "1-57": {
    dataSheet: "1-57",
    title: "Plastics in Construction",
    edition: "January 2023, interim revision April 2025",
    confirmed: true,
    checked: "2026-12-12",
    note: "FM Approved Class 1 wall (4880/4881) and roof assemblies for combustible insulation (2.2.1) checked.",
  },
  "2-0": {
    dataSheet: "2-0",
    title: "Installation Guidelines for Automatic Sprinklers",
    edition: "October 2021, interim revision April 2025",
    confirmed: true,
    checked: "2026-12-12",
    note: "Spacing tables 2.5.2.1.1 / 2.5.4.1.1, obstruction rules 2.5.2.5 / 2.5.4.5 (Table 2.5.4.5.4.1), wall distances and temperature ratings (Table 2.5.1.1) checked against this edition. The April 2025 revision changed ceiling-pocket guidance (not checked here) and wording only.",
  },
  "2-8": {
    dataSheet: "2-8",
    title: "Earthquake Protection for Water-Based Fire Protection Systems",
    edition: "October 2017, interim revision April 2025",
    confirmed: true,
    checked: "2026-12-12",
    note: "Sway bracing and flexible couplings in FM 50- to 500-year zones (2.2.1) checked; brace sizing (G factors 1.0/0.7/0.4/0.4) is not calculated.",
  },
  "2-81": { dataSheet: "2-81", title: "Fire Safety Inspections and Sprinkler System Maintenance", edition: "not confirmed", confirmed: false, note: "This data sheet was not in the uploaded set; values come from published summaries." },
  "3-2": {
    dataSheet: "3-2",
    title: "Water Tanks for Fire Protection",
    edition: "October 2015, interim revision July 2022",
    confirmed: true,
    checked: "2026-12-12",
    note: "Tank capacity for the demand over the full duration, low-water alarm to a constantly attended location (2.2.2.9) and freeze protection to 42°F (2.2.6) checked; only capacity is modelled.",
  },
  "3-7": { dataSheet: "3-7", title: "Fire Protection Pumps", edition: "not confirmed", confirmed: false, note: "This data sheet was not in the uploaded set; values come from published summaries." },
  "3-26": {
    dataSheet: "3-26",
    title: "Fire Protection for Nonstorage Occupancies",
    edition: "April 2019, interim revision April 2025",
    confirmed: true,
    checked: "2026-12-12",
    note: "Table 2.3.1.10 design densities and areas (with the K11.2EC / K14.0EC reduction of note 2 and K14.0 or larger above 60 ft), 7 psi minimum at the remote sprinkler, hose allowances (250/250/500 gpm), 60-minute duration, incidental and low-piled storage (Table 2.3.3.1, and the DS 8-9 solid-pile tables under 30 ft) and sprinkler selection checked against this edition.",
  },
  "4-5": {
    dataSheet: "4-5",
    title: "Portable Extinguishers",
    edition: "April 2012",
    confirmed: true,
    checked: "2026-12-12",
    note: "75 ft maximum travel distance to an extinguisher checked.",
  },
  "5-4": {
    dataSheet: "5-4",
    title: "Transformers",
    edition: "July 2019, interim revision October 2025",
    confirmed: true,
    checked: "2026-12-12",
    note: "Table 2.3.1.1.1-1 separation distances (mineral oil by volume tier, less-flammable fluid up to and above 10,000 gal, FM Approved transformers 3 ft) checked against the page image.",
  },
  "5-32": {
    dataSheet: "5-32",
    title: "Data Centers and Related Facilities",
    edition: "January 2026",
    confirmed: true,
    checked: "2026-12-12",
    note: "Dedicated preaction or wet sprinklers (2.4.3.2.1) and FM Approved very early warning smoke detection (2.4.2.1.2) checked.",
  },
  "5-33": {
    dataSheet: "5-33",
    title: "Lithium-Ion Battery Energy Storage Systems",
    edition: "January 2017, interim revision April 2025",
    confirmed: true,
    checked: "2026-12-12",
    note: "2-hour cutoff, smoke detection, 0.30 gpm/ft² over the whole room and 250 gpm hose checked.",
  },
  "5-40": {
    dataSheet: "5-40",
    title: "Fire Alarm Systems",
    edition: "September 2007",
    confirmed: true,
    checked: "2026-12-12",
    note: "Fire alarm and waterflow signals monitored by an FM Approved central station or constantly attended location (2.2.2) checked.",
  },
  "7-29": {
    dataSheet: "7-29",
    title: "Ignitable Liquid Storage in Portable Containers",
    edition: "October 2020, interim revision April 2025",
    confirmed: true,
    checked: "2026-12-12",
    note: "Table 2.2.1.1.B cutoff ratings by container type, size, flash point and water miscibility checked.",
  },
  "8-1": {
    dataSheet: "8-1",
    title: "Commodity Classification",
    edition: "April 2014, interim revision October 2025",
    confirmed: true,
    checked: "2026-12-12",
    note: "Three-step classification (2.2.1–2.2.9, Fig. 2.2.7, Table 2.2.8.3) and all 210 examples of Table 2.3 encoded in the Commodity tab. Lithium-ion batteries are referred to DS 7-112, which was not in the uploaded set.",
  },
  "8-9": {
    dataSheet: "8-9",
    title: "Storage of Class 1, 2, 3, 4 and Plastic Commodities",
    edition: "March 2010, interim revision July 2025",
    confirmed: true,
    checked: "2026-12-12",
    note: "Ceiling-level designs (Tables 2–11, 14a/14b; all 802 cells re-extracted from the July 2025 issue and unchanged), spacing (Table 1), 3 ft deflector clearance (2.2.6), hose demand and duration (Table 14), in-rack vertical increments (Fig. 15), in-rack design (Table 12, 7 psi, K8.0 above 30 gpm), ceiling design with in-rack sprinklers (Table 13, checked against the page image) and open-frame flue spaces (2.2.3.2) checked against this edition.",
  },
} satisfies Record<string, CriteriaSource>;

export type DataSheetId = keyof typeof SOURCES;

/** FM revises data sheets often; re-check a confirmed sheet for a newer edition after this long. */
export const REVIEW_AFTER_MONTHS = 12;

export type SourceStatus = "current" | "review-due" | "summary";

/** Whether a data sheet's values are confirmed and recently checked, due a re-check, or from summaries. */
export function sourceStatus(id: string, today = new Date()): SourceStatus {
  const s = (SOURCES as Record<string, CriteriaSource>)[id];
  if (!s?.confirmed) return "summary";
  if (!s.checked) return "review-due";
  const due = new Date(s.checked);
  due.setMonth(due.getMonth() + REVIEW_AFTER_MONTHS);
  return today > due ? "review-due" : "current";
}

/** DS 3-26 (interim revision April 2025) 2.3.1.12–2.3.1.13: hose stream allowance and water supply duration. */
export const NONSTORAGE_DEMAND = {
  "HC-1": { hose_gpm: 250, duration_min: 60 },
  "HC-2": { hose_gpm: 250, duration_min: 60 },
  "HC-3": { hose_gpm: 500, duration_min: 60 },
} as const;

/**
 * DS 3-26 (April 2019, interim revision April 2025) Table 2.3.1.10 (Table 2 in the 2019 issue): sprinkler design demand (density gpm/ft² over
 * area ft²) by hazard category, ceiling height and wet or dry system.
 * Preaction (non- or double-interlocked) counts as dry (2.3.1.7).
 */
const TABLE_3_26: Record<"HC-1" | "HC-2" | "HC-3", { upTo_ft: number; wet: [number, number]; dry: [number, number] | null }[]> = {
  "HC-1": [
    { upTo_ft: 30, wet: [0.1, 1500], dry: [0.1, 1500] },
    { upTo_ft: 45, wet: [0.2, 2500], dry: [0.2, 3500] },
    { upTo_ft: 60, wet: [0.2, 2500], dry: [0.2, 3500] },
    { upTo_ft: 100, wet: [0.6, 1200], dry: null },
  ],
  "HC-2": [
    { upTo_ft: 30, wet: [0.2, 2500], dry: [0.2, 3500] },
    { upTo_ft: 45, wet: [0.2, 2500], dry: [0.2, 3500] },
    { upTo_ft: 60, wet: [0.2, 2500], dry: [0.2, 3500] },
    { upTo_ft: 100, wet: [0.6, 1200], dry: null },
  ],
  "HC-3": [
    { upTo_ft: 30, wet: [0.3, 2500], dry: [0.3, 3500] },
    { upTo_ft: 45, wet: [0.3, 3600], dry: [0.3, 4600] },
    { upTo_ft: 60, wet: [0.5, 3000], dry: [0.5, 4000] },
    { upTo_ft: 100, wet: [0.6, 1200], dry: null },
  ],
};

/**
 * Design density and area from DS 3-26 Table 2, or null where the table gives
 * no design (dry systems over 60 ft, ceilings over 100 ft). An unknown ceiling
 * height uses the up-to-30-ft column.
 */
/**
 * DS 3-26 Table 2.3.1.10 note 2: for HC-2 and HC-3 with ceilings up to 30 ft, wet
 * systems with K11.2EC or K14.0EC upright 160°F sprinklers may use a reduced design.
 */
export const EC_REDUCTION = {
  "11.2": { density_gpm_ft2: 0.3, area_ft2: 1500, minSprinklers: 6 },
  "14": { density_gpm_ft2: 0.3, area_ft2: 1000, minSprinklers: 4 },
} as const;

type EcSprinkler = { kFactor?: number | null; coverage?: string | null; orientation?: string | null };

export function nonstorageDesign(
  hazard: "HC-1" | "HC-2" | "HC-3",
  ceiling_ft: number | null,
  system: "wet" | "dry" | "preaction" | null,
  sprinkler?: EcSprinkler | null,
): { density_gpm_ft2: number; area_ft2: number; minSprinklers?: number; basis?: string } | null {
  if (sprinkler && hazard !== "HC-1" && (ceiling_ft ?? 0) <= 30 && (system ?? "wet") === "wet" && sprinkler.coverage === "extended" && sprinkler.orientation === "upright") {
    const k = sprinkler.kFactor;
    const r = k != null && Math.abs(k - 11.2) < 0.05 ? EC_REDUCTION["11.2"] : k != null && Math.abs(k - 14) < 0.05 ? EC_REDUCTION["14"] : null;
    if (r) return { ...r, basis: `Table 2.3.1.10 note 2 (K${k}EC upright)` };
  }
  return nonstorageTableDesign(hazard, ceiling_ft, system);
}

function nonstorageTableDesign(hazard: "HC-1" | "HC-2" | "HC-3", ceiling_ft: number | null, system: "wet" | "dry" | "preaction" | null) {
  const row = TABLE_3_26[hazard].find((r) => (ceiling_ft ?? 0) <= r.upTo_ft);
  const d = row ? (system && system !== "wet" ? row.dry : row.wet) : null;
  return d ? { density_gpm_ft2: d[0], area_ft2: d[1] } : null;
}

/**
 * DS 2-0 (Oct 2021, interim rev. Jul 2023): spacing of ceiling-level sprinklers
 * under unobstructed ceilings. Standard-spray = standard-coverage pendent/upright
 * nonstorage sprinklers, K5.6 and up (Tables 2.5.2.3.1.1(a)–(c)); storage
 * sprinklers, control-mode and ESFR, K11.2–K33.6 (Table 2.5.4.3.1.1).
 * Extended-coverage sprinklers have their own, wider limits and aren't modelled.
 * Rows: ceiling height up to (ft) → min / max linear spacing (ft), max area per sprinkler (ft²).
 */
type SpacingRow = { upTo_ft: number; min_ft: number; max_ft: number; maxArea_ft2: number };
const NONSTORAGE_SPACING: Record<"HC-1" | "HC-2" | "HC-3", SpacingRow[]> = {
  "HC-1": [
    { upTo_ft: 30, min_ft: 7, max_ft: 15, maxArea_ft2: 225 },
    { upTo_ft: 60, min_ft: 7, max_ft: 15, maxArea_ft2: 130 },
    { upTo_ft: Infinity, min_ft: 8, max_ft: 12, maxArea_ft2: 120 },
  ],
  "HC-2": [
    { upTo_ft: 60, min_ft: 7, max_ft: 15, maxArea_ft2: 130 },
    { upTo_ft: Infinity, min_ft: 8, max_ft: 10, maxArea_ft2: 100 },
  ],
  "HC-3": [
    { upTo_ft: 30, min_ft: 7, max_ft: 12, maxArea_ft2: 100 },
    { upTo_ft: 45, min_ft: 7, max_ft: 10, maxArea_ft2: 100 },
    { upTo_ft: Infinity, min_ft: 8, max_ft: 10, maxArea_ft2: 100 },
  ],
};
const STORAGE_SPACING: SpacingRow[] = [
  { upTo_ft: 30, min_ft: 8, max_ft: 12, maxArea_ft2: 100 },
  { upTo_ft: Infinity, min_ft: 8, max_ft: 10, maxArea_ft2: 100 },
];

/** DS 2-0 spacing limits for a sprinkler type, hazard category and ceiling height (unknown height: the lowest band). */
export function sprinklerSpacing(type: "standard-spray" | "esfr" | "control-mode-storage", hazard: "HC-1" | "HC-2" | "HC-3", ceiling_ft: number | null) {
  const rows = type === "standard-spray" ? NONSTORAGE_SPACING[hazard] : STORAGE_SPACING;
  const row = rows.find((r) => (ceiling_ft ?? 0) <= r.upTo_ft) ?? rows[rows.length - 1];
  return { minSpacing_ft: row.min_ft, maxSpacing_ft: row.max_ft, maxCoverage_ft2: row.maxArea_ft2 };
}

/**
 * DS 3-26 (interim revision April 2025) 2.3.2–2.3.4: incidental and low-piled storage.
 * Class 1–3 up to 10 ft high and plastics up to 6 ft high stay under DS 3-26;
 * higher storage goes to DS 8-9. DS 3-26 gives no limit for Class 4, so it is
 * held to the plastics limit (6 ft).
 */
export const CLASS_1_3 = new Set(["class-1-2", "class-3", "class-1-3"]);
export function lowPiledMaxHeight(commodity: string | null | undefined): number {
  return commodity && CLASS_1_3.has(commodity) ? 10 : 6;
}
/** Largest storage footprint treated as incidental (2.3.2.1 / 2.3.2.2), or null when it can't be incidental. */
export function incidentalMaxArea(commodity: string | null | undefined, hazard: string | null | undefined): number | null {
  if (!commodity) return null;
  if (CLASS_1_3.has(commodity)) return 200;
  if (commodity !== "class-4" && (hazard === "HC-2" || hazard === "HC-3")) return 64;
  return null;
}

/**
 * Maximum water delivery time for dry-pipe and similar systems.
 * DS 3-26 2.3.1.6.2: 60 s with the single most remote sprinkler, or 40 s with
 * the most remote four. DS 8-9 2.3.2.5: 40 s (four sprinklers, or two under
 * obstructed construction); 60 s only for a cut-off area with one sprinkler.
 */
export const DRY_DELIVERY_S = {
  nonstorage: { "1-sprinkler": 60, "2-sprinklers": 40, "4-sprinklers": 40 },
  storage: { "1-sprinkler": 60, "2-sprinklers": 40, "4-sprinklers": 40 },
} as const;

/**
 * DS 2-0 Figs. 2.5.2.3.2 / 2.5.4.3.2: distance from walls 4 in < DW < 50% of
 * the maximum spacing; from wall corners DC < 75% (corners up to 90°) or 71%
 * (corners over 90°) of the maximum spacing.
 */
export const WALL_DISTANCE = { min_ft: 4 / 12, maxFraction: 0.5, cornerFraction: 0.75, obtuseCornerFraction: 0.71 };

/** DS 8-9 (interim revision July 2025) storage limits. Ceiling-height limits come from the design tables (storage-tables.ts). */
export const STORAGE = {
  /** 2.2.6: between the top of storage and the ceiling-level sprinkler deflectors. */
  minDeflectorClearance_ft: 3,
};

/**
 * DS 1-28 (October 2015, interim revision October 2025) 3.2.1: qh =
 * 0.00256 Kz Kzt Kd Ke V² I with Kd = 0.85, Ke = Kzt = 1.0, I = 1.15 (2.1.12);
 * p = (GCp − GCpi) qh with GCpi = ±0.18 (enclosed); rating = 2.0 × p (2.1.13)
 * rounded up to the next 15 psf. GCp for low-slope roofs up to 60 ft (Table
 * 3.2.2a): zone 1 (field) −1.7, zone 1′ (interior of wide roofs) −0.9, zone 2
 * (perimeter) −2.3, zone 3 (corners) −3.2.
 */
export const WIND = {
  safetyFactor: 2,
  ratingClassStep: 15,
  minRatingClass: 60,
  kd: 0.85,
  importance: 1.15,
  gcpField: 1.7,
  gcpZones: { "1'": 0.9, "1": 1.7, "2": 2.3, "3": 3.2 },
  gcpi: 0.18,
};

/**
 * DS 1-34 (March 2018, interim revision October 2025) 2.2: roof cover hail
 * rating by hail hazard area — very severe: VSH; severe: VSH or SH; moderate:
 * VSH, SH or MH.
 */
/** DS 2-0 Fig. 2.5.2.1.3.2 (April 2025): automatic roof vents need thermal elements of at least 360°F (180°C). */
export const VENTS = { minThermalElement_F: 360 } as const;

export const HAIL_RATINGS = { "very-severe": ["VSH"], severe: ["VSH", "SH"], moderate: ["VSH", "SH", "MH"] } as const;

/**
 * DS 1-54 (April 2021, interim revision October 2024) 2.2.1.1: flat-roof snow
 * load pf = 0.7 Ce Ct Is pg with pg from the ASCE 7-22 Risk Category III map,
 * Is = 1.0, Ce not less than 1.0 and Ct not less than 1.1 (1.2 unheated, 1.3
 * kept below freezing). Low-slope minimum per ASCE 7: pg up to 20 psf, else 20 psf.
 */
export const SNOW = { flatRoofFactor: 0.7, exposure: 1.0, thermal: 1.1, importance: 1.0, minimumRoofSnow_psf: 20 };

/**
 * DS 1-40 (October 2016, interim revision October 2025) 2.2.4.1: buildings and
 * equipment above the 500-year (0.2% annual exceedance) flood elevation plus 1–2 ft
 * of freeboard. The lower end is the pass mark; the upper end is recommended.
 */
export const FLOOD = { freeboard_ft: 1, recommendedFreeboard_ft: 2 };

/** DS 1-23: minimum opening protection by fire wall rating (hours). */
export function requiredOpeningRating(wall_hr: number): number {
  if (wall_hr >= 3) return 3;
  if (wall_hr >= 2) return 1.5;
  return 0.75;
}

/**
 * DS 5-4 (July 2019, interim revision October 2025) Table 2.3.1.1.1-1: minimum
 * distance (ft) from an outdoor liquid-insulated transformer's containment to an
 * exposed main-building wall (option A of 2.3.1.1.1).
 */
export function transformerSeparation(
  fluid: "mineral-oil" | "less-flammable" | "fm-approved-transformer",
  volume_gal: number,
  wall: "2-hr-fire-rated" | "noncombustible" | "combustible",
): number {
  if (fluid === "fm-approved-transformer") return 3;
  if (fluid === "less-flammable") return (volume_gal <= 10000 ? [5, 5, 25] : [15, 15, 50])[wallIndex(wall)];
  const tier = volume_gal < 500 ? 0 : volume_gal <= 5000 ? 1 : 2;
  return [[5, 15, 25], [15, 25, 50], [25, 50, 100]][tier][wallIndex(wall)];
}
function wallIndex(w: "2-hr-fire-rated" | "noncombustible" | "combustible") {
  return w === "2-hr-fire-rated" ? 0 : w === "noncombustible" ? 1 : 2;
}

/**
 * DS 7-29 (October 2020, interim revision April 2025) Table 2.2.1.1.B: fire
 * rating (hours) of the wall between an inside cutoff room and the rest of the
 * building (wall B). 0 means noncombustible construction is enough, and the
 * liquid-container combination may also be kept in a general-purpose warehouse
 * protected to DS 7-29 (location 5). Very-high-flash-point liquids in 40 gal or
 * larger containers and SG > 1 liquids are also noncombustible-only; they are
 * not distinguished here, so the result is on the safe side.
 */
export function ignitableCutoffRating(
  container: "metal" | "plastic-glass" | "fm-approved-composite-ibc",
  size_gal: number,
  flashPointAbove200F: boolean | null,
  waterMiscible: boolean | null,
): { hours: number; warehouseOk: boolean; basis: string } | null {
  const r = (hours: number, basis: string) => ({ hours, warehouseOk: hours === 0 && container !== "fm-approved-composite-ibc", basis });
  if (container === "metal") return size_gal <= 6.5 ? r(0, "metal containers ≤ 6.5 gal") : r(1, "metal containers > 6.5 gal");
  if (container === "fm-approved-composite-ibc") return r(0, "FM Approved composite IBCs (flash point ≥ 100°F)");
  if (flashPointAbove200F == null || waterMiscible == null) return null;
  if (waterMiscible) return size_gal <= 1 ? r(0, "water-miscible, ≤ 1 gal") : size_gal <= 60 ? r(1, "water-miscible, > 1 gal to 60 gal") : r(2, "water-miscible, > 60 gal");
  if (flashPointAbove200F) return size_gal <= 6.5 ? r(0, "flash point ≥ 200°F, ≤ 6.5 gal") : r(2, "flash point ≥ 200°F, > 6.5 gal");
  return size_gal <= 5 / 128 ? r(0, "flash point < 200°F, ≤ 5 oz") : r(2, "flash point < 200°F, > 5 oz plastic or glass");
}

/** DS 4-5: maximum travel distance to a Class A extinguisher. */
export const EXTINGUISHER_MAX_TRAVEL_FT = 75;

/** Minimum hazard category FM practice usually assigns by occupancy (sanity check only). */
export const MIN_HAZARD_BY_OCCUPANCY: Partial<Record<string, "HC-1" | "HC-2" | "HC-3">> = {
  manufacturing: "HC-2",
  warehouse: "HC-2",
  "ignitable-liquid-storage": "HC-3",
};

/**
 * Assumptions for the simplified hydraulic calculation (hydraulics.ts).
 * Pipe sizes come from common practice; real systems need a full calculation.
 */
export const HYDRAULICS = {
  /** Minimum pressure at the end sprinkler of a density/area design (DS 2-0 / 3-26). */
  minEndPressure_psi: 7,
  /** Hazen-Williams C: wet steel pipe and dry/preaction systems. */
  cWet: 120,
  cDry: 100,
  /** Multiplier on pipe length for fittings on branch lines and cross mains. */
  fittingFactor: 1.2,
  /** Equivalent length of feed main from supply connection to the cross main, incl. fittings. */
  feedMainLength_ft: 150,
  /** Alarm/check valve and backflow preventer losses. */
  valveAllowance_psi: 10,
  /** Velocity limits used to size assumed pipe (ft/s). */
  maxVelocityBranch_fps: 20,
  maxVelocityMain_fps: 15,
};

/**
 * DS 2-0 (Oct 2021, interim rev. Jul 2023): obstructions to ceiling sprinkler discharge.
 * - Ceiling structural members (beams) less than 70% open: sprinklers on either
 *   side, more than 12 in from the member's centreline (Fig. 2.5.2.5.2.1(b) / 2.5.4.5.2.1(b)).
 * - Nonstorage sprinklers: objects below them up to 4 ft wide are not
 *   obstructions (2.5.2.5.4.1); wider ones get supplemental sprinklers under
 *   them (2.5.2.5.5).
 * - Storage sprinklers (Table 2.5.4.5.4.1): objects up to 6 in wide need 6 in
 *   horizontal clearance, up to 24 in wide 12 in; wider ones get sprinklers
 *   under them (2.5.4.5.5). Spacing may run 1 ft over the maximum to clear an
 *   object (2.5.4.5.4.3).
 */
export const OBSTRUCTION = {
  beamCentrelineClearance_ft: 1,
  nonstorageWide_ft: 4,
  storageWide_ft: 2,
  storageSmall_ft: 0.5,
  storageSmallClearance_ft: 0.5,
  storageClearance_ft: 1,
  storageSpacingExtension_ft: 1,
};

/** How a sprinkler must keep clear of an obstruction of a given kind and width (least dimension, ft). */
export function obstructionRule(kind: string, width_ft: number, storageSprinkler: boolean): { clearance_ft: number; under: boolean } {
  if (kind === "beam") return { clearance_ft: Math.max(0.1, OBSTRUCTION.beamCentrelineClearance_ft - width_ft / 2), under: false };
  if (!storageSprinkler) return width_ft > OBSTRUCTION.nonstorageWide_ft ? { clearance_ft: 0, under: true } : { clearance_ft: 0, under: false };
  if (width_ft > OBSTRUCTION.storageWide_ft) return { clearance_ft: 0, under: true };
  return { clearance_ft: width_ft <= OBSTRUCTION.storageSmall_ft ? OBSTRUCTION.storageSmallClearance_ft : OBSTRUCTION.storageClearance_ft, under: false };
}

/** Ceiling slope limits: ESFR on ceilings up to 2 in 12; spacing measured along the slope. */
export const SLOPE = { esfrMax_deg: (Math.atan(2 / 12) * 180) / Math.PI };

/**
 * DS 8-9 (interim revision July 2025) Fig. 15: recommended vertical increments between in-rack
 * sprinkler levels, by the highest commodity hazard (racks without solid shelves
 * or open-top containers). Unknown commodity → 10 ft.
 */
export const IN_RACK = { maxVerticalSpacing_ft: 10 };
const IN_RACK_INCREMENT_FT: Record<string, number> = {
  "class-1-2": 25,
  "class-3": 20,
  "class-1-3": 20,
  "class-4": 20,
  "cartoned-unexpanded-plastic": 15,
  "cartoned-expanded-plastic": 10,
  "uncartoned-unexpanded-plastic": 10,
  "uncartoned-expanded-plastic": 10,
  "uncartoned-plastic": 10,
};
export function inRackMaxIncrement(commodity: string | null | undefined): number {
  return (commodity && IN_RACK_INCREMENT_FT[commodity]) || IN_RACK.maxVerticalSpacing_ft;
}

/** DS 8-9 2.2.3.2.1.1–2.2.3.2.1.3: rack type from depth (with aisles of at least 4 ft). */
export function rackTypeFromDepth(depth_ft: number): "single-row" | "double-row" | "multiple-row" {
  return depth_ft <= 6 ? "single-row" : depth_ft <= 12 ? "double-row" : "multiple-row";
}

/**
 * DS 8-9 2.2.3.2.2.2 / 2.2.3.2.3.2 / 2.2.3.2.4.2: whether the flue spaces are adequate
 * for the rack to be treated as open-frame. Returns the clause met, or null.
 */
export function fluesAdequate(
  rackType: "single-row" | "double-row" | "multiple-row",
  f: { transverse_in: number; spacing_ft: number; longitudinal_in: number | null; aligned: boolean; depth_ft: number | null },
): string | null {
  const t = f.transverse_in;
  const s = f.spacing_ft;
  const l = f.longitudinal_in ?? 0;
  if (rackType === "single-row") {
    if (f.aligned && t >= 3 && s <= 4.5) return "2.2.3.2.2.2 A: 3 in flues every 4½ ft";
    if (f.aligned && t >= 6 && s <= 9) return "2.2.3.2.2.2 B: 6 in flues every 9 ft";
    if (!f.aligned && t >= 6 && s <= 4.5) return "2.2.3.2.2.2 C: 6 in aligned flues every 4½ ft";
    return null;
  }
  if (rackType === "double-row") {
    if (f.aligned && l >= 3 && t >= 3 && s <= 4.5) return "2.2.3.2.3.2 A: 3 in flues every 4½ ft";
    if (f.aligned && l >= 3 && t >= 6 && s <= 9) return "2.2.3.2.3.2 B: 6 in flues every 9 ft";
    if (f.aligned && l < 3 && t >= 6 && s <= 5) return "2.2.3.2.3.2 C: 6 in flues every 5 ft";
    if (!f.aligned && l >= 3 && t >= 6 && s <= 4.5) return "2.2.3.2.3.2 D: 6 in aligned flues every 4½ ft";
    return null;
  }
  if (f.aligned && l >= 6 && t >= 6 && s <= 5) return "2.2.3.2.4.2 A: 6 in flues every 5 ft both ways";
  if (f.depth_ft !== null && f.depth_ft <= 20 && t >= 6 && s <= 5) return "2.2.3.2.4.2 B: ≤ 20 ft deep, 6 in transverse flues every 5 ft";
  return null;
}

/** DS 8-9 2.2.3.2.1.4–2.2.3.2.1.6: shelving that still counts as open-frame. */
export const OPEN_FRAME = { minShelfOpen_pct: 70, maxSolidShelf_ft2: 20, inRackSolidShelf_ft2: 64 } as const;

type IrasGroup = "class-1-3" | "class-4-cartoned" | "uncartoned";
function irasGroup(c: string): IrasGroup {
  if (c === "class-1-2" || c === "class-3" || c === "class-1-3") return "class-1-3";
  if (c.startsWith("uncartoned")) return "uncartoned";
  return "class-4-cartoned";
}

/**
 * DS 8-9 Table 12: in-rack design for storage up to 10 ft above the top in-rack level.
 * Minimum 7 psi at the remote in-rack sprinkler (2.3.4.8.1.3); K8.0 or larger above 30 gpm (2.3.4.3.3).
 */
export function inRackDemand(commodity: string, levels: number): { sprinklers: number; perLevel: number | null; flow_gpm: number; minPressure_psi: number } {
  const low = irasGroup(commodity) === "class-1-3";
  const multi = levels >= 2;
  return {
    sprinklers: low ? (multi ? 10 : 6) : multi ? 14 : 8,
    perLevel: multi ? (low ? 5 : 7) : null,
    flow_gpm: low ? 22 : 30,
    minPressure_psi: 7,
  };
}
export const IN_RACK_DESIGN = { maxStorageAboveTop_ft: 10, minK_above30gpm: 8, temperature_F: 160, response: "quick" } as const;

/** DS 8-9 Table 13 rows: [max clearance top of storage to ceiling, protection table, ceiling height to use]. */
const TABLE13: Record<IrasGroup, Record<"EO" | "E", Record<5 | 10, [number, string, number][]>>> = {
  "class-1-3": {
    EO: { 5: [[5, "7", 10], [20, "7", 20]], 10: [[20, "7", 20]] },
    E: { 5: [[10, "7", 10], [20, "7", 20]], 10: [[20, "7", 20]] },
  },
  "class-4-cartoned": {
    EO: { 5: [[5, "8", 10], [20, "8", 15]], 10: [[15, "8", 15], [20, "8", 20]] },
    E: { 5: [[10, "8", 10], [20, "8", 15]], 10: [[20, "8", 15]] },
  },
  uncartoned: {
    EO: { 5: [[5, "8", 10], [20, "8", 15]], 10: [[5, "8", 15], [15, "10", 15], [20, "10", 20]] },
    E: { 5: [[5, "8", 10], [20, "8", 15]], 10: [[5, "8", 15], [10, "8", 20], [15, "10", 15], [20, "10", 20]] },
  },
};

/**
 * DS 8-9 Table 13: the protection table and ceiling height to use for the ceiling sprinklers
 * when racks have in-rack sprinklers. Null when storage above the top level exceeds 10 ft or
 * the clearance exceeds 20 ft (then see 2.3.3.7.3).
 */
export function inRackCeilingBasis(commodity: string, arrangement: "EO" | "E", storageAboveTop_ft: number, clearance_ft: number): { table: string; ceiling_ft: number } | null {
  if (storageAboveTop_ft > 10 + 1e-9 || clearance_ft > 20 + 1e-9) return null;
  const rows = TABLE13[irasGroup(commodity)][arrangement][storageAboveTop_ft <= 5 + 1e-9 ? 5 : 10];
  const r = rows.find(([c]) => clearance_ft <= c + 1e-9);
  return r ? { table: r[1], ceiling_ft: r[2] } : null;
}

/** DS 8-9 (interim revision July 2025) Table 14: hose demand and duration by number of sprinklers in the ceiling design. */
export function storageHoseDuration(sprinklers: number, extendedCoverage = false): { hose_gpm: number; duration_min: number } {
  const [a, b] = extendedCoverage ? [6, 9] : [12, 19];
  if (sprinklers <= a) return { hose_gpm: 250, duration_min: 60 };
  if (sprinklers <= b) return { hose_gpm: 500, duration_min: 90 };
  return { hose_gpm: 500, duration_min: 120 };
}

/**
 * DS 5-33 (January 2017, interim revision April 2025): indoor lithium-ion
 * battery energy storage. 2.3.4.2: 2-hr cutoff room; 2.4.1: 0.3 gpm/ft² over
 * the whole room plus 250 gpm hose; 2.4.2: 45 min per adjacent rack; 2.4.3:
 * smoke detection.
 */
export const LITHIUM_ION = { essCutoff_hr: 2, essDensity_gpm_ft2: 0.3, essHose_gpm: 250, minutesPerRack: 45 };

/** DS 3-7: a fire pump should meet the demand within 150% of its rated flow. */
export const FIRE_PUMP = { maxDemandOverRated: 1.5, pressureAt150: 0.65 };
