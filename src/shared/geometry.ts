/** Small 2D geometry helpers for room footprints (feet, plan view). */

export interface Pt {
  x_ft: number;
  y_ft: number;
}

export function polygonArea(p: Pt[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[i];
    const r = p[(i + 1) % p.length];
    a += q.x_ft * r.y_ft - r.x_ft * q.y_ft;
  }
  return a / 2; // signed: positive when counter-clockwise
}

export function centroid(p: Pt[]): Pt {
  const a = polygonArea(p);
  if (Math.abs(a) < 1e-9) return { x_ft: avg(p.map((q) => q.x_ft)), y_ft: avg(p.map((q) => q.y_ft)) };
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[i];
    const r = p[(i + 1) % p.length];
    const k = q.x_ft * r.y_ft - r.x_ft * q.y_ft;
    cx += (q.x_ft + r.x_ft) * k;
    cy += (q.y_ft + r.y_ft) * k;
  }
  return { x_ft: cx / (6 * a), y_ft: cy / (6 * a) };
}

export function pointInPolygon(pt: Pt, p: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i];
    const b = p[j];
    if (a.y_ft > pt.y_ft !== b.y_ft > pt.y_ft && pt.x_ft < ((b.x_ft - a.x_ft) * (pt.y_ft - a.y_ft)) / (b.y_ft - a.y_ft) + a.x_ft) inside = !inside;
  }
  return inside;
}

/** Sutherland–Hodgman clip of any simple polygon against an axis-aligned rectangle. */
export function clipToRect(p: Pt[], x0: number, y0: number, x1: number, y1: number): Pt[] {
  type Edge = [(q: Pt) => boolean, (a: Pt, b: Pt) => Pt];
  const atX = (x: number) => (a: Pt, b: Pt) => ({ x_ft: x, y_ft: a.y_ft + ((b.y_ft - a.y_ft) * (x - a.x_ft)) / (b.x_ft - a.x_ft) });
  const atY = (y: number) => (a: Pt, b: Pt) => ({ x_ft: a.x_ft + ((b.x_ft - a.x_ft) * (y - a.y_ft)) / (b.y_ft - a.y_ft), y_ft: y });
  const edges: Edge[] = [
    [(q) => q.x_ft >= x0, atX(x0)],
    [(q) => q.x_ft <= x1, atX(x1)],
    [(q) => q.y_ft >= y0, atY(y0)],
    [(q) => q.y_ft <= y1, atY(y1)],
  ];
  let out = p;
  for (const [inside, cross] of edges) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const cur = input[i];
      const prev = input[(i + input.length - 1) % input.length];
      if (inside(cur)) {
        if (!inside(prev)) out.push(cross(prev, cur));
        out.push(cur);
      } else if (inside(prev)) out.push(cross(prev, cur));
    }
    if (!out.length) return [];
  }
  return out;
}

export const rotate = (q: Pt, angle: number): Pt => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x_ft: q.x_ft * c - q.y_ft * s, y_ft: q.x_ft * s + q.y_ft * c };
};

/** Direction (radians) of the polygon's longest edge, folded into [0, π/2). */
export function dominantAngle(p: Pt[]): number {
  let best = 0;
  let angle = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    const len = Math.hypot(b.x_ft - a.x_ft, b.y_ft - a.y_ft);
    if (len > best) {
      best = len;
      angle = Math.atan2(b.y_ft - a.y_ft, b.x_ft - a.x_ft);
    }
  }
  const q = Math.PI / 2;
  const folded = ((angle % q) + q) % q;
  return Math.abs(folded - q) < 1e-6 ? 0 : folded;
}

