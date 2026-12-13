import { bbox, pointInPolygon, polygonArea, type Pt } from "../geometry";
import { emptyArea, emptyModel, type BuildingModel } from "../model";
import { guessOccupancy } from "./ifc";

/**
 * Floor plans from vector PDFs (CAD/BIM sheet exports).
 *
 * Rooms are read from closed outlines (room boundaries, area plans, colour
 * fills) and named from the text inside them. Wall-only drawings without
 * closed outlines can't be turned into rooms reliably, and scanned (raster)
 * PDFs carry no vectors at all; both are reported in the notes.
 */

/** What the PDF reader extracts from one page, in PDF points with y up. */
export interface PdfVectors {
  /** Closed sub-paths, already transformed to page space. */
  polygons: { x: number; y: number }[][];
  /** Text runs: left baseline position, font size and width. */
  texts: { str: string; x: number; y: number; size: number; width: number }[];
  /** Page width and height. */
  page: { width: number; height: number };
}

export interface DrawingScale {
  /** Feet of building per PDF point. */
  ftPerPt: number;
  label: string;
}

export const COMMON_SCALES: DrawingScale[] = [
  { label: '1/32" = 1\'-0"', ftPerPt: ftPerPtImperial(1 / 32, 1) },
  { label: '1/16" = 1\'-0"', ftPerPt: ftPerPtImperial(1 / 16, 1) },
  { label: '3/32" = 1\'-0"', ftPerPt: ftPerPtImperial(3 / 32, 1) },
  { label: '1/8" = 1\'-0"', ftPerPt: ftPerPtImperial(1 / 8, 1) },
  { label: '3/16" = 1\'-0"', ftPerPt: ftPerPtImperial(3 / 16, 1) },
  { label: '1/4" = 1\'-0"', ftPerPt: ftPerPtImperial(1 / 4, 1) },
  { label: "1:500", ftPerPt: ftPerPtMetric(500) },
  { label: "1:200", ftPerPt: ftPerPtMetric(200) },
  { label: "1:100", ftPerPt: ftPerPtMetric(100) },
  { label: "1:50", ftPerPt: ftPerPtMetric(50) },
];

function ftPerPtImperial(paperIn: number, realFt: number) {
  return realFt / (paperIn * 72);
}
function ftPerPtMetric(ratio: number) {
  return (ratio / 72) / 12; // 1 pt of paper = 1/72 in; times the ratio, in feet
}

/** Find a drawing scale written on the sheet ("SCALE: 1/8" = 1'-0"", "1:100"). */
export function detectScale(texts: string[]): DrawingScale | null {
  const all = texts.join("  ").replace(/[“”″]/g, '"').replace(/[‘’′]/g, "'");
  const imp = /(\d+(?:\s*\/\s*\d+)?|\d*\.\d+)\s*"\s*=\s*(\d+)\s*'(?:\s*-?\s*(\d+)\s*"?)?/.exec(all);
  if (imp) {
    const [n, d] = imp[1].split("/").map((s) => Number(s.trim()));
    const paperIn = d ? n / d : n;
    const realFt = Number(imp[2]) + (imp[3] ? Number(imp[3]) / 12 : 0);
    if (paperIn > 0 && realFt > 0) return { ftPerPt: ftPerPtImperial(paperIn, realFt), label: `${imp[1].replace(/\s/g, "")}" = ${imp[2]}'${imp[3] ? `-${imp[3]}"` : ""}` };
  }
  const met = /\b1\s*:\s*(\d{2,4})\b/.exec(all);
  if (met) return { ftPerPt: ftPerPtMetric(Number(met[1])), label: `1:${met[1]}` };
  return null;
}

