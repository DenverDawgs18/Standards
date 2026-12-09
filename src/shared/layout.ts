import { OBSTRUCTION, SPACING } from "./criteria";
import { bbox, centroid, clipToRect, distanceToPolygon, dominantAngle, extents, pointInPolygon, polygonArea, rectangle, rotate, type Pt } from "./geometry";
import type { Area, HazardCategory, Obstruction, Sprinkler } from "./model";

export type LayoutBasis = "geometry" | "dimensions" | "assumed";

export interface SprinklerLayout {
  /** Where the room shape came from: IFC geometry, entered width × length, or a guess from floor area. */
  basis: LayoutBasis;
  /** Length ÷ width used when the shape was guessed. */
  assumedAspect?: number;
  /** Room outline the layout was made for (same coordinates as positions). */
  outline: Pt[];
  width_ft: number;
  length_ft: number;
  /** Grid rotation (degrees) so branch lines run parallel to the longest wall. */
  rotation_deg: number;
  columns: number;
  rows: number;
  spacingX_ft: number;
  spacingY_ft: number;
  /** Largest floor area any one sprinkler protects. */
  coverage_ft2: number;
  /** Closest distance between any two sprinklers (existing or new). */
  minDistance_ft: number | null;
  /** New sprinklers ("below" names the obstruction a sprinkler sits under). */
  positions: (Pt & { below?: string })[];
  /** Ceiling slope used: spacing and coverage are measured along the slope. */
  slope_deg: number;
  /** Sprinklers nudged to keep clear of beams, columns, ducts or lights. */
  moved: number;
  /** Sprinklers that could not be moved clear of an obstruction (need a designer's call). */
  conflicts: string[];
  /** Obstructions wider than the limit that get sprinklers underneath. */
  wideObstructions: string[];
  /** Obstructions considered, in the same frame as the outline (for drawing). */
  obstructions: { name: string; kind: Obstruction["kind"]; outline: Pt[] }[];
  /** Proposed branch lines and cross main. */
  pipes: PipeRun[];
  /** Sprinklers already in the model, kept as they are. */
  existing: Pt[];
  /** Sprinklers moved off the grid to sit inside an irregular room. */
  adjusted: number;
  /** Grid lines placed on the room's corners, with even spacing within each strip. */
  snapped: boolean;
  limits: { minSpacing_ft: number; maxSpacing_ft: number; maxCoverage_ft2: number };
}

export interface PipeRun {
  kind: "branch" | "cross-main" | "riser";
  x1_ft: number;
  y1_ft: number;
  x2_ft: number;
  y2_ft: number;
  size_in: number;
}

export interface LayoutOptions {
  /** ESFR keeps a different (smaller) clearance from columns. */
  sprinklerType?: Sprinkler["sprinklerType"];
  kFactor?: number | null;
}

/** DS 2-0 spacing limits for a sprinkler type, hazard and ceiling height. */
export function spacingLimits(type: NonNullable<Sprinkler["sprinklerType"]>, hazard: HazardCategory, ceiling_ft: number | null) {
  const lim = SPACING[type];
  let maxSpacing: number = lim.maxSpacing_ft;
  if ("highCeiling_ft" in lim && (ceiling_ft ?? 0) > lim.highCeiling_ft) maxSpacing = lim.maxSpacingHighCeiling_ft;
  return { minSpacing_ft: lim.minSpacing_ft as number, maxSpacing_ft: maxSpacing, maxCoverage_ft2: lim.maxCoverage_ft2[hazard] as number };
}

/**
 * Typical plan proportions (length ÷ width) by occupancy, used only when the
 * room's shape is unknown. Warehouses and plants run long; offices and small
 * rooms are closer to square.
 */
const ASPECT: Partial<Record<NonNullable<Area["occupancy"]>, number>> = {
  warehouse: 2,
  manufacturing: 1.6,
  "ignitable-liquid-storage": 1.4,
  office: 1.5,
  laboratory: 1.4,
  "data-center": 1.3,
  "electrical-room": 1.3,
};

