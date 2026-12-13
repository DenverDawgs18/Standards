/**
 * DS 8-9 (interim revision July 2025) ceiling-level storage sprinkler designs: Tables 2–11
 * (wet and dry, by commodity, arrangement and maximum ceiling height) and
 * Tables 14a/14b (dry systems over 30 ft). Data: ./data/ds8-9-tables.json,
 * extracted from the data sheet by scripts/extract-ds8-9.py.
 *
 * A design listed for a higher ceiling height may also be used
 * (DS 8-9 2.3.3.7.1), so every row at or above the actual ceiling counts.
 */
import { incidentalMaxArea, inRackCeilingBasis, lowPiledMaxHeight } from "./criteria";
import data from "./data/ds8-9-tables.json";
import type { Area, Sprinkler, Storage } from "./model";

export type Commodity = NonNullable<Storage["commodity"]>;
type Cell = [string, string, string, number, number, number, ...string[]];

export interface StorageOption {
  table: string;
  /** Ceiling-height row the option comes from. */
  rowCeiling_ft: number;
  system: "wet" | "dry";
  orientation: "pendent" | "upright";
  response: "quick" | "standard";
  k: number;
  extendedCoverage: boolean;
  sprinklers: number;
  psi: number;
  /** Green cell: 250 gpm hose and 60 min duration. Otherwise Table 14 by number of sprinklers. */
  hose250: boolean;
  hose_gpm: number;
  duration_min: number;
  note?: string;
  /** Tables 14a/14b only. */
  minAisle_ft?: number;
  maxWaterDelivery_s?: number;
}

/** Legacy values map to the worse class they covered. */
export function tableCommodity(c: Commodity): Commodity {
  return c === "class-1-3" ? "class-3" : c === "uncartoned-plastic" ? "uncartoned-expanded-plastic" : c;
}

const isRack = (arr: Storage["arrangement"]) => arr === "rack";

export function storageTable(commodity: Commodity, arrangement: Storage["arrangement"]) {
  const c = tableCommodity(commodity);
  const arr = isRack(arrangement) ? "rack" : "solid-pile";
  return data.tables.find((t) => t.arrangement === arr && t.commodities.includes(c)) ?? null;
}

/** DS 8-9 Table 14 (also in criteria.ts): hose and duration by number of sprinklers in the ceiling design. */
function table14(n: number, ec: boolean) {
  const [a, b] = ec ? [6, 9] : [12, 19];
  if (n <= a) return { hose_gpm: 250, duration_min: 60 };
  if (n <= b) return { hose_gpm: 500, duration_min: 90 };
  return { hose_gpm: 500, duration_min: 120 };
}

const ORI: Record<string, ["pendent" | "upright", "quick" | "standard"]> = {
  pq: ["pendent", "quick"],
  ps: ["pendent", "standard"],
  uq: ["upright", "quick"],
  us: ["upright", "standard"],
};

/** Every ceiling-only option in the table for this commodity and arrangement, at any height. */
export function allStorageOptions(commodity: Commodity, arrangement: Storage["arrangement"]): StorageOption[] {
  const t = storageTable(commodity, arrangement);
  const out: StorageOption[] = [];
  if (t) {
    const notes = (t as { footnotes?: Record<string, string> }).footnotes ?? {};
    for (const row of t.rows)
      for (const c of row.cells as Cell[]) {
        const [system, or, k, n, psi, green, fn] = c;
        const ec = k.endsWith("EC");
        out.push({
          table: t.table,
          rowCeiling_ft: row.ceiling_ft,
          system: system as "wet" | "dry",
          orientation: ORI[or][0],
          response: ORI[or][1],
          k: parseFloat(k),
          extendedCoverage: ec,
          sprinklers: n,
          psi,
          hose250: !!green,
          ...(green ? { hose_gpm: 250, duration_min: 60 } : table14(n, ec)),
          ...(fn ? { note: notes[fn] } : {}),
        });
      }
  }
  const c = tableCommodity(commodity);
  for (const [id, t] of Object.entries(data.dryOver30) as [string, { commodities?: string[]; rows?: (string | number)[][] }][]) {
    if (!t.commodities?.includes(c) || !t.rows) continue;
    for (const [ceil, k, aisle, n, psi, delivery, hose, dur] of t.rows as [number, string, number, number, number, number, number, number][])
      out.push({
        table: id,
        rowCeiling_ft: ceil,
        system: "dry",
        orientation: "upright",
        response: "standard",
        k: parseFloat(k),
        extendedCoverage: false,
        sprinklers: n,
        psi,
        hose250: false,
        hose_gpm: hose,
        duration_min: dur,
        minAisle_ft: aisle,
        maxWaterDelivery_s: delivery,
      });
  }
  return out;
}

