import type { Area, BuildingModel } from "../../shared/model";
import type { Finding, Status } from "../../shared/types";
import { STATUS_META } from "./Dashboard";

type Pt = { x: number; y: number };
const ORDER: Status[] = ["fail", "warning", "unknown", "pass"];

/** Room outline on the building plan (ft), or null when its size isn't known. */
function outlineOf(a: Area): { pts: Pt[]; placed: boolean } | null {
  let local: Pt[];
  if (a.footprint && a.footprint.length >= 3) local = a.footprint.map((p) => ({ x: p.x_ft, y: p.y_ft }));
  else {
    const w = a.width_ft ?? (a.floorArea_ft2 ? Math.sqrt(a.floorArea_ft2) : null);
    const l = a.length_ft ?? (a.floorArea_ft2 && w ? a.floorArea_ft2 / w : w);
    if (!w || !l) return null;
    local = [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: l },
      { x: 0, y: l },
    ];
  }
  if (!a.plan) return { pts: local, placed: false };
  const t = (a.plan.rotation_deg * Math.PI) / 180;
  const [c, s] = [Math.cos(t), Math.sin(t)];
  return { pts: local.map((p) => ({ x: a.plan!.x_ft + c * p.x - s * p.y, y: a.plan!.y_ft + s * p.x + c * p.y })), placed: true };
}

const bounds = (pts: Pt[]) => ({
  x0: Math.min(...pts.map((p) => p.x)),
  y0: Math.min(...pts.map((p) => p.y)),
  x1: Math.max(...pts.map((p) => p.x)),
  y1: Math.max(...pts.map((p) => p.y)),
});

/**
 * Plan of the rooms coloured by their worst finding. Rooms with a known
 * position (from IFC) are drawn where they are; the rest are laid out in a row
 * underneath, marked as schematic.
 */
export function PlanView({ model, findings, selected, onSelect }: { model: BuildingModel; findings: Finding[]; selected: string | null; onSelect: (name: string | null) => void }) {
  const rooms = model.areas.map((a) => ({ a, o: outlineOf(a) })).filter((r): r is { a: Area; o: NonNullable<ReturnType<typeof outlineOf>> } => r.o !== null);
  if (!rooms.length) return null;

  const placed = rooms.filter((r) => r.o.placed);
  const loose = rooms.filter((r) => !r.o.placed);
  const all = placed.flatMap((r) => r.o.pts);
  let cursor = all.length ? bounds(all).x0 : 0;
  const gap = Math.max(10, ...rooms.map((r) => (bounds(r.o.pts).x1 - bounds(r.o.pts).x0) * 0.08));
  const top = all.length ? bounds(all).y0 - gap * 2 : 0;
  const shapes = [
    ...placed.map((r) => ({ ...r, pts: r.o.pts, schematic: false })),
    ...loose.map((r) => {
      const b = bounds(r.o.pts);
      const pts = r.o.pts.map((p) => ({ x: p.x - b.x0 + cursor, y: p.y - b.y1 + top }));
      cursor += b.x1 - b.x0 + gap;
      return { ...r, pts, schematic: true };
    }),
  ];
  const B = bounds(shapes.flatMap((s) => s.pts));
  const W = B.x1 - B.x0 || 1;
  const H = B.y1 - B.y0 || 1;
  const pad = 8;
  const scale = Math.min(720 / W, 360 / H);
  const X = (x: number) => pad + (x - B.x0) * scale;
  const Y = (y: number) => pad + (B.y1 - y) * scale;

  const worst = (name: string): Status | null => {
    const st = findings.filter((f) => f.location === name).map((f) => f.status);
    return ORDER.find((s) => st.includes(s)) ?? null;
  };

  return (
    <div className="panel plan-panel">
      <div className="panel-head">
        <h3>Floor plan</h3>
        <span className="muted small">
          {selected ? (
            <button className="link" onClick={() => onSelect(null)}>
              Showing {selected} · show all
            </button>
          ) : (
            "Click a room to see its findings"
          )}
        </span>
      </div>
      <svg className="plan" viewBox={`0 0 ${W * scale + pad * 2} ${H * scale + pad * 2}`} role="group" aria-label="Floor plan coloured by worst finding per room">
        {shapes.map(({ a, pts, schematic }) => {
          const st = worst(a.name);
          const b = bounds(pts);
          const name = a.name.length > 22 ? `${a.name.slice(0, 21)}…` : a.name;
          const label = (b.x1 - b.x0) * scale > name.length * 6.2 + 8 && (b.y1 - b.y0) * scale > 18;
          const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
          const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
          return (
            <g
              key={a.id}
              className={`plan-room ${st ? STATUS_META[st].cls : "s-none"} ${selected === a.name ? "selected" : ""} ${schematic ? "schematic" : ""}`}
              role="button"
              tabIndex={0}
              aria-pressed={selected === a.name}
              aria-label={`${a.name}: ${st ? STATUS_META[st].label : "no findings"}`}
              onClick={() => onSelect(selected === a.name ? null : a.name)}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onSelect(selected === a.name ? null : a.name))}
            >
              <title>{`${a.name}${st ? ` — ${STATUS_META[st].label}` : ""}${schematic ? " (position not in the model)" : ""}`}</title>
              <polygon points={pts.map((p) => `${X(p.x)},${Y(p.y)}`).join(" ")} />
              {label && (
                <text x={X(cx)} y={Y(cy)} textAnchor="middle" dominantBaseline="middle">
                  {name}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {loose.length > 0 && <p className="muted small">{placed.length ? "Rooms without a position in the model are shown in a row above the plan, dashed." : "Room positions aren't in the model, so rooms are shown side by side at their size."}</p>}
    </div>
  );
}