/** Room outline: IFC footprint, else width × length, else a guessed rectangle of the floor area. */
export function roomOutline(area: Area): { outline: Pt[]; basis: LayoutBasis; assumedAspect?: number } | null {
  if (area.footprint && area.footprint.length >= 3 && Math.abs(polygonArea(area.footprint)) > 1) return { outline: area.footprint, basis: "geometry" };
  if (area.width_ft && area.length_ft) return { outline: rectangle(area.width_ft, area.length_ft), basis: "dimensions" };
  if (!area.floorArea_ft2) return null;
  const aspect = area.floorArea_ft2 < 600 ? 1.25 : (area.occupancy && ASPECT[area.occupancy]) || 1.5;
  const w = Math.sqrt(area.floorArea_ft2 / aspect);
  return { outline: rectangle(w * aspect, w), basis: "assumed", assumedAspect: aspect };
}

/**
 * Lay out sprinklers for a room.
 *
 * 1. The grid is turned to run parallel to the room's longest wall.
 * 2. Every grid size from the fewest lines that fit the spacing limit up to a
 *    few more is tried, along with a grid shifted to line up with sprinklers
 *    already in the room. The option needing the fewest new sprinklers that
 *    keeps spacing, coverage and minimum distance within limits wins.
 * 3. Each grid cell is clipped to the room outline. A cell that is all inside
 *    gets a sprinkler at its centre; a partly-inside cell (an L-shape's inner
 *    corner, an angled wall) gets one at the centre of the part that is inside,
 *    so no sprinkler is outside the room and no corner is left uncovered.
 * 4. Cells that already hold an existing sprinkler are left alone.
 */