/** Highest ceiling with any ceiling-only option for this system. */
export function maxTableCeiling(commodity: Commodity, arrangement: Storage["arrangement"], system: "wet" | "dry"): number | null {
  const hs = allStorageOptions(commodity, arrangement).filter((o) => o.system === system).map((o) => o.rowCeiling_ft);
  return hs.length ? Math.max(...hs) : null;
}

/** Flow at the design sprinklers (gpm) — used to rank options. */
export const optionFlow = (o: StorageOption) => o.sprinklers * o.k * Math.sqrt(o.psi);

export function describeOption(o: StorageOption) {
  return `${o.sprinklers} × K${o.k}${o.extendedCoverage ? "EC" : ""} ${o.orientation} ${o.response === "quick" ? "QR" : "SR"} @ ${o.psi} psi (${o.table.startsWith("3-26") ? "DS 3-26 Table 2.3.3.1" : `DS 8-9 Table ${o.table}`}, ${o.rowCeiling_ft} ft row)`;
}

/**
 * Acceptable ceiling-only designs for an area: rows at or above its ceiling,
 * for its system (preaction counts as dry), filtered by K-factor, orientation
 * and response where those are known. Sorted by flow, lowest first.
 */
export function storageOptions(
  commodity: Commodity,
  arrangement: Storage["arrangement"],
  ceiling_ft: number,
  sprinkler: Partial<Pick<Sprinkler, "systemType" | "kFactor" | "orientation" | "response" | "coverage">> = {},
): StorageOption[] {
  const system = sprinkler.systemType && sprinkler.systemType !== "wet" ? "dry" : "wet";
  return allStorageOptions(commodity, arrangement)
    .filter((o) => o.system === system && o.rowCeiling_ft >= ceiling_ft - 1e-9)
    .filter((o) => !sprinkler.coverage || o.extendedCoverage === (sprinkler.coverage === "extended"))
    .filter((o) => !(o.table === "14a" || o.table === "14b") || ceiling_ft > 30)
    .filter((o) => sprinkler.kFactor == null || Math.abs(o.k - sprinkler.kFactor) < 0.05)
    .filter((o) => !sprinkler.orientation || o.orientation === sprinkler.orientation)
    .filter((o) => !sprinkler.response || o.response === sprinkler.response)
    .sort((a, b) => optionFlow(a) - optionFlow(b) || a.rowCeiling_ft - b.rowCeiling_ft);
}

/** Ceiling-only options from one DS 8-9 rack table (7–11) at a given ceiling-height row or above. */
export function tableOptions(
  table: string,
  ceiling_ft: number,
  sprinkler: Partial<Pick<Sprinkler, "systemType" | "kFactor" | "orientation" | "response" | "coverage">> = {},
): StorageOption[] {
  const t = data.tables.find((x) => x.table === table);
  if (!t) return [];
  return storageOptions(t.commodities[t.commodities.length - 1] as Commodity, t.arrangement === "rack" ? "rack" : "solid-pile", ceiling_ft, sprinkler).filter((o) => o.table === table);
}

/**
 * DS 8-9 2.3.4.8.2 / Table 13: for racks with in-rack sprinklers, the table and ceiling height
 * the ceiling sprinklers are designed from. Null when it does not apply or data is missing.
 */
