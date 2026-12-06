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
  constructor(public next: number) {}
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
      const ids = sprinklers(w, idx.schema, a, unit, rel);
      const parent = space ?? idx.buildingId;
      if (parent !== null) containers.set(parent, [...(containers.get(parent) ?? []), ...ids]);
    }
    if (space !== null) pset(w, [space], "FM_Compliance", areaProps(a));
    if (space !== null) pset(w, [space], "Pset_SpaceFireSafetyRequirements", spaceFireProps(a));
  }
  for (const [parent, ids] of containers) w.add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${gid()},$,'Proposed sprinklers',$,(${refs(ids)}),#${parent})`);
  if (idx.buildingId !== null) pset(w, [idx.buildingId], "FM_Compliance", buildingProps(model));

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
  const project = w.add(`IFCPROJECT(${gid()},$,${s(model.name)},$,$,$,$,(#${ctx}),#${units})`);
  const sitePl = w.add(`IFCLOCALPLACEMENT($,#${axis})`);
  const site = w.add(`IFCSITE(${gid()},$,'Site',$,$,#${sitePl},$,$,.ELEMENT.,$,$,$,$,$)`);
  const bldPl = w.add(`IFCLOCALPLACEMENT(#${sitePl},#${axis})`);
  const building = w.add(`IFCBUILDING(${gid()},$,${s(model.name)},$,$,#${bldPl},$,$,.ELEMENT.,$,$,$)`);
  const stPl = w.add(`IFCLOCALPLACEMENT(#${bldPl},#${axis})`);
  const storey = w.add(`IFCBUILDINGSTOREY(${gid()},$,'Ground floor',$,$,#${stPl},$,$,.ELEMENT.,0.)`);
  const storeys = [storey];
  let roofStorey: number | null = null;
  if (model.construction.roofHeight_ft) {
    roofStorey = w.add(`IFCBUILDINGSTOREY(${gid()},$,'Roof',$,$,#${stPl},$,$,.ELEMENT.,${f(model.construction.roofHeight_ft * unit)})`);
    storeys.push(roofStorey);
  }
  w.add(`IFCRELAGGREGATES(${gid()},$,$,$,#${project},(#${site}))`);
  w.add(`IFCRELAGGREGATES(${gid()},$,$,$,#${site},(#${building}))`);
  w.add(`IFCRELAGGREGATES(${gid()},$,$,$,#${building},(${refs(storeys)}))`);

  // Spaces side by side along X (positions are schematic, not a floor plan).
  const spaces: number[] = [];
  const inStorey: number[] = [];
  let x = 0;
  for (const a of model.areas) {
    const width = a.width_ft ?? (a.floorArea_ft2 ? Math.sqrt(a.floorArea_ft2) : 50);
    const p = w.add(`IFCCARTESIANPOINT((${f(x * unit)},0.,0.))`);
    const ax = w.add(`IFCAXIS2PLACEMENT3D(#${p},$,$)`);
    const pl = w.add(`IFCLOCALPLACEMENT(#${stPl},#${ax})`);
    const sp = w.add(`IFCSPACE(${gid()},$,${s(a.name)},$,$,#${pl},$,${s(a.occupancy ?? "")},.ELEMENT.,.INTERNAL.,$)`);
    spaces.push(sp);
    x += width + 10;
    const qs: number[] = [];
    if (a.floorArea_ft2) qs.push(w.add(`IFCQUANTITYAREA('NetFloorArea',$,$,${f(a.floorArea_ft2 / (FT_PER_M * FT_PER_M))},$)`));
    if (a.ceilingHeight_ft) qs.push(w.add(`IFCQUANTITYLENGTH('Height',$,$,${f(a.ceilingHeight_ft * unit)},$)`));
    if (qs.length) w.add(`IFCRELDEFINESBYPROPERTIES(${gid()},$,$,$,(#${sp}),#${w.add(`IFCELEMENTQUANTITY(${gid()},$,'Qto_SpaceBaseQuantities',$,$,(${refs(qs)}))`)})`);
    pset(w, [sp], "Pset_SpaceFireSafetyRequirements", spaceFireProps(a));
    pset(w, [sp], "FM_Compliance", areaProps(a));
    if (a.proposedSprinklers?.length) {
      const ids = sprinklers(w, "IFC4", a, unit, pl);
      w.add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${gid()},$,'Sprinklers',$,(${refs(ids)}),#${sp})`);
    }
  }
  if (spaces.length) w.add(`IFCRELAGGREGATES(${gid()},$,$,$,#${storey},(${refs(spaces)}))`);

  const roofPl = w.add(`IFCLOCALPLACEMENT(#${bldPl},#${axis})`);
  const roof = w.add(`IFCROOF(${gid()},$,'Roof',$,$,#${roofPl},$,$,.FLAT_ROOF.)`);
  inStorey.push(roof);
  const roofProps: Prop[] = [];
  if (model.construction.roof.windRatingClass) roofProps.push(["FM_WindRating", label(`Class 1-${model.construction.roof.windRatingClass}`)]);
  if (model.construction.roof.hailRating) roofProps.push(["FM_HailRating", label(model.construction.roof.hailRating)]);
  pset(w, [roof], "FM_Compliance", roofProps);

  for (const t of model.transformers) {
    const pl = w.add(`IFCLOCALPLACEMENT(#${sitePl},#${axis})`);
    const tx = w.add(`IFCTRANSFORMER(${gid()},$,${s(t.name)},$,$,#${pl},$,$,$)`);
    w.add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${gid()},$,$,$,(#${tx}),#${site})`);
    pset(w, [tx], "FM_Compliance", [
      ["Fluid", label(t.fluid)],
      ["Volume_gal", real(t.volume_gal)],
      ["DistanceToBuilding_ft", real(t.distanceToBuilding_ft)],
      ["AdjacentWall", label(t.adjacentWall)],
    ]);
  }
  w.add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${gid()},$,$,$,(${refs(inStorey)}),#${roofStorey ?? storey})`);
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

/** Sprinkler terminals at the proposed positions, 1 ft below the ceiling. */
function sprinklers(w: Writer, schema: IfcIndex["schema"], a: Area, unit: number, relativeTo: number | null): number[] {
  const z = Math.max(0, (a.ceilingHeight_ft ?? 10) - 1);
  const type = a.sprinkler?.sprinklerType ?? "standard-spray";
  const ids: number[] = [];
  for (const [n, p] of (a.proposedSprinklers ?? []).entries()) {
    const pt = w.add(`IFCCARTESIANPOINT((${f(p.x_ft * unit)},${f(p.y_ft * unit)},${f(z * unit)}))`);
    const ax = w.add(`IFCAXIS2PLACEMENT3D(#${pt},$,$)`);
    const pl = w.add(`IFCLOCALPLACEMENT(${relativeTo !== null ? `#${relativeTo}` : "$"},#${ax})`);
    const name = s(`SPR-${n + 1}`);
    const desc = s(`Proposed ${type} sprinkler (FM Standards Checker)`);
    ids.push(
      schema === "IFC2X3"
        ? w.add(`IFCFLOWTERMINAL(${gid()},$,${name},${desc},'Sprinkler',#${pl},$,$)`)
        : w.add(`IFCFIRESUPPRESSIONTERMINAL(${gid()},$,${name},${desc},$,#${pl},$,$,.SPRINKLER.)`),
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

type Prop = [string, string | null];

function pset(w: Writer, objects: number[], name: string, props: Prop[]) {
  const ids = props.filter(([, v]) => v !== null).map(([k, v]) => w.add(`IFCPROPERTYSINGLEVALUE(${s(k)},$,${v},$)`));
  if (!ids.length) return;
  const set = w.add(`IFCPROPERTYSET(${gid()},$,${s(name)},$,(${refs(ids)}))`);
  w.add(`IFCRELDEFINESBYPROPERTIES(${gid()},$,$,$,(${refs(objects)}),#${set})`);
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