export function layoutSprinklers(area: Area, limits: SprinklerLayout["limits"], opts: LayoutOptions = {}): SprinklerLayout | null {
  const room = roomOutline(area);
  if (!room) return null;
  const angle = dominantAngle(room.outline);
  // Work in a frame where the longest wall is horizontal. On a sloped ceiling, spacing is
  // measured along the slope (assumed to run across the room), so stretch y to slope distances.
  const slope = Math.min(Math.max(area.ceilingSlope_deg ?? 0, 0), 60);
  const stretch = 1 / Math.cos((slope * Math.PI) / 180);
  const toFrame = (q: Pt): Pt => {
    const r = rotate(q, -angle);
    return { x_ft: r.x_ft, y_ft: r.y_ft * stretch };
  };
  const poly = room.outline.map(toFrame);
  const existing = (area.existingSprinklers ?? []).map(toFrame);
  const obstructions = relevantObstructions(area).map((o) => ({ ...o, outline: o.outline.map(toFrame) }));
  const { x0, y0, x1, y1 } = bbox(poly);
  const W = x1 - x0;
  const L = y1 - y0;
  const roomArea = Math.abs(polygonArea(poly));

  const target = Math.min(limits.maxSpacing_ft, Math.sqrt(limits.maxCoverage_ft2));
  const c0 = Math.max(1, Math.ceil(W / target - 1e-9));
  const r0 = Math.max(1, Math.ceil(L / target - 1e-9));

  type Option = { snapped: boolean; xs: number[]; ys: number[]; proposed: Pt[]; adjusted: number; maxCell: number; minDist: number | null; obs: ReturnType<typeof avoidObstructions> };
  let best: Option | null = null;
  const sx = (o: Option) => maxGap(o.xs);
  const sy = (o: Option) => maxGap(o.ys);
  // Fewest sprinklers wins, but an off-grid sprinkler counts as two: it breaks the
  // branch-line pattern and costs fittings. Then squarer cells, then fewer off-grid.
  // An obstruction the grid can't keep clear of costs four (it needs a designer's fix).
  const score = (o: Option) => o.proposed.length + 2 * o.adjusted + 4 * o.obs.conflicts.length + 0.1 * o.obs.moved;
  const better = (a: Option, b: Option | null) => {
    if (!b) return true;
    if (Math.abs(score(a) - score(b)) > 1e-6) return score(a) < score(b);
    const sq = (o: Option) => Math.abs(Math.log(sx(o) / sy(o)));
    if (Math.abs(sq(a) - sq(b)) > 1e-6) return sq(a) < sq(b);
    return a.adjusted < b.adjusted;
  };
  const consider = (xs: number[], ys: number[], snapped = false) => {
    const opt = tryLines(poly, existing, xs, ys, limits);
    if (!opt) return;
    const obs = avoidObstructions(opt.proposed, existing, obstructions, poly, limits, maxGap(xs), maxGap(ys), opts);
    const cand: Option = { snapped, xs, ys, ...opt, obs };
    if (better(cand, best)) best = cand;
  };

  // (a) Uniform grids over the whole room, optionally shifted onto an existing sprinkler.
  for (let cols = Math.max(1, c0 - 1); cols <= c0 + 4; cols++)
    for (let rows = Math.max(1, r0 - 1); rows <= r0 + 4; rows++) {
      const gx = W / cols;
      const gy = L / rows;
      consider(lines(x0, x1, gx), lines(y0, y1, gy));
      if (existing.length) {
        const e = existing[0];
        const px = e.x_ft - gx / 2 - Math.ceil((e.x_ft - gx / 2 - x0) / gx) * gx;
        const py = e.y_ft - gy / 2 - Math.ceil((e.y_ft - gy / 2 - y0) / gy) * gy;
        consider(lines(px, x1, gx), lines(py, y1, gy));
      }
    }

  // (b) Grids snapped to the wall corners: each strip between corners gets its own even
  //     spacing, so for rooms with square corners every cell is wholly inside or outside.
  const xb = breaks(poly.map((q) => q.x_ft), limits.minSpacing_ft);
  const yb = breaks(poly.map((q) => q.y_ft), limits.minSpacing_ft);
  if (xb.length > 2 || yb.length > 2)
    for (let extraX = 0; extraX <= 2; extraX++)
      for (let extraY = 0; extraY <= 2; extraY++) {
        const nx = xb.slice(1).map((b, i) => Math.max(1, Math.ceil((b - xb[i]) / target - 1e-9) + (extraX && i % 2 === 0 ? extraX : 0)));
        const ny = yb.slice(1).map((b, j) => Math.max(1, Math.ceil((b - yb[j]) / target - 1e-9) + (extraY && j % 2 === 0 ? extraY : 0)));
        // Add lines until every strip-by-strip cell is within the coverage limit.
        for (let guard = 0; guard < 200; guard++) {
          let worst = 0;
          let wi = -1;
          let wj = -1;
          xb.slice(1).forEach((b, i) =>
            yb.slice(1).forEach((c, j) => {
              const area = ((b - xb[i]) / nx[i]) * ((c - yb[j]) / ny[j]);
              if (area > worst) [worst, wi, wj] = [area, i, j];
            }),
          );
          if (worst <= limits.maxCoverage_ft2 + 1e-9) break;
          if ((xb[wi + 1] - xb[wi]) / nx[wi] >= (yb[wj + 1] - yb[wj]) / ny[wj]) nx[wi]++;
          else ny[wj]++;
        }
        consider(stripLines(xb, nx), stripLines(yb, ny), true);
      }
  if (!best) return null;
  const pick: Option = best;

  const obs = pick.obs;
  const pipes = routePipes([...existing, ...obs.positions.filter((p) => !p.below)], opts);

  const back = <T extends Pt>(q: T): T => {
    const r = rotate({ x_ft: q.x_ft, y_ft: q.y_ft / stretch }, angle);
    return { ...q, x_ft: round(r.x_ft), y_ft: round(r.y_ft) };
  };
  const backPipe = (p: PipeRun): PipeRun => {
    const a = back({ x_ft: p.x1_ft, y_ft: p.y1_ft });
    const b = back({ x_ft: p.x2_ft, y_ft: p.y2_ft });
    return { kind: p.kind, x1_ft: a.x_ft, y1_ft: a.y_ft, x2_ft: b.x_ft, y2_ft: b.y_ft, size_in: p.size_in };
  };
  return {
    basis: room.basis,
    assumedAspect: room.assumedAspect,
    outline: room.outline,
    width_ft: round(W),
    length_ft: round(L),
    rotation_deg: round((angle * 180) / Math.PI),
    columns: pick.xs.length - 1,
    rows: pick.ys.length - 1,
    spacingX_ft: round(sx(pick)),
    spacingY_ft: round(sy(pick)),
    coverage_ft2: round(Math.min(pick.maxCell, roomArea)),
    minDistance_ft: pick.minDist === null ? null : round(pick.minDist),
    positions: obs.positions.map(back),
    slope_deg: slope,
    moved: obs.moved,
    conflicts: [...new Set(obs.conflicts)],
    wideObstructions: obs.wide,
    obstructions: relevantObstructions(area).map((o) => ({ name: o.name ?? o.kind, kind: o.kind, outline: o.outline })),
    pipes: pipes.map(backPipe),
    existing: area.existingSprinklers ?? [],
    adjusted: pick.adjusted,
    snapped: pick.snapped,
    limits,
  };
}

