import { pointInPolygon, polygonArea, type Pt } from "../geometry";
import { emptyArea, emptyModel, emptySprinkler, normalizeModel, type Area, type BuildingModel, type FireWall } from "../model";

/**
 * Lightweight IFC (STEP / ISO-10303-21) reader.
 *
 * It does not build geometry. It reads the entities and property sets that
 * BIM authoring tools (Revit, ArchiCAD, Tekla…) export for code checking:
 *   - IfcProject / IfcBuilding name
 *   - IfcBuildingStorey count and elevations
 *   - IfcSpace names, areas (Qto/NetFloorArea), heights, and Pset_SpaceFireSafetyRequirements
 *   - IfcWall / IfcWallStandardCase with Pset_WallCommon.FireRating (fire walls)
 *   - IfcDoor with Pset_DoorCommon.FireRating, linked to walls through IfcRelVoidsElement/IfcRelFillsElement
 *   - IfcFireSuppressionTerminal (sprinklers) counted per space via IfcRelContainedInSpatialStructure
 *   - IfcTransformer (and IfcElectricDistributionBoard is ignored)
 *   - IfcRoof / IfcSlab(ROOF) with Pset_RoofCommon
 * Everything it cannot read stays null so the dashboard asks for it.
 */

interface Entity {
  id: number;
  type: string;
  args: unknown[];
}
type Ref = { ref: number };

export interface IfcImportResult {
  model: BuildingModel;
  notes: string[];
  stats: Record<string, number>;
  /** True when the file carried this app's full model (FM_Compliance.ModelJSON) and it was restored. */
  restored: boolean;
}

/** What the exporter needs to add elements to an existing IFC file. */
export interface IfcIndex {
  maxId: number;
  schema: "IFC2X3" | "IFC4";
  buildingId: number | null;
  /** IfcSpace id -> its ObjectPlacement entity id. */
  spacePlacement: Map<number, number | null>;
  spaceIds: Set<number>;
  /** Multiply model length units by this to get feet. */
  lengthToFt: number;
}

