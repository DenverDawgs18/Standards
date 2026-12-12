import type { z } from "zod";
import { BuildingModel, emptySprinkler, emptyStorage, type Area } from "./model";

/** A path into the building model, e.g. `areas[2].sprinkler.kFactor`. */
export type Path = string;
type Seg = string | number;

export function parsePath(path: Path): Seg[] {
  const out: Seg[] = [];
  for (const part of path.split(".")) {
    const m = /^([^[\]]+)((?:\[\d+\])*)$/.exec(part);
    if (!m) throw new Error(`Bad path: ${path}`);
    out.push(m[1]);
    for (const idx of m[2].matchAll(/\[(\d+)\]/g)) out.push(Number(idx[1]));
  }
  return out;
}

export function getPath(obj: unknown, path: Path): unknown {
  let cur: unknown = obj;
  for (const seg of parsePath(path)) {
    if (cur === null || cur === undefined) return undefined;
    cur = (cur as Record<string | number, unknown>)[seg];
  }
  return cur;
}

const EMPTY_CHILD: Record<string, () => unknown> = {
  sprinkler: emptySprinkler,
  storage: emptyStorage,
  ignitableLiquids: () => ({ quantity_gal: null, cutoffRoom: null, cutoffRating_hr: null, spillContainment: null, containerType: null, containerSize_gal: null, flashPointAbove200F: null, waterMiscible: null }),
};

/** Immutably set a value, creating known sub-objects (sprinkler, storage…) that are null. */
export function setPath<T>(obj: T, path: Path, value: unknown): T {
  const segs = parsePath(path);
  const rec = (cur: unknown, i: number): unknown => {
    const seg = segs[i];
    const container = (Array.isArray(cur) ? [...cur] : { ...(cur as object) }) as Record<string | number, unknown>;
    if (i === segs.length - 1) {
      container[seg] = value;
      return container;
    }
    let child = container[seg];
    if (child === null || child === undefined) child = typeof seg === "string" && EMPTY_CHILD[seg] ? EMPTY_CHILD[seg]() : {};
    container[seg] = rec(child, i + 1);
    return container;
  };
  return rec(obj, 0) as T;
}

/** Leaf paths whose values differ between two models (arrays of plain values compare as one leaf). */
export function diffPaths(a: unknown, b: unknown, prefix = ""): Path[] {
  if (isObj(a) && isObj(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].flatMap((k) => diffPaths(a[k], b[k], prefix ? `${prefix}.${k}` : k));
  }
  if (isObj(b) && (a === null || a === undefined)) return diffPaths({}, b, prefix);
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every(isObj) && b.every(isObj) && !isLeafArray(prefix))
    return a.flatMap((x, i) => diffPaths(x, b[i], `${prefix}[${i}]`));
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null) ? [] : [prefix];
}

/** All non-null leaf paths of a value (for writing a whole model out). */
export function leafPaths(v: unknown, prefix = ""): Path[] {
  if (isObj(v)) return Object.entries(v).flatMap(([k, x]) => leafPaths(x, prefix ? `${prefix}.${k}` : k));
  if (Array.isArray(v) && v.every(isObj) && !isLeafArray(prefix)) return v.flatMap((x, i) => leafPaths(x, `${prefix}[${i}]`));
  return v === null || v === undefined ? [] : [prefix];
}

const isLeafArray = (p: string) => /(proposedSprinklers|proposedPipes|existingSprinklers|footprint|obstructions|separates)$/.test(p);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// ------------------------------------------------------------- field info

export type FieldKind = { kind: "number" } | { kind: "boolean" } | { kind: "enum"; options: string[] } | { kind: "string" } | { kind: "other" };

/** The input type for a model path, read from the zod schema. */
export function fieldKind(path: Path): FieldKind {
  let s = BuildingModel as unknown as z.ZodType;
  for (const seg of parsePath(path)) {
    s = unwrap(s);
    const def = (s as unknown as { _zod: { def: Record<string, unknown> } })._zod.def;
    if (typeof seg === "number") {
      if (def.type !== "array") return { kind: "other" };
      s = def.element as z.ZodType;
    } else {
      if (def.type !== "object") return { kind: "other" };
      const shape = def.shape as Record<string, z.ZodType>;
      if (!shape[seg]) return { kind: "other" };
      s = shape[seg];
    }
  }
  s = unwrap(s);
  const def = (s as unknown as { _zod: { def: Record<string, unknown> } })._zod.def;
  if (def.type === "number") return { kind: "number" };
  if (def.type === "boolean") return { kind: "boolean" };
  if (def.type === "string") return { kind: "string" };
  if (def.type === "enum") return { kind: "enum", options: Object.values(def.entries as Record<string, string>) };
  return { kind: "other" };
}

function unwrap(s: z.ZodType): z.ZodType {
  let cur = s;
  for (;;) {
    const def = (cur as unknown as { _zod: { def: Record<string, unknown> } })._zod.def;
    if (def.type === "nullable" || def.type === "optional") cur = def.innerType as z.ZodType;
    else return cur;
  }
}

const UNITS: Record<string, string> = {
  gpm_ft2: "gpm/ft²",
  ft2: "ft²",
  ft: "ft",
  gpm: "gpm",
  psi: "psi",
  psf: "psf",
  mph: "mph",
  F: "°F",
  gal: "gal",
  hr: "hr",
  min: "min",
};

/** "sprinkler.designDensity_gpm_ft2" -> "Design density (gpm/ft²)" */
export function fieldLabel(path: Path): string {
  const last = String(parsePath(path).filter((s) => typeof s === "string").pop());
  const [name, ...unitParts] = last.split("_");
  const unit = UNITS[unitParts.join("_")];
  const words = name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^fm /i, "FM ")
    .toLowerCase()
    .replace(/\bfm\b/, "FM")
    .replace(/\bk factor\b/, "K-factor");
  return `${words[0].toUpperCase()}${words.slice(1)}${unit ? ` (${unit})` : ""}`;
}

/** Human description of where a path points: "Warehouse (racks) · Design density (gpm/ft²)". */
export function describePath(model: BuildingModel, path: Path): string {
  const segs = parsePath(path);
  const label = fieldLabel(path);
  if (segs[0] === "areas" && typeof segs[1] === "number") return `${(model.areas[segs[1]] as Area | undefined)?.name ?? "Area"} · ${label}`;
  if (segs[0] === "fireWalls" && typeof segs[1] === "number") {
    const w = model.fireWalls[segs[1]];
    if (segs[2] === "openings" && typeof segs[3] === "number") return `${w?.name} — ${w?.openings[segs[3]]?.type} ${w?.openings[segs[3]]?.id} · ${label}`;
    return `${w?.name ?? "Fire wall"} · ${label}`;
  }
  if (segs[0] === "transformers" && typeof segs[1] === "number") return `${model.transformers[segs[1]]?.name ?? "Transformer"} · ${label}`;
  const group = { site: "Site", construction: "Construction", waterSupply: "Water supply", systems: "Systems", criticalEquipment: "Critical equipment" }[String(segs[0])];
  return group ? `${group} · ${label}` : label;
}
