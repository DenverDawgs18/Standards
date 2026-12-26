import { convexHull, pointInPolygon, polygonArea, type Pt } from "../geometry";
import { emptyArea, emptyModel, emptySprinkler, normalizeModel, type Area, type BuildingModel, type FireWall, type Obstruction } from "../model";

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
  /** When the file has several IfcBuildings: the area, wall and transformer ids in each. */
  buildings?: { name: string; ids: Set<string> }[];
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
  /** Representation context for 3D body geometry, if the file has one. */
  bodyContext: number | null;
  /** An IfcOwnerHistory to reuse (required on IFC2X3 rooted entities). */
  ownerHistory: number | null;
  /** Object id -> names of the property sets already attached to it. */
  psetNames: Map<number, Set<string>>;
}

export function indexIfc(text: string): IfcIndex {
  const entities = parseEntities(text);
  let maxId = 0;
  let buildingId: number | null = null;
  const spacePlacement = new Map<number, number | null>();
  const units: Entity[] = [];
  let context: number | null = null;
  let bodyContext: number | null = null;
  let ownerHistory: number | null = null;
  const psetNames = new Map<number, Set<string>>();
  for (const e of entities.values()) {
    if (e.type === "IFCRELDEFINESBYPROPERTIES") {
      const def = isRef(e.args[5]) ? entities.get(e.args[5].ref) : undefined;
      const name = def ? unwrap(def.args[2]) : null;
      if (typeof name === "string")
        for (const o of (e.args[4] as unknown[]) ?? []) if (isRef(o)) psetNames.set(o.ref, (psetNames.get(o.ref) ?? new Set()).add(name));
    }
    maxId = Math.max(maxId, e.id);
    if (e.type === "IFCGEOMETRICREPRESENTATIONCONTEXT" && (context === null || unwrap(e.args[1]) === "Model")) context ??= e.id;
    if (e.type === "IFCGEOMETRICREPRESENTATIONSUBCONTEXT" && unwrap(e.args[0]) === "Body" && bodyContext === null) bodyContext = e.id;
    if (e.type === "IFCOWNERHISTORY" && ownerHistory === null) ownerHistory = e.id;
    if (e.type === "IFCBUILDING" && buildingId === null) buildingId = e.id;
    if (e.type === "IFCSPACE") spacePlacement.set(e.id, isRef(e.args[5]) ? e.args[5].ref : null);
    if (e.type === "IFCSIUNIT" || e.type === "IFCCONVERSIONBASEDUNIT") units.push(e);
  }
  const schema = /FILE_SCHEMA\s*\(\s*\(\s*'IFC2X3/i.test(text.slice(0, 2000)) ? "IFC2X3" : "IFC4";
  return { maxId, schema, buildingId, spacePlacement, spaceIds: new Set(spacePlacement.keys()), lengthToFt: detectLengthFactor(units, []), bodyContext: bodyContext ?? context, ownerHistory, psetNames };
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
  const spaceGeo = new Map<number, { xf: Xf; m3: M3; local: Pt[]; world: Pt[]; depth: number | null }>();
  for (const sp of spaces) {
    const m3 = geo.placement3(sp.args[5]);
    const xf = planOf(m3);
    const shape = geo.footprint(sp.args[6]);
    if (!shape || shape.points.length < 3) continue;
    spaceGeo.set(sp.id, { xf, m3, local: shape.points, world: shape.points.map((q) => apply(xf, q)), depth: shape.depth });
  }

  // ---- obstructions near the ceiling: beams, columns, ducts, cable trays, lights ----
  const obstructionsBySpace = new Map<number, Obstruction[]>();
  const kindOf = (e: Entity): Obstruction["kind"] | null => {
    const label = `${str(e.args[2]) ?? ""} ${str(e.args[4]) ?? ""}`;
    if (e.type === "IFCBEAM" || e.type === "IFCMEMBER") return "beam";
    if (e.type === "IFCCOLUMN") return "column";
    if (e.type === "IFCDUCTSEGMENT" || e.type === "IFCDUCTFITTING") return "duct";
    if (e.type === "IFCCABLECARRIERSEGMENT") return "cable-tray";
    if (e.type === "IFCLIGHTFIXTURE") return "light";
    if (e.type === "IFCFLOWSEGMENT" && /duct/i.test(label)) return "duct";
    if (e.type === "IFCFLOWTERMINAL" && /light|lamp|luminaire/i.test(label)) return "light";
    return null;
  };
  let obstructionCount = 0;
  for (const e of entities.values()) {
    const kind = kindOf(e);
    if (!kind) continue;
    const world = geo.bodyCorners(e);
    if (world.length < 2) continue;
    for (const [id, g] of spaceGeo) {
      const inv = invert3(g.m3);
      const local = world.map((v) => apply3(inv, v));
      const hull = convexHull(local.map(([x, y]) => ({ x_ft: x, y_ft: y })));
      if (hull.length < 3 && kind !== "column") continue;
      const c = { x_ft: hull.reduce((t, q) => t + q.x_ft, 0) / hull.length, y_ft: hull.reduce((t, q) => t + q.y_ft, 0) / hull.length };
      if (!pointInPolygon(c, g.local)) continue;
      const bottom = Math.min(...local.map((v) => v[2]));
      obstructionsBySpace.set(id, [
        ...(obstructionsBySpace.get(id) ?? []),
        { kind, name: str(e.args[2]), outline: hull.map((q) => ({ x_ft: round(q.x_ft * lengthToFt, 2), y_ft: round(q.y_ft * lengthToFt, 2) })), bottom_ft: round(bottom * lengthToFt, 1) },
      ]);
      obstructionCount++;
      break;
    }
  }

  // ---- roof pitch, applied to spaces on the top storey that has spaces ----
  // Plane angles are in the project's angle unit: radians unless a degree conversion unit is declared.
  const degrees = all("IFCCONVERSIONBASEDUNIT").some((u) => u.args[1] === "PLANEANGLEUNIT" && /deg/i.test(str(u.args[2]) ?? ""));
  let pitch: number | null = null;
  for (const r of [...all("IFCROOF"), ...all("IFCSLAB")]) {
    const a = num(prop(r.id, "PitchAngle", "Slope"));
    if (a !== null) pitch = Math.max(pitch ?? 0, Math.abs(degrees ? a : (a * 180) / Math.PI));
  }
  const storeyOfSpace = new Map<number, number>();
  for (const rel of all("IFCRELAGGREGATES")) {
    const parent = get(rel.args[4]);
    if (parent?.type !== "IFCBUILDINGSTOREY") continue;
    for (const c of (rel.args[5] as unknown[]) ?? []) if (isRef(c)) storeyOfSpace.set(c.ref, parent.id);
  }
  const storeyElevation = (id: number | undefined) => (id === undefined ? null : num(get({ ref: id })?.args[9]));
  const topSpaceStorey = Math.max(...[...storeyOfSpace.values()].map((id) => storeyElevation(id) ?? -Infinity));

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
    if (g) {
      area.footprint = g.local.map((q) => ({ x_ft: round(q.x_ft * lengthToFt, 1), y_ft: round(q.y_ft * lengthToFt, 1) }));
      area.plan = { x_ft: round(g.m3.t[0] * lengthToFt, 1), y_ft: round(g.m3.t[1] * lengthToFt, 1), rotation_deg: round((Math.atan2(g.xf.b, g.xf.a) * 180) / Math.PI, 1) };
    }
    const obstructions = obstructionsBySpace.get(sp.id);
    if (obstructions?.length) area.obstructions = obstructions;
    if (pitch !== null && (storeyOfSpace.size === 0 || storeyElevation(storeyOfSpace.get(sp.id)) === topSpaceStorey)) area.ceilingSlope_deg = round(pitch, 1);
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
  if (obstructionCount) notes.push(`Found ${obstructionCount} beams, columns, ducts or lights in the spaces; sprinkler layouts keep clear of them.`);
  if (pitch !== null) {
    model.construction.roof.pitch_deg = round(pitch, 1);
    notes.push(`Roof pitch ${round(pitch, 1)}°, applied to the top-floor spaces.`);
  }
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
    if (hail === "VSH" || hail === "SH" || hail === "MH") model.construction.roof.hailRating = hail;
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
  const saved = building ? str(prop(building.id, "FM_Compliance.ModelJSON", "FM_Compliance_Proposed.ModelJSON")) : null;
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

  // ---- several buildings: group elements by the IfcBuilding they sit in ----
  let buildingGroups: IfcImportResult["buildings"];
  const buildingEnts = all("IFCBUILDING");
  if (buildingEnts.length > 1 && !restored) {
    const parentOf = new Map<number, number>();
    for (const rel of all("IFCRELAGGREGATES")) {
      if (!isRef(rel.args[4])) continue;
      for (const c of (rel.args[5] as unknown[]) ?? []) if (isRef(c)) parentOf.set(c.ref, (rel.args[4] as Ref).ref);
    }
    const index = new Map(buildingEnts.map((b, i) => [b.id, i]));
    const buildingOf = (id: number) => {
      let x: number | undefined = id;
      for (let hops = 0; x !== undefined && hops < 12; hops++) {
        if (index.has(x)) return index.get(x)!;
        x = parentOf.get(x) ?? containedIn.get(x);
      }
      return null;
    };
    buildingGroups = buildingEnts.map((b) => ({ name: str(b.args[2]) || str(b.args[7]) || `Building #${b.id}`, ids: new Set<string>() }));
    const add = (entityId: number, id: string) => {
      const i = buildingOf(entityId);
      if (i !== null) buildingGroups![i].ids.add(id);
    };
    for (const sp of spaces) add(sp.id, `space-${sp.id}`);
    for (const w of fireWalls.keys()) add(w, `wall-${w}`);
    for (const t of all("IFCTRANSFORMER")) add(t.id, `tx-${t.id}`);
    notes.push(`Found ${buildingEnts.length} buildings: ${buildingGroups.map((g) => `${g.name} (${[...g.ids].filter((x) => x.startsWith("space-")).length} spaces)`).join(", ")}. They open as one site.`);
  }

  return {
    model,
    notes,
    restored,
    ...(buildingGroups ? { buildings: buildingGroups } : {}),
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
    const n = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(s.slice(pos));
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

export function guessOccupancy(label: string): Area["occupancy"] {
  const l = label.toLowerCase();
  if (/data ?cent|server|it room/.test(l)) return "data-center";
  if (/warehouse|storage|rack|distribution|shipping|receiving|dock/.test(l)) return "warehouse";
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

type V3 = [number, number, number];
/** 3D rigid (or scaled) transform: world = r · local + t. */
type M3 = { r: number[][]; t: number[] };
const M3_IDENTITY: M3 = { r: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0] };
const norm = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Frame from a Z axis and an X reference direction (made orthogonal), at an origin. */
function frame(zAxis: V3, xRef: V3, t: V3): M3 {
  const z = norm(zAxis);
  const d = xRef[0] * z[0] + xRef[1] * z[1] + xRef[2] * z[2];
  let x: V3 = [xRef[0] - d * z[0], xRef[1] - d * z[1], xRef[2] - d * z[2]];
  if (Math.hypot(...x) < 1e-9) x = Math.abs(z[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  x = norm(x);
  const y = cross(z, x);
  return { r: [[x[0], y[0], z[0]], [x[1], y[1], z[1]], [x[2], y[2], z[2]]], t: [...t] };
}
function mul(a: M3, b: M3): M3 {
  const r = a.r.map((row) => [0, 1, 2].map((j) => row[0] * b.r[0][j] + row[1] * b.r[1][j] + row[2] * b.r[2][j]));
  return { r, t: apply3(a, b.t as V3) };
}
const apply3 = (m: M3, v: V3): V3 => [0, 1, 2].map((i) => m.r[i][0] * v[0] + m.r[i][1] * v[1] + m.r[i][2] * v[2] + m.t[i]) as V3;
/** Inverse of a rigid transform (rotation part orthonormal). */
const invert3 = (m: M3): M3 => {
  const rt = [0, 1, 2].map((i) => [0, 1, 2].map((j) => m.r[j][i]));
  const t = [0, 1, 2].map((i) => -(rt[i][0] * m.t[0] + rt[i][1] * m.t[1] + rt[i][2] * m.t[2]));
  return { r: rt, t };
};
const planOf = (m: M3): Xf => ({ a: m.r[0][0], b: m.r[1][0], c: m.r[0][1], d: m.r[1][1], tx: m.t[0], ty: m.t[1] });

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
  const cache = new Map<number, M3>();
  const vec = (r: unknown, fallback: V3): V3 => {
    const e = get(r);
    if (!e || !Array.isArray(e.args[0])) return fallback;
    const v = (e.args[0] as unknown[]).map((x) => num(x) ?? 0);
    return [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0];
  };
  const axis3 = (r: unknown): M3 => {
    const e = get(r);
    if (!e) return M3_IDENTITY;
    const [x, y, z] = coords(e.args[0]);
    if (e.type === "IFCAXIS2PLACEMENT2D") return frame([0, 0, 1], vec(e.args[1], [1, 0, 0]), [x ?? 0, y ?? 0, 0]);
    return frame(vec(e.args[1], [0, 0, 1]), vec(e.args[2], [1, 0, 0]), [x ?? 0, y ?? 0, z ?? 0]);
  };
  /** World transform of an IfcLocalPlacement chain. */
  const placement3 = (r: unknown, depth = 0): M3 => {
    const e = get(r);
    if (!e || e.type !== "IFCLOCALPLACEMENT" || depth > 50) return M3_IDENTITY;
    const hit = cache.get(e.id);
    if (hit) return hit;
    const m = mul(placement3(e.args[0], depth + 1), axis3(e.args[1]));
    cache.set(e.id, m);
    return m;
  };
  const placement = (r: unknown): Xf => planOf(placement3(r));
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
  /** Outline of a profile in its own plane (parametric profiles reduced to their bounding rectangle). */
  const profileOutline = (r: unknown): Pt[] | null => {
    const e = get(r);
    if (!e) return null;
    const exact = profile(r);
    if (exact) return exact;
    const dims: Record<string, [number, number]> = {
      IFCCIRCLEPROFILEDEF: [3, 3],
      IFCCIRCLEHOLLOWPROFILEDEF: [3, 3],
      IFCISHAPEPROFILEDEF: [3, 4],
      IFCLSHAPEPROFILEDEF: [4, 3],
      IFCUSHAPEPROFILEDEF: [4, 3],
      IFCTSHAPEPROFILEDEF: [4, 3],
      IFCCSHAPEPROFILEDEF: [4, 3],
      IFCZSHAPEPROFILEDEF: [4, 3],
      IFCRECTANGLEHOLLOWPROFILEDEF: [3, 4],
      IFCROUNDEDRECTANGLEPROFILEDEF: [3, 4],
    };
    const d = dims[e.type];
    if (!d) return null;
    const round_ = e.type.startsWith("IFCCIRCLE");
    const w = (num(e.args[d[0]]) ?? 0) * (round_ ? 2 : 1);
    const h = (num(e.args[d[1]]) ?? 0) * (round_ ? 2 : 1);
    const xf = axis(e.args[2]);
    return [
      [-w / 2, -h / 2],
      [w / 2, -h / 2],
      [w / 2, h / 2],
      [-w / 2, h / 2],
    ].map(([x, y]) => apply(xf, { x_ft: x, y_ft: y }));
  };
  /** Corner points (in the product's local frame) of the solids in a representation item. */
  const solidCorners = (r: unknown, depth = 0): V3[] => {
    const e = get(r);
    if (!e || depth > 10) return [];
    if (e.type === "IFCEXTRUDEDAREASOLID") {
      const pts = profileOutline(e.args[0]);
      const len = num(e.args[3]) ?? 0;
      if (!pts) return [];
      const dir = norm(vec(e.args[2], [0, 0, 1]));
      const pos = axis3(e.args[1]);
      return pts.flatMap((p) => [
        [p.x_ft, p.y_ft, 0],
        [p.x_ft + dir[0] * len, p.y_ft + dir[1] * len, dir[2] * len],
      ]).map((v) => apply3(pos, v as V3));
    }
    if (e.type === "IFCBOOLEANCLIPPINGRESULT" || e.type === "IFCBOOLEANRESULT") return solidCorners(e.args[1], depth + 1);
    if (e.type === "IFCMAPPEDITEM") {
      const map = get(e.args[0]);
      const target = get(e.args[1]);
      const rep = get(map?.args[1]);
      const m = mul(target ? operator(target) : M3_IDENTITY, axis3(map?.args[0]));
      return ((rep?.args[3] as unknown[]) ?? []).flatMap((it) => solidCorners(it, depth + 1)).map((v) => apply3(m, v));
    }
    return [];
  };
  const operator = (e: Entity): M3 => {
    const scale = num(e.args[3]) ?? 1;
    const z = vec(e.args[4], [0, 0, 1]);
    const m = frame(z, vec(e.args[0], [1, 0, 0]), coords(e.args[2]) as V3);
    return { r: m.r.map((row) => row.map((x) => x * scale)), t: m.t };
  };
  /** World-space corner points of a product's body. */
  const bodyCorners = (product: Entity): V3[] => {
    const shape = get(product.args[6]);
    const m = placement3(product.args[5]);
    const out: V3[] = [];
    for (const rep of (shape?.args[2] as unknown[]) ?? []) for (const it of (get(rep)?.args[3] as unknown[]) ?? []) out.push(...solidCorners(it));
    return out.map((v) => apply3(m, v));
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
  return { placement, placement3, footprint, bodyCorners };
}