export function bbox(p: Pt[]) {
  const xs = p.map((q) => q.x_ft);
  const ys = p.map((q) => q.y_ft);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

export const rectangle = (w: number, l: number): Pt[] => [
  { x_ft: 0, y_ft: 0 },
  { x_ft: w, y_ft: 0 },
  { x_ft: w, y_ft: l },
  { x_ft: 0, y_ft: l },
];

const avg = (v: number[]) => v.reduce((a, b) => a + b, 0) / (v.length || 1);

/** Convex hull (Andrew's monotone chain), counter-clockwise. */
export function convexHull(points: Pt[]): Pt[] {
  const p = [...points].sort((a, b) => a.x_ft - b.x_ft || a.y_ft - b.y_ft);
  if (p.length < 3) return p;
  const crossZ = (o: Pt, a: Pt, b: Pt) => (a.x_ft - o.x_ft) * (b.y_ft - o.y_ft) - (a.y_ft - o.y_ft) * (b.x_ft - o.x_ft);
  const lower: Pt[] = [];
  for (const q of p) {
    while (lower.length >= 2 && crossZ(lower[lower.length - 2], lower[lower.length - 1], q) <= 1e-9) lower.pop();
    lower.push(q);
  }
  const upper: Pt[] = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && crossZ(upper[upper.length - 2], upper[upper.length - 1], q) <= 1e-9) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Distance from a point to a polygon's boundary, 0 when inside. */
export function distanceToPolygon(q: Pt, poly: Pt[]): number {
  if (poly.length >= 3 && pointInPolygon(q, poly)) return 0;
  return distanceToBoundary(q, poly);
}

/** Distance from a point to a polygon's edges, inside or out. */
export function distanceToBoundary(q: Pt, poly: Pt[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b.x_ft - a.x_ft;
    const dy = b.y_ft - a.y_ft;
    const len2 = dx * dx + dy * dy || 1e-12;
    const t = Math.max(0, Math.min(1, ((q.x_ft - a.x_ft) * dx + (q.y_ft - a.y_ft) * dy) / len2));
    best = Math.min(best, Math.hypot(q.x_ft - (a.x_ft + t * dx), q.y_ft - (a.y_ft + t * dy)));
  }
  return best;
}

/** Width (smallest extent) and length of a polygon, measured along its longest edge. */
export function extents(poly: Pt[]): { width: number; length: number; angle: number } {
  let best = { width: Infinity, length: 0, angle: 0 };
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const ang = Math.atan2(b.y_ft - a.y_ft, b.x_ft - a.x_ft);
    const r = poly.map((q) => rotate(q, -ang));
    const bb = bbox(r);
    const w = Math.min(bb.x1 - bb.x0, bb.y1 - bb.y0);
    if (w < best.width) best = { width: w, length: Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0), angle: bb.x1 - bb.x0 >= bb.y1 - bb.y0 ? ang : ang + Math.PI / 2 };
  }
  return best;
}

/**
 * Sprinkler-to-wall and sprinkler-to-corner distances for a room outline (DS 2-0
 * Fig. 2.5.2.3.2): per wall, the perpendicular distance to the nearest row of
 * sprinklers whose foot falls on that wall; per convex corner, the distance to
 * the nearest sprinkler, against 75% of Smax (corners up to 90°) or 71% (wider).
 */
export function wallDistances(outline: Pt[], pts: Pt[], smax: number, f = { min_ft: 4 / 12, maxFraction: 0.5, cornerFraction: 0.75, obtuseCornerFraction: 0.71 }) {
  const n = outline.length;
  const ccw = polygonArea(outline) >= 0 ? 1 : -1;
  const tol = 0.05;
  let closest = Infinity;
  let tooClose = 0;
  for (const p of pts) {
    const d = distanceToBoundary(p, outline);
    closest = Math.min(closest, d);
    if (d < f.min_ft - 1e-6) tooClose++;
  }
  let farthestRow = 0;
  let farRows = 0;
  for (let i = 0; i < n; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % n];
    const dx = b.x_ft - a.x_ft;
    const dy = b.y_ft - a.y_ft;
    const len = Math.hypot(dx, dy);
    if (len < smax / 2) continue; // short jogs: the corner check covers them
    let best = Infinity;
    for (const p of pts) {
      const t = ((p.x_ft - a.x_ft) * dx + (p.y_ft - a.y_ft) * dy) / (len * len);
      if (t < 0 || t > 1) continue;
      // Inside the room relative to this wall (left of the edge for a counter-clockwise outline).
      const side = (ccw * (dx * (p.y_ft - a.y_ft) - dy * (p.x_ft - a.x_ft))) / len;
      if (side <= 0) continue;
      best = Math.min(best, side);
    }
    if (!Number.isFinite(best)) continue;
    farthestRow = Math.max(farthestRow, best);
    if (best > f.maxFraction * smax + tol) farRows++;
  }
  let farthestCorner = 0;
  let farCorners = 0;
  for (let i = 0; i < n; i++) {
    const prev = outline[(i - 1 + n) % n];
    const v = outline[i];
    const next = outline[(i + 1) % n];
    const ax = prev.x_ft - v.x_ft;
    const ay = prev.y_ft - v.y_ft;
    const bx = next.x_ft - v.x_ft;
    const by = next.y_ft - v.y_ft;
    const cross = ccw * (bx * ay - by * ax);
    if (cross <= 1e-9) continue; // reflex (inside) corner or straight
    const angle = (Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by))))) * 180) / Math.PI;
    const d = Math.min(...pts.map((p) => Math.hypot(p.x_ft - v.x_ft, p.y_ft - v.y_ft)));
    farthestCorner = Math.max(farthestCorner, d);
    const lim = (angle <= 90.5 ? f.cornerFraction : f.obtuseCornerFraction) * smax;
    if (d >= lim + tol) farCorners++;
  }
  return { closest: Number.isFinite(closest) ? closest : 0, tooClose, farthestRow, farRows, farthestCorner, farCorners };
}