/** "1,200 SF", "1200 sq ft", "111.5 m²" → ft². */
function areaLabel(s: string): number | null {
  const ft = /([\d,]+(?:\.\d+)?)\s*(?:SF|S\.F\.|SQ\.?\s*FT\.?|FT²|FT2)\b/i.exec(s);
  if (ft) return Number(ft[1].replace(/,/g, ""));
  const m = /([\d,]+(?:\.\d+)?)\s*(?:M²|M2|SQ\.?\s*M)\b/i.exec(s);
  if (m) return Number(m[1].replace(/,/g, "")) * 10.7639;
  return null;
}

type Label = { str: string; x: number; y: number; size: number; width: number };

/** Join text runs that sit on one line next to each other ("ELECTRICAL" "ROOM"). */
function mergeRuns(texts: PdfVectors["texts"]): Label[] {
  const runs = texts.filter((t) => t.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  const out: Label[] = [];
  for (const t of runs) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.y - t.y) < t.size * 0.3 && t.x - (last.x + last.width) < t.size * 0.8 && t.x >= last.x) {
      last.str = `${last.str}${t.x - (last.x + last.width) > t.size * 0.1 ? " " : ""}${t.str}`.replace(/\s+/g, " ");
      last.width = t.x + t.width - last.x;
    } else out.push({ ...t, str: t.str.trim() });
  }
  return out;
}

const isRoomName = (s: string) => /[A-Za-z]{2,}/.test(s) && !/scale|plan\b|level\b|sheet|north|^\d+'|'-|"/i.test(s) && areaLabel(s) === null && s.length <= 40;
const isRoomNumber = (s: string) => /^[A-Z]?\d{1,4}[A-Z]?$/i.test(s.trim());

export interface PdfPlanResult {
  model: BuildingModel;
  notes: string[];
  scale: DrawingScale & { source: "sheet" | "area-labels" | "chosen" | "assumed" };
  rooms: number;
}

/**
 * Turn the vectors of one page into a building model: one area per labelled
 * closed outline, positioned on the plan, sized at the drawing scale.
 */
