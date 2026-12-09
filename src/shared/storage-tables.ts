/**
 * DS 8-9 (July 2021) ceiling-level storage sprinkler designs: Tables 2–11
 * (wet and dry, by commodity, arrangement and maximum ceiling height) and
 * Tables 14a/14b (dry systems over 30 ft). Data: ./data/ds8-9-tables.json,
 * extracted from the data sheet by scripts/extract-ds8-9.py.
 *
 * A design listed for a higher ceiling height may also be used
 * (DS 8-9 2.3.3.7.1), so every row at or above the actual ceiling counts.
 */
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
  return `${o.sprinklers} × K${o.k}${o.extendedCoverage ? "EC" : ""} ${o.orientation} ${o.response === "quick" ? "QR" : "SR"} @ ${o.psi} psi (Table ${o.table}, ${o.rowCeiling_ft} ft row)`;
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
  sprinkler: Partial<Pick<Sprinkler, "systemType" | "kFactor" | "orientation" | "response">> = {},
): StorageOption[] {
  const system = sprinkler.systemType && sprinkler.systemType !== "wet" ? "dry" : "wet";
  return allStorageOptions(commodity, arrangement)
    .filter((o) => o.system === system && o.rowCeiling_ft >= ceiling_ft - 1e-9)
    .filter((o) => !(o.table === "14a" || o.table === "14b") || ceiling_ft > 30)
    .filter((o) => sprinkler.kFactor == null || Math.abs(o.k - sprinkler.kFactor) < 0.05)
    .filter((o) => !sprinkler.orientation || o.orientation === sprinkler.orientation)
    .filter((o) => !sprinkler.response || o.response === sprinkler.response)
    .sort((a, b) => optionFlow(a) - optionFlow(b) || a.rowCeiling_ft - b.rowCeiling_ft);
}

/** The table option an area's design meets (most demanding one it satisfies is not needed: any one suffices). */
export function matchingOption(a: Area): StorageOption | null {
  const st = a.storage;
  const s = a.sprinkler;
  if (!st?.commodity || !s || a.ceilingHeight_ft == null || s.designSprinklerCount == null || s.designPressure_psi == null) return null;
  return (
    storageOptions(st.commodity, st.arrangement, a.ceilingHeight_ft, s).find(
      (o) => s.designSprinklerCount! >= o.sprinklers && s.designPressure_psi! >= o.psi - 1e-9,
    ) ?? null
  );
}

export const STORAGE_TABLE_SOURCE = data.source;