export function indexIfc(text: string): IfcIndex {
  const entities = parseEntities(text);
  let maxId = 0;
  let buildingId: number | null = null;
  const spacePlacement = new Map<number, number | null>();
  const units: Entity[] = [];
  for (const e of entities.values()) {
    maxId = Math.max(maxId, e.id);
    if (e.type === "IFCBUILDING" && buildingId === null) buildingId = e.id;
    if (e.type === "IFCSPACE") spacePlacement.set(e.id, isRef(e.args[5]) ? e.args[5].ref : null);
    if (e.type === "IFCSIUNIT" || e.type === "IFCCONVERSIONBASEDUNIT") units.push(e);
  }
  const schema = /FILE_SCHEMA\s*\(\s*\(\s*'IFC2X3/i.test(text.slice(0, 2000)) ? "IFC2X3" : "IFC4";
  return { maxId, schema, buildingId, spacePlacement, spaceIds: new Set(spacePlacement.keys()), lengthToFt: detectLengthFactor(units, []) };
}

export function parseIfc(text: string, fileName = "model.ifc"): IfcImportResult {
  if (!/ISO-10303-21/.test(text.slice(0, 200))) throw new Error("Not an IFC STEP file (missing ISO-10303-21 header).");
  const entities = parseEntities(text);
  const byType = new Map<string, Entity[]>();
  for (const e of entities.values()) {
    const list = byType.get(e.type) ?? [];
    list.push(e);
    byType.set(e.type, list);
  }
  const all = (...types: string[]) => types.flatMap((t) => byType.get(t) ?? []);
  const notes: string[] = [];
  const get = (r: unknown) => (isRef(r) ? entities.get(r.ref) : undefined);
  const str = (v: unknown) => {
    const u = unwrap(v);
    return typeof u === "string" ? u : null;
  };

  // ---- property sets: object id -> { "Pset.Prop": value } ----
  const props = new Map<number, Record<string, unknown>>();
  const addProp = (objId: number, key: string, val: unknown) => {
    const p = props.get(objId) ?? {};
    p[key] = val;
    props.set(objId, p);
  };
  for (const rel of all("IFCRELDEFINESBYPROPERTIES")) {
    const objs = (rel.args[4] as unknown[]) ?? [];
    const def = get(rel.args[5]);
    if (!def) continue;
    const setName = str(def.args[2]) ?? "";
    const readValues = (items: unknown[]) => {
      for (const it of items) {
        const p = get(it);
        if (!p) continue;
        const name = str(p.args[0]);
        if (!name) continue;
        let val: unknown;
        if (p.type === "IFCPROPERTYSINGLEVALUE") val = unwrap(p.args[2]);
        else if (p.type.startsWith("IFCQUANTITY")) val = unwrap(p.args[3]);
        else continue;
        for (const o of objs) if (isRef(o)) {
          addProp(o.ref, `${setName}.${name}`, val);
          addProp(o.ref, name, val);
        }
      }
    };
    if (def.type === "IFCPROPERTYSET") readValues((def.args[4] as unknown[]) ?? []);
    else if (def.type === "IFCELEMENTQUANTITY") readValues((def.args[5] as unknown[]) ?? []);
  }
  // Type-level property sets (IfcRelDefinesByType -> HasPropertySets)
  for (const rel of all("IFCRELDEFINESBYTYPE")) {
    const typeObj = get(rel.args[5]);
    const sets = (typeObj?.args[5] as unknown[]) ?? [];
    for (const s of sets) {
      const ps = get(s);
      if (!ps || ps.type !== "IFCPROPERTYSET") continue;
      const setName = str(ps.args[2]) ?? "";
      for (const it of (ps.args[4] as unknown[]) ?? []) {
        const p = get(it);
        if (p?.type !== "IFCPROPERTYSINGLEVALUE") continue;
        const name = str(p.args[0]);
        if (!name) continue;
        for (const o of (rel.args[4] as unknown[]) ?? [])
          if (isRef(o) && !(props.get(o.ref)?.[name] !== undefined)) {
            addProp(o.ref, `${setName}.${name}`, unwrap(p.args[2]));
            addProp(o.ref, name, unwrap(p.args[2]));
          }
      }
    }
  }
  const prop = (id: number, ...names: string[]) => {
    const p = props.get(id);
    if (!p) return undefined;
    for (const n of names) if (p[n] !== undefined && p[n] !== null) return p[n];
    return undefined;
  };

  // ---- units: detect millimetres / metres for lengths and areas ----
  const lengthToFt = detectLengthFactor(all("IFCSIUNIT"), notes);
  const areaToFt2 = detectAreaFactor(all("IFCSIUNIT"), lengthToFt);

  const project = all("IFCPROJECT")[0];
  const building = all("IFCBUILDING")[0];
  let model = emptyModel(str(building?.args[2]) || str(project?.args[2]) || fileName.replace(/\.ifc$/i, ""));

  // ---- storeys ----
  const storeys = all("IFCBUILDINGSTOREY");
  if (storeys.length) {
    model.construction.stories = storeys.filter((s) => (num(s.args[9]) ?? 0) >= -0.5 / lengthToFt).length || storeys.length;
    const elevations = storeys.map((s) => num(s.args[9])).filter((n): n is number => n !== null);
    if (elevations.length) notes.push(`Found ${storeys.length} storeys.`);
  }

  // ---- containment: element -> spatial structure ----
  const containedIn = new Map<number, number>();
  for (const rel of all("IFCRELCONTAINEDINSPATIALSTRUCTURE")) {
    const struct = rel.args[5];
    if (!isRef(struct)) continue;
    for (const e of (rel.args[4] as unknown[]) ?? []) if (isRef(e)) containedIn.set(e.ref, struct.ref);
  }

  // ---- geometry: placements, space outlines, sprinkler positions ----
  const geo = makeGeometry(get);
  const spaces = all("IFCSPACE");
  const spaceGeo = new Map<number, { xf: Xf; local: Pt[]; world: Pt[]; depth: number | null }>();
  for (const sp of spaces) {
    const xf = geo.placement(sp.args[5]);
    const shape = geo.footprint(sp.args[6]);
    if (!shape || shape.points.length < 3) continue;
    spaceGeo.set(sp.id, { xf, local: shape.points, world: shape.points.map((q) => apply(xf, q)), depth: shape.depth });
  }

  // ---- sprinklers: by containment, or by position inside a space outline ----
  const sprinklers = all("IFCFIRESUPPRESSIONTERMINAL", "IFCFIRESUPPRESSIONTERMINALTYPE").filter((e) => e.type === "IFCFIRESUPPRESSIONTERMINAL");
  const sprinklersBySpace = new Map<number, number>();
  const positionsBySpace = new Map<number, Pt[]>();
  let located = 0;
  for (const s of sprinklers) {
    const world = isRef(s.args[5]) ? apply(geo.placement(s.args[5]), { x_ft: 0, y_ft: 0 }) : null;
    let parent = containedIn.get(s.id);
    if ((parent === undefined || !spaceGeo.has(parent)) && world) {
      for (const [id, g] of spaceGeo) if (pointInPolygon(world, g.world)) parent = id;
    }
    if (parent === undefined) continue;
    sprinklersBySpace.set(parent, (sprinklersBySpace.get(parent) ?? 0) + 1);
    const g = spaceGeo.get(parent);
    if (g && world) {
      const local = apply(invert(g.xf), world);
      positionsBySpace.set(parent, [...(positionsBySpace.get(parent) ?? []), { x_ft: round(local.x_ft * lengthToFt, 1), y_ft: round(local.y_ft * lengthToFt, 1) }]);
      located++;
    }
  }

  // ---- spaces -> areas ----
  for (const sp of spaces) {
    const name = [str(sp.args[2]), str(sp.args[7])].filter(Boolean).join(" — ") || `Space #${sp.id}`;
    const area: Area = emptyArea(`space-${sp.id}`, name);
    const g = spaceGeo.get(sp.id);
    if (g) area.footprint = g.local.map((q) => ({ x_ft: round(q.x_ft * lengthToFt, 1), y_ft: round(q.y_ft * lengthToFt, 1) }));
    const floorArea = num(prop(sp.id, "NetFloorArea", "GrossFloorArea", "Area"));
    if (floorArea !== null) area.floorArea_ft2 = round(floorArea * areaToFt2);
    else if (area.footprint) area.floorArea_ft2 = round(Math.abs(polygonArea(area.footprint)));
    const height = num(prop(sp.id, "FinishCeilingHeight", "Height", "ClearHeight", "GrossHeight")) ?? g?.depth ?? null;
    if (height !== null) area.ceilingHeight_ft = round(height * lengthToFt, 1);
    const spr = prop(sp.id, "SprinklerProtection", "SprinklerProtectionAutomatic");
    const count = sprinklersBySpace.get(sp.id) ?? 0;
    const positions = positionsBySpace.get(sp.id);
    if (positions?.length) area.existingSprinklers = positions;
    if (typeof spr === "boolean") area.sprinklered = spr;
    else if (count > 0) area.sprinklered = true;
    if (area.sprinklered) {
      area.sprinkler = emptySprinkler();
      if (count > 0 && area.floorArea_ft2) area.sprinkler.maxCoveragePerSprinkler_ft2 = round(area.floorArea_ft2 / count);
    }
    const hazard = str(prop(sp.id, "FireHazardCategory", "HazardCategory", "FM_HazardCategory"));
    const hc = hazard?.toUpperCase().match(/HC-?([123])/);
    if (hc) area.hazardCategory = `HC-${hc[1]}` as Area["hazardCategory"];
    area.occupancy = guessOccupancy(`${name} ${str(prop(sp.id, "OccupancyType", "Category")) ?? ""}`);
    model.areas.push(area);
  }
  if (spaceGeo.size) notes.push(`Read the plan outline of ${spaceGeo.size} of ${spaces.length} spaces from their geometry.`);
  if (located) notes.push(`Located ${located} sprinkler terminals in their spaces; sprinkler layouts keep them and fill the gaps.`);
  if (!spaces.length) notes.push("No IfcSpace entities found; add the building's areas manually.");
  if (sprinklers.length) notes.push(`Counted ${sprinklers.length} sprinkler terminals; coverage per sprinkler estimated from space area ÷ count.`);

  // ---- fire walls and their openings ----
  const openingToWall = new Map<number, number>();
  for (const rel of all("IFCRELVOIDSELEMENT")) if (isRef(rel.args[4]) && isRef(rel.args[5])) openingToWall.set(rel.args[5].ref, rel.args[4].ref);
  const fillerToWall = new Map<number, number>();
  for (const rel of all("IFCRELFILLSELEMENT")) {
    if (!isRef(rel.args[4]) || !isRef(rel.args[5])) continue;
    const wall = openingToWall.get(rel.args[4].ref);
    if (wall !== undefined) fillerToWall.set(rel.args[5].ref, wall);
  }
  const walls = all("IFCWALL", "IFCWALLSTANDARDCASE");
  const fireWalls = new Map<number, FireWall>();
  let combustibleExterior = false;
  for (const w of walls) {
    const rating = parseRating(prop(w.id, "FireRating"));
    const isExternal = prop(w.id, "IsExternal") === true;
    const combustible = prop(w.id, "Combustible");
    if (isExternal && combustible === true) combustibleExterior = true;
    if (rating !== null && rating >= 1 && !isExternal) {
      fireWalls.set(w.id, { id: `wall-${w.id}`, name: str(w.args[2]) || `Wall #${w.id}`, rating_hr: rating, separates: [], openings: [] });
    }
  }
  for (const d of all("IFCDOOR", "IFCWINDOW")) {
    const wall = fillerToWall.get(d.id);
    const fw = wall !== undefined ? fireWalls.get(wall) : undefined;
    if (!fw) continue;
    fw.openings.push({ id: str(d.args[2]) || `#${d.id}`, type: d.type === "IFCDOOR" ? "door" : "window", rating_hr: parseRating(prop(d.id, "FireRating")) });
  }
  model.fireWalls = [...fireWalls.values()];
  if (fireWalls.size) notes.push(`Found ${fireWalls.size} interior walls with a FireRating ≥ 1 hr; treated as fire walls.`);
  if (walls.length) model.construction.exteriorWalls.combustibleInsulation = combustibleExterior ? true : null;

  // ---- roof ----
  const roofs = [...all("IFCROOF"), ...all("IFCSLAB").filter((s) => String(s.args[8] ?? "").includes("ROOF"))];
  for (const r of roofs) {
    const rating = str(prop(r.id, "FM_WindRating", "WindUpliftRating"));
    const m = rating?.match(/1-(\d+)/);
    if (m) model.construction.roof.windRatingClass = Number(m[1]);
    const hail = str(prop(r.id, "FM_HailRating", "HailRating"));
    if (hail === "SH" || hail === "MH") model.construction.roof.hailRating = hail;
  }
  const elevations = storeys.map((s) => num(s.args[9])).filter((n): n is number => n !== null);
  if (elevations.length >= 2) {
    // Highest storey level (usually the roof level in exported models).
    model.construction.roofHeight_ft = round(Math.max(...elevations) * lengthToFt, 1);
    notes.push("Roof height taken from the highest storey elevation; confirm it.");
  }

  // ---- transformers ----
  for (const t of all("IFCTRANSFORMER")) {
    model.transformers.push({
      id: `tx-${t.id}`,
      name: str(t.args[2]) || `Transformer #${t.id}`,
      fluid: null,
      volume_gal: null,
      distanceToBuilding_ft: null,
      adjacentWall: null,
    });
  }

  // ---- data written back by this app's exporter ----
  let restored = false;
  const saved = building ? str(prop(building.id, "FM_Compliance.ModelJSON")) : null;
  if (saved) {
    try {
      const { model: m } = normalizeModel(JSON.parse(saved));
      model = m;
      restored = true;
      notes.unshift("Restored the full building data saved by FM Standards Checker in this file (FM_Compliance property set).");
    } catch {
      notes.push("FM_Compliance.ModelJSON could not be read; using the geometry-derived data instead.");
    }
  }

  return {
    model,
    notes,
    restored,
    stats: {
      entities: entities.size,
      storeys: storeys.length,
      spaces: spaces.length,
      sprinklers: sprinklers.length,
      fireWalls: fireWalls.size,
      transformers: model.transformers.length,
    },
  };
}

// ---------------------------------------------------------------- STEP parsing

function parseEntities(text: string): Map<number, Entity> {
  const out = new Map<number, Entity>();
  const dataStart = text.indexOf("DATA;");
  const body = dataStart >= 0 ? text.slice(dataStart + 5) : text;
  // Split on ';' outside quotes.
  let i = 0;
  let start = 0;
  let inStr = false;
  while (i < body.length) {
    const c = body[i];
    if (c === "'") {
      if (inStr && body[i + 1] === "'") i++;
      else inStr = !inStr;
    } else if (c === ";" && !inStr) {
      const stmt = body.slice(start, i).trim();
      start = i + 1;
      const m = /^#(\d+)\s*=\s*([A-Z0-9_]+)\s*\(([\s\S]*)\)$/.exec(stmt);
      if (m) {
        try {
          out.set(Number(m[1]), { id: Number(m[1]), type: m[2], args: parseArgs(m[3]) });
        } catch {
          /* skip malformed entity */
        }
      }
    }
    i++;
  }
  return out;
}

function parseArgs(raw: string): unknown[] {
  const s = `(${raw})`;
  let pos = 0;
  const skipWs = () => {
    while (pos < s.length && /\s/.test(s[pos])) pos++;
  };
  const parseValue = (): unknown => {
    skipWs();
    const c = s[pos];
    if (c === "(") {
      pos++;
      const list: unknown[] = [];
      skipWs();
      if (s[pos] === ")") {
        pos++;
        return list;
      }
      for (;;) {
        list.push(parseValue());
        skipWs();
        if (s[pos] === ",") pos++;
        else if (s[pos] === ")") {
          pos++;
          return list;
        } else throw new Error("bad list");
      }
    }
    if (c === "'") {
      let out = "";
      pos++;
      for (;;) {
        if (s[pos] === "'" && s[pos + 1] === "'") {
          out += "'";
          pos += 2;
        } else if (s[pos] === "'") {
          pos++;
          return { str: out };
        } else if (pos >= s.length) throw new Error("unterminated string");
        else out += s[pos++];
      }
    }
    if (c === "#") {
      const m = /^#(\d+)/.exec(s.slice(pos));
      pos += m![0].length;
      return { ref: Number(m![1]) };
    }
    if (c === "$" || c === "*") {
      pos++;
      return null;
    }
    if (c === ".") {
      const end = s.indexOf(".", pos + 1);
      const v = s.slice(pos + 1, end);
      pos = end + 1;
      if (v === "T") return true;
      if (v === "F") return false;
      if (v === "U") return null;
      return v;
    }
    // typed value e.g. IFCLABEL('x') or number
    const m = /^([A-Z][A-Z0-9_]*)\s*\(/.exec(s.slice(pos));
    if (m) {
      pos += m[0].length - 1;
      const inner = parseValue() as unknown[];
      return { typed: m[1], value: inner[0] };
    }
    const n = /^[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?\.?/.exec(s.slice(pos));
    if (n) {
      pos += n[0].length;
      return Number(n[0].replace(/\.$/, ""));
    }
    throw new Error(`unexpected '${c}'`);
  };
  return parseValue() as unknown[];
}

// strings are returned as {str}; normalise those to plain strings for callers
function unwrap(v: unknown): unknown {
  if (v && typeof v === "object" && "typed" in v) return unwrap((v as unknown as { value: unknown }).value);
  if (v && typeof v === "object" && "str" in v) return decodeIfcString((v as { str: string }).str);
  return v;
}

function isRef(v: unknown): v is Ref {
  return !!v && typeof v === "object" && "ref" in v;
}

function num(v: unknown): number | null {
  const u = unwrap(v);
  if (typeof u === "number" && Number.isFinite(u)) return u;
  if (typeof u === "string" && u.trim() !== "" && Number.isFinite(Number(u))) return Number(u);
  return null;
}

function decodeIfcString(v: string | { str: string }): string {
  const s = typeof v === "string" ? v : v.str;
  // Single left-to-right pass so an escaped backslash is never re-read as the start of another escape.
  return s.replace(/\\X2\\([0-9A-F]+)\\X0\\|\\X\\([0-9A-F]{2})|\\\\/g, (_all, x2: string | undefined, x: string | undefined) => {
    if (x2) return x2.match(/.{4}/g)!.map((h) => String.fromCharCode(parseInt(h, 16))).join("");
    if (x) return String.fromCharCode(parseInt(x, 16));
    return "\\";
  });
}

/** "2 HR", "120", "REI 120", "2h", "1.5 hour" -> hours. Bare numbers > 4 are minutes. */
export function parseRating(v: unknown): number | null {
  const u = unwrap(v);
  if (typeof u === "number") return u > 4 ? u / 60 : u;
  if (typeof u !== "string") return null;
  const m = u.match(/(\d+(?:\.\d+)?)\s*(h|hr|hour|min|minute)?/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (m[2] && /^m/i.test(m[2])) return n / 60;
  if (m[2]) return n;
  return n > 4 ? n / 60 : n;
}

function guessOccupancy(label: string): Area["occupancy"] {
  const l = label.toLowerCase();
  if (/data ?cent|server|it room/.test(l)) return "data-center";
  if (/warehouse|storage|rack|distribution/.test(l)) return "warehouse";
  if (/flammable|ignitable|solvent|paint/.test(l)) return "ignitable-liquid-storage";
  if (/electrical|switchgear|transformer/.test(l)) return "electrical-room";
  if (/lab/.test(l)) return "laboratory";
  if (/production|manufactur|assembly|plant|shop/.test(l)) return "manufacturing";
  if (/office|meeting|conference|reception/.test(l)) return "office";
  return null;
}

function detectLengthFactor(units: Entity[], notes: string[]): number {
  for (const u of units) {
    if (u.args[1] !== "LENGTHUNIT") continue;
    const prefix = u.args[2];
    const name = u.args[3];
    if (name !== "METRE") continue;
    const factor = prefix === "MILLI" ? 0.001 : prefix === "CENTI" ? 0.01 : 1;
    notes.push(`Model length unit: ${prefix ? String(prefix).toLowerCase() : ""}metre; converted to feet.`);
    return factor * 3.28084;
  }
  for (const u of units) if (u.type === "IFCCONVERSIONBASEDUNIT") return 1;
  return 3.28084;
}

function detectAreaFactor(units: Entity[], lengthToFt: number): number {
  for (const u of units) {
    if (u.args[1] !== "AREAUNIT" || u.args[3] !== "SQUARE_METRE") continue;
    const prefix = u.args[2];
    const f = prefix === "MILLI" ? 1e-6 : prefix === "CENTI" ? 1e-4 : 1;
    return f * 10.7639;
  }
  return lengthToFt * lengthToFt;
}

const round = (n: number, d = 0) => Math.round(n * 10 ** d) / 10 ** d;

// ---------------------------------------------------------------- geometry

/** 2D affine transform in file length units: x' = a·x + c·y + tx, y' = b·x + d·y + ty. */
type Xf = { a: number; b: number; c: number; d: number; tx: number; ty: number };
const IDENTITY: Xf = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

const compose = (p: Xf, q: Xf): Xf => ({
  a: p.a * q.a + p.c * q.b,
  b: p.b * q.a + p.d * q.b,
  c: p.a * q.c + p.c * q.d,
  d: p.b * q.c + p.d * q.d,
  tx: p.a * q.tx + p.c * q.ty + p.tx,
  ty: p.b * q.tx + p.d * q.ty + p.ty,
});
const apply = (t: Xf, p: Pt): Pt => ({ x_ft: t.a * p.x_ft + t.c * p.y_ft + t.tx, y_ft: t.b * p.x_ft + t.d * p.y_ft + t.ty });
function invert(t: Xf): Xf {
  const det = t.a * t.d - t.b * t.c || 1;
  const a = t.d / det;
  const b = -t.b / det;
  const c = -t.c / det;
  const d = t.a / det;
  return { a, b, c, d, tx: -(a * t.tx + c * t.ty), ty: -(b * t.tx + d * t.ty) };
}

/**
 * Plan-view geometry from IFC: local placement chains (rotation about Z only)
 * and space outlines from extruded profiles or footprint polylines.
 * Coordinates stay in file length units; the caller converts to feet.
 */
function makeGeometry(get: (r: unknown) => Entity | undefined) {
  const coords = (r: unknown): number[] => {
    const e = get(r);
    return Array.isArray(e?.args[0]) ? (e!.args[0] as unknown[]).map((v) => num(v) ?? 0) : [0, 0, 0];
  };
  const axis = (r: unknown): Xf => {
    const e = get(r);
    if (!e) return IDENTITY;
    const [x, y] = coords(e.args[0]);
    const refArg = e.type === "IFCAXIS2PLACEMENT2D" ? e.args[1] : e.args[2];
    const ref = get(refArg);
    let [dx, dy] = ref && Array.isArray(ref.args[0]) ? (ref.args[0] as unknown[]).map((v) => num(v) ?? 0) : [1, 0];
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    return { a: dx, b: dy, c: -dy, d: dx, tx: x ?? 0, ty: y ?? 0 };
  };
  const cache = new Map<number, Xf>();
  const placement = (r: unknown, depth = 0): Xf => {
    const e = get(r);
    if (!e || e.type !== "IFCLOCALPLACEMENT" || depth > 50) return IDENTITY;
    const hit = cache.get(e.id);
    if (hit) return hit;
    const xf = compose(placement(e.args[0], depth + 1), axis(e.args[1]));
    cache.set(e.id, xf);
    return xf;
  };
  const curve = (r: unknown): Pt[] | null => {
    const e = get(r);
    if (!e) return null;
    if (e.type === "IFCPOLYLINE") return ((e.args[0] as unknown[]) ?? []).map((p) => coords(p)).map(([x, y]) => ({ x_ft: x, y_ft: y }));
    if (e.type === "IFCINDEXEDPOLYCURVE") {
      const list = get(e.args[0]);
      return ((list?.args[0] as unknown[][]) ?? []).map((c) => ({ x_ft: num(c[0]) ?? 0, y_ft: num(c[1]) ?? 0 }));
    }
    return null;
  };
  const profile = (r: unknown): Pt[] | null => {
    const e = get(r);
    if (!e) return null;
    if (e.type === "IFCRECTANGLEPROFILEDEF") {
      const w = num(e.args[3]) ?? 0;
      const h = num(e.args[4]) ?? 0;
      const xf = axis(e.args[2]);
      return [
        [-w / 2, -h / 2],
        [w / 2, -h / 2],
        [w / 2, h / 2],
        [-w / 2, h / 2],
      ].map(([x, y]) => apply(xf, { x_ft: x, y_ft: y }));
    }
    if (e.type === "IFCARBITRARYCLOSEDPROFILEDEF" || e.type === "IFCARBITRARYPROFILEDEFWITHVOIDS") return curve(e.args[2]);
    return null;
  };
  const item = (r: unknown, depth = 0): { points: Pt[]; depth: number | null } | null => {
    const e = get(r);
    if (!e || depth > 10) return null;
    if (e.type === "IFCEXTRUDEDAREASOLID") {
      const pts = profile(e.args[0]);
      return pts ? { points: pts.map((p) => apply(axis(e.args[1]), p)), depth: num(e.args[3]) } : null;
    }
    if (e.type === "IFCBOOLEANCLIPPINGRESULT" || e.type === "IFCBOOLEANRESULT") return item(e.args[1], depth + 1);
    if (e.type === "IFCPOLYLINE" || e.type === "IFCINDEXEDPOLYCURVE") {
      const pts = curve(r);
      return pts ? { points: pts, depth: null } : null;
    }
    if (e.type === "IFCGEOMETRICCURVESET") for (const x of (e.args[0] as unknown[]) ?? []) {
      const got = item(x, depth + 1);
      if (got) return got;
    }
    return null;
  };
  const footprint = (r: unknown): { points: Pt[]; depth: number | null } | null => {
    const shape = get(r);
    if (!shape) return null;
    let found: { points: Pt[]; depth: number | null } | null = null;
    for (const rep of (shape.args[2] as unknown[]) ?? []) {
      const re = get(rep);
      for (const it of (re?.args[3] as unknown[]) ?? []) {
        const got = item(it);
        // Prefer a solid (it carries the height) over a footprint curve.
        if (got && (!found || (found.depth === null && got.depth !== null))) found = got;
      }
    }
    if (!found) return null;
    const pts = found.points;
    if (pts.length > 1 && Math.hypot(pts[0].x_ft - pts.at(-1)!.x_ft, pts[0].y_ft - pts.at(-1)!.y_ft) < 1e-6) pts.pop();
    return found;
  };
  return { placement, footprint };
}