export function inRackBasis(a: Pick<Area, "storage" | "ceilingHeight_ft">): { table: string; ceiling_ft: number; clearance_ft: number } | null {
  const st = a.storage;
  if (!st || st.arrangement !== "rack" || !st.inRackSprinklers || !st.commodity || st.storageAboveTopInRack_ft == null || a.ceilingHeight_ft == null || st.height_ft == null) return null;
  const clearance = a.ceilingHeight_ft - st.height_ft;
  // 2.3.4.8.2.2: IRAS(E) heights apply with horizontal barriers or under solid shelves.
  const arr = st.shelving === "solid" ? "E" : st.inRackArrangement ?? "EO";
  const b = inRackCeilingBasis(tableCommodity(st.commodity), arr, st.storageAboveTopInRack_ft, clearance);
  return b ? { ...b, clearance_ft: clearance } : null;
}

/** The table option an area's design meets (most demanding one it satisfies is not needed: any one suffices). */
export function matchingOption(a: Area): StorageOption | null {
  const st = a.storage;
  const s = a.sprinkler;
  if (!st?.commodity || !s || a.ceilingHeight_ft == null || s.designSprinklerCount == null || s.designPressure_psi == null) return null;
  const basis = inRackBasis(a);
  return (
    (basis ? tableOptions(basis.table, basis.ceiling_ft, s) : storageOptions(st.commodity, st.arrangement, a.ceilingHeight_ft, s)).find(
      (o) => s.designSprinklerCount! >= o.sprinklers && s.designPressure_psi! >= o.psi - 1e-9,
    ) ?? null
  );
}

export const STORAGE_TABLE_SOURCE = data.source;

// ------------------------------------------------------------------ storage category


export type StorageCategory = "none" | "incidental" | "low-piled" | "ds8-9";

/**
 * Which data sheet governs an area's storage (DS 3-26 2.3.2–2.3.4):
 * - incidental: within the height and area limits, protected by the hazard category (Table 2.3.1.10)
 * - low-piled: within the height limit only, protected per DS 3-26 Table 2.3.3.1
 * - ds8-9: higher storage, or uncartoned expanded plastic (not in Table 2.3.3.1)
 * Unknown height counts as DS 8-9 so the storage checks ask for it.
 */
export function storageCategory(a: Pick<Area, "storage" | "hazardCategory">): StorageCategory {
  const st = a.storage;
  if (!st || !st.arrangement || st.arrangement === "none") return "none";
  if (st.height_ft == null || st.height_ft > lowPiledMaxHeight(st.commodity)) return "ds8-9";
  const maxIncidental = incidentalMaxArea(st.commodity, a.hazardCategory);
  if (maxIncidental != null && st.area_ft2 != null && st.area_ft2 <= maxIncidental) return "incidental";
  if (st.commodity && tableCommodity(st.commodity) === "uncartoned-expanded-plastic") return "ds8-9";
  return "low-piled";
}

// ------------------------------------------------------------------ DS 3-26 Table 2.3.3.1

/**
 * DS 3-26 (April 2019, interim revision April 2025) Table 2.3.3.1 (Table 3 in
 * the 2019 issue), low-piled storage: wet system, 160°F sprinklers, number of
 * sprinklers @ psi. "cep" = up to cartoned expanded plastic; "uup" = uncartoned
 * unexpanded plastic. Note 1: Class 1–3 up to 10 ft high use the CEP 30 ft row
 * whatever the ceiling height. Transcribed from page 9 and checked against the
 * page image (October 2024 changes: CEP SR K25.2 pendent, UUP SR K25.2 pendent
 * and upright, new UUP QR K25.2EC, SR K14.0, SR K19.6 and SR K25.2EC columns).
 */