/** Cell boundaries from `start` in steps of `step`, reaching at least `end`. */
function lines(start: number, end: number, step: number): number[] {
  const out = [start];
  while (out.at(-1)! < end - 1e-6) out.push(out.at(-1)! + step);
  return out;
}

/** Sorted distinct coordinates, dropping ones closer than `minGap` to the previous (keeps both ends). */
function breaks(values: number[], minGap: number): number[] {
  const v = [...new Set(values.map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);
  const out = [v[0]];
  for (const x of v.slice(1, -1)) if (x - out.at(-1)! >= minGap && v.at(-1)! - x >= minGap) out.push(x);
  out.push(v.at(-1)!);
  return out;
}

function stripLines(b: number[], n: number[]): number[] {
  const out = [b[0]];
  for (let i = 0; i < n.length; i++) for (let k = 1; k <= n[i]; k++) out.push(b[i] + ((b[i + 1] - b[i]) * k) / n[i]);
  return out;
}

const maxGap = (v: number[]) => Math.max(...v.slice(1).map((x, i) => x - v[i]));

function tryLines(poly: Pt[], existing: Pt[], xs: number[], ys: number[], limits: SprinklerLayout["limits"]) {
  const proposed: Pt[] = [];
  let adjusted = 0;
  let maxCell = 0;
  for (let j = 0; j < ys.length - 1; j++)
    for (let i = 0; i < xs.length - 1; i++) {
      const [x, X, y, Y] = [xs[i], xs[i + 1], ys[j], ys[j + 1]];
      const full = cellInside(poly, x, y, X, Y);
      const clip = full ? [] : clipToRect(poly, x, y, X, Y);
      const a = full ? (X - x) * (Y - y) : clip.length >= 3 ? Math.abs(polygonArea(clip)) : 0;
      if (a < 0.5) continue; // sliver: covered by neighbours
      // Spacing and coverage limits apply to the part of the cell inside the room.
      const ext = full ? { x0: x, x1: X, y0: y, y1: Y } : bbox(clip);
      if (ext.x1 - ext.x0 > limits.maxSpacing_ft + 1e-6 || ext.y1 - ext.y0 > limits.maxSpacing_ft + 1e-6) return null;
      if (a > limits.maxCoverage_ft2 + 1e-6) return null;
      maxCell = Math.max(maxCell, a);
      if (existing.some((e) => e.x_ft >= x - 1e-6 && e.x_ft < X - 1e-6 && e.y_ft >= y - 1e-6 && e.y_ft < Y - 1e-6)) continue;
      const centre = { x_ft: (x + X) / 2, y_ft: (y + Y) / 2 };
      if (full) proposed.push(centre);
      else {
        let c = centroid(clip);
        if (!pointInPolygon(c, poly)) c = nearestInside(clip, poly, c) ?? c;
        proposed.push(c);
        adjusted++;
      }
    }
  const minDist = closestPair([...existing, ...proposed], limits.maxSpacing_ft);
  if (minDist !== null && minDist < limits.minSpacing_ft - 1e-6) return null;
  return { proposed, adjusted, maxCell, minDist };
}

/** All four corners inside and no outline vertex within the cell: the cell is wholly inside the room. */
function cellInside(poly: Pt[], x0: number, y0: number, x1: number, y1: number): boolean {
  for (const q of poly) if (q.x_ft > x0 + 1e-6 && q.x_ft < x1 - 1e-6 && q.y_ft > y0 + 1e-6 && q.y_ft < y1 - 1e-6) return false;
  const e = 1e-6;
  return [
    [x0 + e, y0 + e],
    [x1 - e, y0 + e],
    [x1 - e, y1 - e],
    [x0 + e, y1 - e],
  ].every(([x, y]) => pointInPolygon({ x_ft: x, y_ft: y }, poly));
}

/** Smallest distance between any two points, using a hash grid of the given cell size. */
function closestPair(pts: Pt[], cell: number): number | null {
  if (pts.length < 2) return null;
  const size = Math.max(cell, 1);
  const grid = new Map<string, Pt[]>();
  const key = (i: number, j: number) => `${i},${j}`;
  let best = Infinity;
  for (const p of pts) {
    const i = Math.floor(p.x_ft / size);
    const j = Math.floor(p.y_ft / size);
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++)
        for (const q of grid.get(key(i + di, j + dj)) ?? []) best = Math.min(best, Math.hypot(p.x_ft - q.x_ft, p.y_ft - q.y_ft));
    const k = key(i, j);
    grid.set(k, [...(grid.get(k) ?? []), p]);
  }
  // Nothing within one cell of anything else: the true minimum is at least `size`.
  return Number.isFinite(best) ? best : size;
}

