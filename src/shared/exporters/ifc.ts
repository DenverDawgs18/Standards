import { indexIfc, type IfcIndex } from "../importers/ifc";
import type { Area, BuildingModel } from "../model";

/**
 * IFC export of a (possibly remediated) building model.
 *
 * - With the original IFC text, new entities are appended to it: proposed
 *   sprinkler terminals placed in their spaces, and FM_Compliance property sets.
 *   Nothing already in the file is changed or removed.
 * - Without one (JSON-sourced models), a minimal IFC4 file is generated:
 *   project, site, building, one storey, a space per area, sprinklers, roof,
 *   transformers.
 *
 * Either way the full model is stored as FM_Compliance.ModelJSON on the
 * building, so importing the exported file restores everything exactly.
 */
export function exportIfc(model: BuildingModel, original?: string | null): string {
  return original ? augment(model, original) : generate(model);
}

const FT_PER_M = 3.28084;

class Writer {
  lines: string[] = [];
  /** OwnerHistory reference written into rooted entities ("$" where the schema allows it). */
  oh = "$";
  /** Context for body geometry; no geometry is written without one. */
  ctx: number | null = null;
  private shapes = new Map<string, number>();
  constructor(public next: number) {}
  /** Reusable representation map for a shape, keyed by its description. */
  map(key: string, make: () => number): number {
    let id = this.shapes.get(key);
    if (id === undefined) this.shapes.set(key, (id = make()));
    return id;
  }
  add(entity: string): number {
    const id = this.next++;
    this.lines.push(`#${id}=${entity};`);
    return id;
  }
}

// ------------------------------------------------------------ augment

const MARKER = "/* Added by FM Standards Checker: proposed changes and FM_Compliance data */";

function augment(model: BuildingModel, original: string): string {
  // Re-exporting a file this app already exported: replace the earlier block instead of stacking another.
  const prev = original.indexOf(MARKER);
  const text = prev >= 0 ? original.slice(0, prev) + original.slice(original.indexOf("ENDSEC;", prev)) : original;
  const idx = indexIfc(text);
  const w = new Writer(idx.maxId + 1);
  if (idx.ownerHistory !== null) w.oh = `#${idx.ownerHistory}`;
  w.ctx = idx.bodyContext;
  const unit = 1 / idx.lengthToFt; // feet -> file length unit

  const spaceFor = (a: Area): number | null => {
    const m = /^space-(\d+)$/.exec(a.id);
    return m && idx.spaceIds.has(Number(m[1])) ? Number(m[1]) : null;
  };

  const containers = new Map<number, number[]>();
  for (const a of model.areas) {
    const space = spaceFor(a);
    if (a.proposedSprinklers?.length) {
      const rel = space !== null ? idx.spacePlacement.get(space) ?? null : null;
      const ids = [...sprinklers(w, idx.schema, a, unit, rel), ...pipes(w, idx.schema, a, unit, rel)];
      const parent = space ?? idx.buildingId;
      if (parent !== null) containers.set(parent, [...(containers.get(parent) ?? []), ...ids]);
    }
    // Property set names must be unique per object: never duplicate a set the file already has.
    const taken = (id: number, name: string) => idx.psetNames.get(id)?.has(name) ?? false;
    if (space !== null) pset(w, [space], taken(space, "FM_Compliance") ? "FM_Compliance_Proposed" : "FM_Compliance", areaProps(a));
    if (space !== null && !taken(space, "Pset_SpaceFireSafetyRequirements")) pset(w, [space], "Pset_SpaceFireSafetyRequirements", spaceFireProps(a));
  }
  for (const [parent, ids] of containers) w.add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${gid()},${w.oh},'Proposed sprinklers',$,(${refs(ids)}),#${parent})`);
  if (idx.buildingId !== null)
    pset(w, [idx.buildingId], idx.psetNames.get(idx.buildingId)?.has("FM_Compliance") ? "FM_Compliance_Proposed" : "FM_Compliance", buildingProps(model));

  const at = text.lastIndexOf("ENDSEC;");
  if (at < 0) throw new Error("Original IFC has no DATA section end.");
  const head = text.slice(0, at).replace(/\s*$/, "\n");
  return `${prev >= 0 ? head : stampHeader(head)}${MARKER}\n${w.lines.join("\n")}\n${text.slice(at)}`;
}