const T3_COLS = {
  pendent: {
    quick: ["11.2", "14.0", "16.8", "22.4", "25.2", "25.2EC"],
    standard: ["11.2", "14.0", "19.6", "25.2", "25.2EC"],
  },
  upright: {
    quick: ["11.2", "14.0", "14.0EC", "16.8", "25.2EC"],
    standard: ["11.2", "16.8", "25.2"],
  },
} as const;
type T3Row = [number, ...(string | null)[]];
const T3: Record<"cep" | "uup", Record<"pendent" | "upright", { quick: T3Row[]; standard: T3Row[] }>> = {
  cep: {
    pendent: {
      quick: [
        [30, "25@7", "25@7", "25@7", "25@15", "25@15", "6@52"],
        [45, "25@16", "25@10", "25@7", "25@15", "25@15", "6@52"],
        [60, "25@16", "25@10", "25@7", "25@15", "25@15", "6@52"],
      ],
      standard: [[30, "25@7", "25@7", "25@16", "25@7", null]],
    },
    upright: {
      quick: [
        [30, "25@7", "25@7", "6@73", "25@7", "6@52"],
        [45, "25@16", "25@10", null, "25@7", "6@52"],
        [60, "25@16", "25@10", null, "25@7", "6@52"],
      ],
      standard: [[30, "25@7", "25@7", "25@7"]],
    },
  },
  uup: {
    pendent: {
      quick: [
        [30, "25@50", "10@62", "10@43", "14@24", "14@19", "12@38"],
        [45, null, "10@62", "10@43", "14@24", "14@19", null],
        [60, null, null, null, "10@50", "10@40", null],
      ],
      standard: [[30, "25@50", "25@32", "25@16", "25@10", "25@50"]],
    },
    upright: {
      quick: [
        [30, "25@50", "10@62", null, "10@43", "12@38"],
        [45, null, "10@62", null, "10@43", null],
      ],
      standard: [[30, "25@50", "25@22", "25@10"]],
    },
  },
};

/**
 * Acceptable low-piled designs, sorted by flow (lowest first): DS 3-26 Table
 * 2.3.3.1 (wet only) and, for ceilings under 30 ft, the DS 8-9 solid-pile
 * tables (2.3.3.1.1).
 */
export function lowPiledOptions(
  commodity: Commodity,
  ceiling_ft: number,
  sprinkler: Partial<Pick<Sprinkler, "systemType" | "kFactor" | "orientation" | "response" | "coverage">> = {},
): StorageOption[] {
  const solid = ceiling_ft < 30 ? storageOptions(commodity, "solid-pile", ceiling_ft, sprinkler) : [];
  return [...t3Options(commodity, ceiling_ft, sprinkler), ...solid].sort((a, b) => optionFlow(a) - optionFlow(b) || a.rowCeiling_ft - b.rowCeiling_ft);
}

function t3Options(
  commodity: Commodity,
  ceiling_ft: number,
  sprinkler: Partial<Pick<Sprinkler, "systemType" | "kFactor" | "orientation" | "response" | "coverage">>,
): StorageOption[] {
  if (sprinkler.systemType && sprinkler.systemType !== "wet") return [];
  const c = tableCommodity(commodity);
  if (c === "uncartoned-expanded-plastic") return [];
  const group = c === "uncartoned-unexpanded-plastic" ? "uup" : "cep";
  const classOneToThree = c === "class-1-2" || c === "class-3";
  const ceiling = classOneToThree ? 30 : ceiling_ft; // Note 1
  const out: StorageOption[] = [];
  for (const orientation of ["pendent", "upright"] as const)
    for (const response of ["quick", "standard"] as const) {
      const cols = T3_COLS[orientation][response];
      for (const [h, ...cells] of T3[group][orientation][response]) {
        if (h < ceiling - 1e-9) continue;
        cells.forEach((cell, i) => {
          if (!cell) return;
          const [n, psi] = cell.split("@").map(Number);
          const k = cols[i];
          out.push({
            table: "3-26 T2.3.3.1",
            rowCeiling_ft: h,
            system: "wet",
            orientation,
            response,
            k: parseFloat(k),
            extendedCoverage: k.endsWith("EC"),
            sprinklers: n,
            psi,
            hose250: false,
            hose_gpm: 0,
            duration_min: 60,
            ...(classOneToThree ? { note: "Class 1–3 up to 10 ft high: CEP guidelines for a 30 ft ceiling (Table 2.3.3.1 note 1)." } : {}),
          });
        });
      }
    }
  return out
    .filter((o) => sprinkler.kFactor == null || Math.abs(o.k - sprinkler.kFactor) < 0.05)
    .filter((o) => !sprinkler.coverage || o.extendedCoverage === (sprinkler.coverage === "extended"))
    .filter((o) => !sprinkler.orientation || o.orientation === sprinkler.orientation)
    .filter((o) => !sprinkler.response || o.response === sprinkler.response)
    .sort((a, b) => optionFlow(a) - optionFlow(b) || a.rowCeiling_ft - b.rowCeiling_ft);
}