/** A point inside both the clipped cell and the room, closest to `target` (for concave cells). */
function nearestInside(clip: Pt[], poly: Pt[], target: Pt): Pt | null {
  const { x0, y0, x1, y1 } = bbox(clip);
  let best: Pt | null = null;
  let bestD = Infinity;
  const n = 12;
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= n; j++) {
      const q = { x_ft: x0 + ((x1 - x0) * (i + 0.5)) / (n + 1), y_ft: y0 + ((y1 - y0) * (j + 0.5)) / (n + 1) };
      if (!pointInPolygon(q, clip) || !pointInPolygon(q, poly)) continue;
      const d = Math.hypot(q.x_ft - target.x_ft, q.y_ft - target.y_ft);
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
  return best;
}

const round = (n: number) => Math.round(n * 10) / 10;

// ------------------------------------------------------------ obstructions

/** Obstructions that can block sprinkler discharge: columns always, others when near the ceiling. */
function relevantObstructions(area: Area): Obstruction[] {
  const ceiling = area.ceilingHeight_ft;
  return (area.obstructions ?? []).filter(
    (o) => o.outline.length >= 1 && (o.kind === "column" || ceiling === null || o.bottom_ft === null || o.bottom_ft > ceiling * 0.5),
  );
}

/**
 * DS 2-0 obstruction rules, simplified: keep sprinklers clear of narrow
 * obstructions by 3× their width (up to 2 ft; ESFR 1 ft from columns), moving
 * a sprinkler along its branch line or between lines only as far as the
 * spacing limit allows; add sprinklers under obstructions wider than 4 ft.
 */
function avoidObstructions(
  proposed: Pt[],
  existing: Pt[],
  obstructions: Obstruction[],
  poly: Pt[],
  limits: SprinklerLayout["limits"],
  sx: number,
  sy: number,
  opts: LayoutOptions,
) {
  const narrow = obstructions
    .map((o) => ({ o, ext: o.outline.length >= 3 ? extents(o.outline) : { width: 0, length: 0, angle: 0 } }))
    .filter(({ ext }) => ext.width <= OBSTRUCTION.wideObstruction_ft);
  const wide = obstructions.filter((o) => o.outline.length >= 3 && extents(o.outline).width > OBSTRUCTION.wideObstruction_ft);
  const clearance = (o: Obstruction, width: number) =>
    opts.sprinklerType === "esfr" && o.kind === "column" ? OBSTRUCTION.esfrColumnClearance_ft : Math.min(OBSTRUCTION.clearanceFactor * Math.max(width, 0.25), OBSTRUCTION.maxClearance_ft);
  if (!obstructions.length) return { positions: [...proposed] as (Pt & { below?: string })[], moved: 0, conflicts: [] as string[], wide: [] as string[] };
  const blocked = (q: Pt) => narrow.find(({ o, ext }) => distanceToPolygon(q, o.outline) < clearance(o, ext.width) - 1e-6);

  const out: (Pt & { below?: string })[] = [];
  let moved = 0;
  const conflicts: string[] = [];
  const slackX = Math.max(0, Math.min(sx / 2, limits.maxSpacing_ft - sx));
  const slackY = Math.max(0, Math.min(sy / 2, limits.maxSpacing_ft - sy));
  const offsets: [number, number][] = [];
  for (let dx = -slackX; dx <= slackX + 1e-9; dx += 0.5) for (let dy = -slackY; dy <= slackY + 1e-9; dy += 0.5) offsets.push([dx, dy]);
  offsets.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));

  for (let i = 0; i < proposed.length; i++) {
    const p = proposed[i];
    const hit = blocked(p);
    if (!hit) {
      out.push(p);
      continue;
    }
    const reach = limits.minSpacing_ft + Math.hypot(slackX, slackY);
    const others = [...existing, ...out, ...proposed.slice(i + 1)].filter((o) => Math.abs(o.x_ft - p.x_ft) <= reach && Math.abs(o.y_ft - p.y_ft) <= reach);
    const ok = offsets
      .map(([dx, dy]) => ({ x_ft: p.x_ft + dx, y_ft: p.y_ft + dy }))
      .find((q) => pointInPolygon(q, poly) && !blocked(q) && others.every((o) => Math.hypot(o.x_ft - q.x_ft, o.y_ft - q.y_ft) >= limits.minSpacing_ft - 1e-6));
    if (ok) {
      out.push(ok);
      moved++;
    } else {
      out.push(p);
      conflicts.push(hit.o.name ?? hit.o.kind);
    }
  }

  // Sprinklers under wide obstructions, spaced along their length.
  for (const o of wide) {
    const ext = extents(o.outline);
    const c = centroid(o.outline);
    const n = Math.max(1, Math.ceil(ext.length / limits.maxSpacing_ft - 1e-9));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n - 0.5;
      const q = { x_ft: c.x_ft + Math.cos(ext.angle) * t * ext.length, y_ft: c.y_ft + Math.sin(ext.angle) * t * ext.length };
      if (pointInPolygon(q, poly)) out.push({ ...q, below: o.name ?? o.kind });
    }
  }
  return { positions: out, moved, conflicts, wide: wide.map((o) => o.name ?? o.kind) };
}