function stampHeader(text: string): string {
  return text.replace(/FILE_DESCRIPTION\s*\(\s*\(/, (m) => `${m}'Modified by FM Standards Checker ${new Date().toISOString().slice(0, 10)}',`);
}

// ------------------------------------------------------------ generate

function generate(model: BuildingModel): string {
  const w = new Writer(1);
  const unit = 1 / FT_PER_M; // feet -> metres
  const len = w.add("IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)");
  const area = w.add("IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)");
  const units = w.add(`IFCUNITASSIGNMENT((#${len},#${area}))`);
  const origin = w.add("IFCCARTESIANPOINT((0.,0.,0.))");
  const axis = w.add(`IFCAXIS2PLACEMENT3D(#${origin},$,$)`);
  const ctx = w.add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#${axis},$)`);
  w.ctx = w.add(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#${ctx},$,.MODEL_VIEW.,$)`);
  const project = w.add(`IFCPROJECT(${gid()},${w.oh},${s(model.name)},$,$,$,$,(#${ctx}),#${units})`);
  const sitePl = w.add(`IFCLOCALPLACEMENT($,#${axis})`);
  const site = w.add(`IFCSITE(${gid()},${w.oh},'Site',$,$,#${sitePl},$,$,.ELEMENT.,$,$,$,$,$)`);
  const bldPl = w.add(`IFCLOCALPLACEMENT(#${sitePl},#${axis})`);
  const building = w.add(`IFCBUILDING(${gid()},${w.oh},${s(model.name)},$,$,#${bldPl},$,$,.ELEMENT.,$,$,$)`);
  const stPl = w.add(`IFCLOCALPLACEMENT(#${bldPl},#${axis})`);
  const storey = w.add(`IFCBUILDINGSTOREY(${gid()},${w.oh},'Ground floor',$,$,#${stPl},$,$,.ELEMENT.,0.)`);
  const storeys = [storey];
  let roofStorey: number | null = null;
  if (model.construction.roofHeight_ft) {
    roofStorey = w.add(`IFCBUILDINGSTOREY(${gid()},${w.oh},'Roof',$,$,#${stPl},$,$,.ELEMENT.,${f(model.construction.roofHeight_ft * unit)})`);
    storeys.push(roofStorey);
  }
  w.add(`IFCRELAGGREGATES(${gid()},${w.oh},$,$,#${project},(#${site}))`);
  w.add(`IFCRELAGGREGATES(${gid()},${w.oh},$,$,#${site},(#${building}))`);
  w.add(`IFCRELAGGREGATES(${gid()},${w.oh},$,$,#${building},(${refs(storeys)}))`);

  // Spaces side by side along X (positions are schematic, not a floor plan).
  const spaces: number[] = [];
  const inStorey: number[] = [];
  let x = 0;
  for (const a of model.areas) {
    const width = a.width_ft ?? (a.floorArea_ft2 ? Math.sqrt(a.floorArea_ft2) : 50);
    const p = w.add(`IFCCARTESIANPOINT((${f(x * unit)},0.,0.))`);
    const ax = w.add(`IFCAXIS2PLACEMENT3D(#${p},$,$)`);
    const pl = w.add(`IFCLOCALPLACEMENT(#${stPl},#${ax})`);
    const sp = w.add(`IFCSPACE(${gid()},${w.oh},${s(a.name)},$,$,#${pl},$,${s(a.occupancy ?? "")},.ELEMENT.,.INTERNAL.,$)`);
    spaces.push(sp);
    x += width + 10;
    const qs: number[] = [];
    if (a.floorArea_ft2) qs.push(w.add(`IFCQUANTITYAREA('NetFloorArea',$,$,${f(a.floorArea_ft2 / (FT_PER_M * FT_PER_M))},$)`));
    if (a.ceilingHeight_ft) qs.push(w.add(`IFCQUANTITYLENGTH('Height',$,$,${f(a.ceilingHeight_ft * unit)},$)`));
    if (qs.length) w.add(`IFCRELDEFINESBYPROPERTIES(${gid()},${w.oh},$,$,(#${sp}),#${w.add(`IFCELEMENTQUANTITY(${gid()},${w.oh},'Qto_SpaceBaseQuantities',$,$,(${refs(qs)}))`)})`);
    pset(w, [sp], "Pset_SpaceFireSafetyRequirements", spaceFireProps(a));
    pset(w, [sp], "FM_Compliance", areaProps(a));
    if (a.proposedSprinklers?.length) {
      const ids = [...sprinklers(w, "IFC4", a, unit, pl), ...pipes(w, "IFC4", a, unit, pl)];
      w.add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${gid()},${w.oh},'Sprinklers and piping',$,(${refs(ids)}),#${sp})`);
    }
  }
  if (spaces.length) w.add(`IFCRELAGGREGATES(${gid()},${w.oh},$,$,#${storey},(${refs(spaces)}))`);

  const roofPl = w.add(`IFCLOCALPLACEMENT(#${bldPl},#${axis})`);
  const roof = w.add(`IFCROOF(${gid()},${w.oh},'Roof',$,$,#${roofPl},$,$,.FLAT_ROOF.)`);
  inStorey.push(roof);
  const roofProps: Prop[] = [];
  if (model.construction.roof.windRatingClass) roofProps.push(["FM_WindRating", label(`Class 1-${model.construction.roof.windRatingClass}`)]);
  if (model.construction.roof.hailRating) roofProps.push(["FM_HailRating", label(model.construction.roof.hailRating)]);
  pset(w, [roof], "FM_Compliance", roofProps);

  for (const t of model.transformers) {
    const pl = w.add(`IFCLOCALPLACEMENT(#${sitePl},#${axis})`);
    const tx = w.add(`IFCTRANSFORMER(${gid()},${w.oh},${s(t.name)},$,$,#${pl},$,$,$)`);
    w.add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${gid()},${w.oh},$,$,(#${tx}),#${site})`);
    pset(w, [tx], "FM_Compliance", [
      ["Fluid", label(t.fluid)],
      ["Volume_gal", real(t.volume_gal)],
      ["DistanceToBuilding_ft", real(t.distanceToBuilding_ft)],
      ["AdjacentWall", label(t.adjacentWall)],
    ]);
  }
  w.add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${gid()},${w.oh},$,$,(${refs(inStorey)}),#${roofStorey ?? storey})`);
  pset(w, [building], "FM_Compliance", buildingProps(model));

  const date = new Date().toISOString().slice(0, 19);
  return [
    "ISO-10303-21;",
    "HEADER;",
    "FILE_DESCRIPTION(('ViewDefinition [ReferenceView]','Generated by FM Standards Checker'),'2;1');",
    `FILE_NAME(${s(`${model.name}.ifc`)},'${date}',(''),(''),'FM Standards Checker','FM Standards Checker','');`,
    "FILE_SCHEMA(('IFC4'));",
    "ENDSEC;",
    "DATA;",
    ...w.lines,
    "ENDSEC;",
    "END-ISO-10303-21;",
    "",
  ].join("\n");
}

// ------------------------------------------------------------ shared pieces

/** Height of branch-line centrelines below the ceiling (ft). */
const PIPE_DROP_FT = 0.6;
/** Sprinkler deflector below the ceiling (ft); the body reaches up to the branch line. */
const HEAD_DROP_FT = 1;

/** Sprinkler terminals at the proposed positions, 1 ft below the ceiling (or below the obstruction they sit under). */
function sprinklers(w: Writer, schema: IfcIndex["schema"], a: Area, unit: number, relativeTo: number | null): number[] {
  const ceiling = a.ceilingHeight_ft ?? 10;
  const type = a.sprinkler?.sprinklerType ?? "standard-spray";
  const ids: number[] = [];
  const bottoms = new Map((a.obstructions ?? []).map((o) => [o.name ?? o.kind, o.bottom_ft]));
  for (const [n, p] of (a.proposedSprinklers ?? []).entries()) {
    const under = p.below ? bottoms.get(p.below) : null;
    const z = Math.max(0, under != null ? under - 0.5 : ceiling - HEAD_DROP_FT);
    const pl = placement(w, relativeTo, [p.x_ft * unit, p.y_ft * unit, z * unit]);
    const name = s(`SPR-${n + 1}`);
    const desc = s(`Proposed ${type} sprinkler${p.below ? ` below ${p.below}` : ""} (FM Standards Checker)`);
    // Body: a 2.5 in diameter cylinder from the deflector up to the branch line (or 0.5 ft under an obstruction).
    const rise = under != null ? 0.4 : HEAD_DROP_FT - PIPE_DROP_FT;
    const rep = body(w, `head:${rise}`, 1.25 / 12 * unit, rise * unit);
    ids.push(
      schema === "IFC2X3"
        ? w.add(`IFCFLOWTERMINAL(${gid()},${w.oh},${name},${desc},'Sprinkler',#${pl},${rep},$)`)
        : w.add(`IFCFIRESUPPRESSIONTERMINAL(${gid()},${w.oh},${name},${desc},$,#${pl},${rep},$,.SPRINKLER.)`),
    );
  }
  if (ids.length && a.sprinkler) {
    const props: Prop[] = [
      ["SprinklerType", label(a.sprinkler.sprinklerType)],
      ["SystemType", label(a.sprinkler.systemType)],
      ["KFactor", real(a.sprinkler.kFactor)],
      ["TemperatureRating_F", real(a.sprinkler.temperatureRating_F)],
      ["Status", label("Proposed")],
    ];
    pset(w, ids, "FM_Compliance", props);
  }
  return ids;
}

/** Proposed branch lines, cross main and riser as pipe segments with circular bodies. */
function pipes(w: Writer, schema: IfcIndex["schema"], a: Area, unit: number, relativeTo: number | null): number[] {
  const z = Math.max(0, (a.ceilingHeight_ft ?? 10) - PIPE_DROP_FT);
  const ids: number[] = [];
  for (const [n, p] of (a.proposedPipes ?? []).entries()) {
    const r = (p.size_in / 2 / 12) * unit;
    const name = s(`${p.kind === "branch" ? "BL" : p.kind === "cross-main" ? "CM" : "RS"}-${n + 1}`);
    const desc = s(`Proposed ${p.size_in} in ${p.kind.replace("-", " ")} (FM Standards Checker)`);
    let pl: number, length: number;
    if (p.kind === "riser") {
      pl = placement(w, relativeTo, [p.x1_ft * unit, p.y1_ft * unit, 0], [0, 0, 1], [1, 0, 0]);
      length = z;
    } else {
      const dx = p.x2_ft - p.x1_ft, dy = p.y2_ft - p.y1_ft;
      length = Math.hypot(dx, dy);
      if (length < 1e-6) continue;
      const d: [number, number, number] = [dx / length, dy / length, 0];
      pl = placement(w, relativeTo, [p.x1_ft * unit, p.y1_ft * unit, z * unit], d, [0, 0, 1]);
    }
    const rep = body(w, null, r, length * unit);
    ids.push(
      schema === "IFC2X3"
        ? w.add(`IFCFLOWSEGMENT(${gid()},${w.oh},${name},${desc},'Pipe',#${pl},${rep},$)`)
        : w.add(`IFCPIPESEGMENT(${gid()},${w.oh},${name},${desc},$,#${pl},${rep},$,.RIGIDSEGMENT.)`),
    );
    pset(w, [ids[ids.length - 1]], "FM_Compliance", [
      ["PipeKind", label(p.kind)],
      ["NominalDiameter_in", real(p.size_in)],
      ["Length_ft", real(p.kind === "riser" ? z : length)],
      ["Status", label("Proposed")],
    ]);
  }
  return ids;
}

function placement(w: Writer, relativeTo: number | null, at: number[], axis?: number[], ref?: number[]): number {
  const pt = w.add(`IFCCARTESIANPOINT((${at.map(f).join(",")}))`);
  const dir = (v?: number[]) => (v ? `#${w.add(`IFCDIRECTION((${v.map(f).join(",")}))`)}` : "$");
  const ax = w.add(`IFCAXIS2PLACEMENT3D(#${pt},${dir(axis)},${dir(ref)})`);
  return w.add(`IFCLOCALPLACEMENT(${relativeTo !== null ? `#${relativeTo}` : "$"},#${ax})`);
}

/**
 * A circular-profile extrusion along local +Z, as a product shape ("$" when the
 * file has no 3D context). Shapes with a key are shared via a representation map.
 */
function body(w: Writer, key: string | null, radius: number, depth: number): string {
  if (w.ctx === null || depth <= 0) return "$";
  const solid = () => {
    const o2 = w.add("IFCCARTESIANPOINT((0.,0.))");
    const prof = w.add(`IFCCIRCLEPROFILEDEF(.AREA.,$,#${w.add(`IFCAXIS2PLACEMENT2D(#${o2},$)`)},${f(radius)})`);
    const o3 = w.add("IFCCARTESIANPOINT((0.,0.,0.))");
    const up = w.add("IFCDIRECTION((0.,0.,1.))");
    return w.add(`IFCEXTRUDEDAREASOLID(#${prof},#${w.add(`IFCAXIS2PLACEMENT3D(#${o3},$,$)`)},#${up},${f(depth)})`);
  };
  let item: number;
  let kind = "SweptSolid";
  if (key) {
    const map = w.map(key, () => {
      const rep = w.add(`IFCSHAPEREPRESENTATION(#${w.ctx},'Body','SweptSolid',(#${solid()}))`);
      const o = w.add(`IFCAXIS2PLACEMENT3D(#${w.add("IFCCARTESIANPOINT((0.,0.,0.))")},$,$)`);
      return w.add(`IFCREPRESENTATIONMAP(#${o},#${rep})`);
    });
    const op = w.add(`IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,#${w.add("IFCCARTESIANPOINT((0.,0.,0.))")},$,$)`);
    item = w.add(`IFCMAPPEDITEM(#${map},#${op})`);
    kind = "MappedRepresentation";
  } else item = solid();
  const rep = w.add(`IFCSHAPEREPRESENTATION(#${w.ctx},'Body','${kind}',(#${item}))`);
  return `#${w.add(`IFCPRODUCTDEFINITIONSHAPE($,$,(#${rep}))`)}`;
}

type Prop = [string, string | null];

function pset(w: Writer, objects: number[], name: string, props: Prop[]) {
  const ids = props.filter(([, v]) => v !== null).map(([k, v]) => w.add(`IFCPROPERTYSINGLEVALUE(${s(k)},$,${v},$)`));
  if (!ids.length) return;
  const set = w.add(`IFCPROPERTYSET(${gid()},${w.oh},${s(name)},$,(${refs(ids)}))`);
  w.add(`IFCRELDEFINESBYPROPERTIES(${gid()},${w.oh},$,$,(${refs(objects)}),#${set})`);
}

function spaceFireProps(a: Area): Prop[] {
  return [
    ["SprinklerProtection", bool(a.sprinklered)],
    ["FireHazardCategory", label(a.hazardCategory)],
  ];
}

function areaProps(a: Area): Prop[] {
  const sp = a.sprinkler;
  return [
    ["HazardCategory", label(a.hazardCategory)],
    ["Occupancy", label(a.occupancy)],
    ["Sprinklered", bool(a.sprinklered)],
    ["SprinklerType", label(sp?.sprinklerType)],
    ["SystemType", label(sp?.systemType)],
    ["DesignDensity_gpm_ft2", real(sp?.designDensity_gpm_ft2)],
    ["DesignArea_ft2", real(sp?.designArea_ft2)],
    ["MaxSpacing_ft", real(sp?.maxSpacing_ft)],
    ["MaxCoveragePerSprinkler_ft2", real(sp?.maxCoveragePerSprinkler_ft2)],
    ["ProposedSprinklerCount", a.proposedSprinklers?.length ? `IFCINTEGER(${a.proposedSprinklers.length})` : null],
    ["SmokeDetection", bool(a.smokeDetection)],
    ["StorageHeight_ft", real(a.storage?.height_ft)],
    ["InRackSprinklers", bool(a.storage?.inRackSprinklers)],
  ];
}

function buildingProps(m: BuildingModel): Prop[] {
  return [
    ["ExportedBy", label("FM Standards Checker")],
    ["ExportedAt", label(new Date().toISOString())],
    ["ModelJSON", `IFCTEXT(${s(JSON.stringify(m))})`],
  ];
}

// ------------------------------------------------------------ STEP encoding

/** STEP string literal: quotes doubled, backslashes escaped, non-ASCII as \X2\. */
export function s(v: string): string {
  let out = "";
  for (const ch of v) {
    const c = ch.codePointAt(0)!;
    if (ch === "'") out += "''";
    else if (ch === "\\") out += "\\\\";
    else if (c >= 32 && c < 127) out += ch;
    else {
      const units = c > 0xffff ? [0xd800 + ((c - 0x10000) >> 10), 0xdc00 + ((c - 0x10000) & 0x3ff)] : [c];
      out += `\\X2\\${units.map((u) => u.toString(16).toUpperCase().padStart(4, "0")).join("")}\\X0\\`;
    }
  }
  return `'${out}'`;
}

const f = (n: number) => {
  const r = Math.round(n * 1e4) / 1e4;
  return Number.isInteger(r) ? `${r}.` : String(r);
};
const label = (v: string | null | undefined) => (v ? `IFCLABEL(${s(v)})` : null);
const real = (v: number | null | undefined) => (v === null || v === undefined ? null : `IFCREAL(${f(v)})`);
const bool = (v: boolean | null | undefined) => (v === null || v === undefined ? null : `IFCBOOLEAN(.${v ? "T" : "F"}.)`);
const refs = (ids: number[]) => ids.map((i) => `#${i}`).join(",");

const B64 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";
/** Random IFC GlobalId (22 chars of IFC base64). */
function gid(): string {
  let out = B64[Math.floor(Math.random() * 4)];
  for (let i = 1; i < 22; i++) out += B64[Math.floor(Math.random() * 64)];
  return `'${out}'`;
}