export function planFromVectors(v: PdfVectors, name: string, chosen?: DrawingScale | null): PdfPlanResult {
  const notes: string[] = [];
  const labels = mergeRuns(v.texts);
  // Unique closed outlines bigger than a symbol, smallest first so labels go to the innermost room.
  const seen = new Set<string>();
  const polys = v.polygons
    .map((p) => (p.length > 1 && Math.hypot(p[0].x - p[p.length - 1].x, p[0].y - p[p.length - 1].y) < 0.01 ? p.slice(0, -1) : p))
    .filter((p) => p.length >= 3)
    .map((p) => ({ pts: p.map((q) => ({ x_ft: q.x, y_ft: q.y })), area: Math.abs(polygonArea(p.map((q) => ({ x_ft: q.x, y_ft: q.y })))) }))
    .filter((p) => p.area > 400) // ~20 x 20 pt: smaller is a symbol, not a room
    .filter((p) => {
      const b = bbox(p.pts);
      const k = [b.x0, b.y0, b.x1, b.y1, p.area].map((n) => Math.round(n)).join(",");
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => a.area - b.area);

  const rooms = new Map<number, Label[]>();
  for (const l of labels) {
    const at: Pt = { x_ft: l.x + l.width / 2, y_ft: l.y + l.size * 0.35 };
    const i = polys.findIndex((p) => pointInPolygon(at, p.pts));
    if (i >= 0) rooms.set(i, [...(rooms.get(i) ?? []), l]);
  }

  // Scale: on the sheet, else from a room's area label, else the user's choice, else a common default.
  const sheet = detectScale(labels.map((l) => l.str));
  let scale: PdfPlanResult["scale"];
  if (chosen) scale = { ...chosen, source: "chosen" };
  else if (sheet) scale = { ...sheet, source: "sheet" };
  else {
    const fromArea = [...rooms.entries()]
      .map(([i, ls]) => ls.map((l) => areaLabel(l.str)).find((a) => a) && { a: ls.map((l) => areaLabel(l.str)).find((a) => a)!, pt2: polys[i].area })
      .find(Boolean);
    scale = fromArea
      ? { ftPerPt: Math.sqrt(fromArea.a / fromArea.pt2), label: "from room area labels", source: "area-labels" }
      : { ...COMMON_SCALES[3], source: "assumed" };
  }
  const k = scale.ftPerPt;

  const model = emptyModel(name);
  let n = 0;
  const unnamed = polys.length - rooms.size;
  for (const [i, ls] of [...rooms.entries()].sort((a, b) => b[1][0].y - a[1][0].y || a[1][0].x - b[1][0].x)) {
    const nameLabel = ls.filter((l) => isRoomName(l.str)).sort((a, b) => b.size - a.size)[0];
    if (!nameLabel) continue;
    const number = ls.find((l) => isRoomNumber(l.str));
    const roomName = titleCase(number ? `${number.str.trim()} — ${nameLabel.str}` : nameLabel.str);
    const ft = polys[i].pts.map((p) => ({ x_ft: p.x_ft * k, y_ft: p.y_ft * k }));
    const b = bbox(ft);
    const a = emptyArea(`pdf-${++n}`, roomName);
    a.footprint = ft.map((p) => ({ x_ft: round(p.x_ft - b.x0), y_ft: round(p.y_ft - b.y0) }));
    a.plan = { x_ft: round(b.x0), y_ft: round(b.y0), rotation_deg: 0 };
    a.floorArea_ft2 = Math.round(polys[i].area * k * k);
    a.width_ft = round(b.x1 - b.x0);
    a.length_ft = round(b.y1 - b.y0);
    a.occupancy = guessOccupancy(nameLabel.str);
    const stated = ls.map((l) => areaLabel(l.str)).find((x) => x);
    if (stated && Math.abs(stated - a.floorArea_ft2) / stated > 0.1)
      notes.push(`${roomName}: drawn ${a.floorArea_ft2.toLocaleString("en-US")} ft² but labelled ${Math.round(stated).toLocaleString("en-US")} ft² — check the scale.`);
    model.areas.push(a);
  }

  // Put the plan origin at the drawing's lower-left corner rather than the sheet's.
  if (model.areas.length) {
    const ox = Math.min(...model.areas.map((r) => r.plan!.x_ft));
    const oy = Math.min(...model.areas.map((r) => r.plan!.y_ft));
    for (const r of model.areas) r.plan = { x_ft: round(r.plan!.x_ft - ox), y_ft: round(r.plan!.y_ft - oy), rotation_deg: 0 };
  }

  if (!polys.length)
    notes.push(
      v.texts.length
        ? "No closed room outlines found on the page. Export the plan with room boundaries or colour fills turned on (e.g. an area plan), or use IFC."
        : "The page has no vector drawing or text — it looks like a scan. Export a vector PDF from CAD/BIM, or use IFC.",
    );
  else if (!model.areas.length) notes.push(`Found ${polys.length} closed outlines but none had a room name inside.`);
  else {
    notes.push(`Read ${model.areas.length} rooms from labelled outlines on the plan.`);
    if (unnamed > 0) notes.push(`Ignored ${unnamed} closed outlines with no room name inside (building outline, furniture, symbols).`);
  }
  notes.push(
    scale.source === "sheet"
      ? `Drawing scale ${scale.label}, read from the sheet.`
      : scale.source === "area-labels"
        ? "Drawing scale worked out from the room area labels."
        : scale.source === "chosen"
          ? `Drawing scale ${scale.label}, as chosen.`
          : `No drawing scale on the sheet; assumed ${scale.label}. Pick the right scale on the Import tab if sizes look wrong.`,
  );
  notes.push("PDF plans have no ceiling heights, sprinklers, construction or water supply data; answer those in the fix plan or on the Model tab.");
  return { model, notes, scale, rooms: model.areas.length };
}

const round = (x: number) => Math.round(x * 100) / 100;
const titleCase = (s: string) => (s === s.toUpperCase() ? s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : s);