// ------------------------------------------------------------ piping

/**
 * Branch lines along each row of sprinklers and one cross main across them, at the
 * column that the most rows reach. Rows that don't reach it get an arm-over.
 * Sizes follow common pipe-schedule practice and are indicative only.
 */
export function routePipes(sprinklers: Pt[], opts: LayoutOptions = {}): PipeRun[] {
  if (!sprinklers.length) return [];
  const sorted = [...sprinklers].sort((a, b) => a.y_ft - b.y_ft);
  const rows: Pt[][] = [];
  for (const p of sorted) {
    const row = rows.at(-1);
    if (row && Math.abs(row[0].y_ft - p.y_ft) < 0.75) row.push(p);
    else rows.push([p]);
  }
  const k = opts.kFactor ?? (opts.sprinklerType === "esfr" ? 25.2 : 5.6);
  const bump = k >= 11.2 ? 2 : k >= 8 ? 1 : 0;
  const sizes = [1, 1.25, 1.5, 2, 2.5, 3, 4];
  const branchSize = (n: number) => sizes[Math.min(sizes.length - 1, (n <= 2 ? 0 : n <= 3 ? 1 : n <= 5 ? 2 : n <= 8 ? 3 : 4) + bump)];

  const columns = [...new Set(sprinklers.map((p) => Math.round(p.x_ft * 2) / 2))];
  const cx = sprinklers.reduce((t, p) => t + p.x_ft, 0) / sprinklers.length;
  const reach = (x: number) => rows.filter((r) => Math.min(...r.map((p) => p.x_ft)) - 0.5 <= x && x <= Math.max(...r.map((p) => p.x_ft)) + 0.5).length;
  const xm = columns.sort((a, b) => reach(b) - reach(a) || Math.abs(a - cx) - Math.abs(b - cx))[0];

  const pipes: PipeRun[] = [];
  for (const row of rows) {
    const y = row.reduce((t, p) => t + p.y_ft, 0) / row.length;
    const lo = Math.min(xm, ...row.map((p) => p.x_ft));
    const hi = Math.max(xm, ...row.map((p) => p.x_ft));
    // Size each side of the cross main by the sprinklers it feeds.
    const left = row.filter((p) => p.x_ft < xm - 0.25).length;
    const right = row.filter((p) => p.x_ft > xm + 0.25).length;
    if (lo < xm - 0.01) pipes.push({ kind: "branch", x1_ft: lo, y1_ft: y, x2_ft: xm, y2_ft: y, size_in: branchSize(Math.max(left, 1)) });
    if (hi > xm + 0.01) pipes.push({ kind: "branch", x1_ft: xm, y1_ft: y, x2_ft: hi, y2_ft: y, size_in: branchSize(Math.max(right, 1)) });
  }
  const ys = rows.map((r) => r.reduce((t, p) => t + p.y_ft, 0) / r.length);
  const total = sprinklers.length;
  const main = k >= 11.2 ? (total > 60 ? 6 : 4) : total <= 30 ? 3 : total <= 100 ? 4 : 6;
  if (ys.length > 1) pipes.push({ kind: "cross-main", x1_ft: xm, y1_ft: ys[0], x2_ft: xm, y2_ft: ys.at(-1)!, size_in: main });
  pipes.push({ kind: "riser", x1_ft: xm, y1_ft: ys[0], x2_ft: xm, y2_ft: ys[0], size_in: main });
  return pipes;
}
