import { useMemo } from "react";
import { evaluateSite } from "../../shared/site";
import type { LoadedModel } from "../App";
import { STANDALONE } from "../env";

const VERDICT = { compliant: "Compliant", "non-compliant": "Non-compliant", incomplete: "Incomplete" } as const;
const VCLASS = { compliant: "v-pass", "non-compliant": "v-fail", incomplete: "v-unknown" } as const;

/** Site roll-up and building switcher, shown when several buildings are loaded together. */
export function SiteBar({ loaded, onChange, onAdd }: { loaded: LoadedModel; onChange: (l: LoadedModel, keepPlan?: boolean) => void; onAdd: () => void }) {
  const site = loaded.site!;
  const rep = useMemo(() => evaluateSite({ name: site.name, sharedWaterSupply: site.sharedWaterSupply, buildings: site.members.map((m) => m.model) }), [site]);

  const select = (i: number) => {
    const m = site.members[i];
    onChange({ ...loaded, model: m.model, source: m.source, ifcText: m.ifcText, notes: [], site: { ...site, index: i } });
  };
  const remove = () => {
    const members = site.members.filter((_, i) => i !== site.index);
    const m = members[0];
    onChange({ ...loaded, model: m.model, source: m.source, ifcText: m.ifcText, notes: [], site: members.length > 1 ? { ...site, members, index: 0 } : undefined });
  };
  const download = () => {
    const json = JSON.stringify({ name: site.name, sharedWaterSupply: site.sharedWaterSupply, buildings: site.members.map((m) => m.model) }, null, 2);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    a.download = `${site.name.replace(/[^\w-]+/g, "-").toLowerCase() || "site"}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <section className="card site-bar" aria-label="Site">
      <div className="site-head">
        <div>
          <h2>
            <input
              className="site-name"
              size={Math.max(12, site.name.length + 1)}
              aria-label="Site name"
              value={site.name}
              onChange={(e) => onChange({ ...loaded, site: { ...site, name: e.target.value } }, true)}
            />
          </h2>
          <p className="muted small">
            {site.members.length} buildings · <span className={VCLASS[rep.verdict]}>{VERDICT[rep.verdict]}</span> · lowest score {rep.score}% · {rep.counts.fail} failed, {rep.counts.warning} warnings, {rep.counts.unknown} need info
          </p>
        </div>
        <div className="row">
          <label className="small">
            <input type="checkbox" checked={site.sharedWaterSupply} onChange={(e) => onChange({ ...loaded, site: { ...site, sharedWaterSupply: e.target.checked } }, true)} /> Shared water supply
          </label>
          <button className="btn" onClick={onAdd}>
            Add building
          </button>
          {!STANDALONE && (
            <button className="btn" onClick={download}>
              Download site JSON
            </button>
          )}
          <button className="btn ghost" onClick={remove} title="Remove the selected building from the site">
            Remove building
          </button>
        </div>
      </div>
      <div className="site-buildings" role="tablist" aria-label="Buildings">
        {rep.buildings.map((b, i) => (
          <button key={i} role="tab" aria-selected={i === site.index} className={`site-building ${i === site.index ? "active" : ""}`} onClick={() => select(i)}>
            <strong>{b.name}</strong>
            <span className="small">
              <span className={VCLASS[b.report.verdict]}>{VERDICT[b.report.verdict]}</span> · {b.report.score}% · {b.report.counts.fail} fail
            </span>
          </button>
        ))}
      </div>
      {rep.governing && (
        <p className="muted small">
          Shared supply: the largest single demand is {rep.governing.area} in {rep.governing.building}, {Math.round(rep.governing.flow_gpm)} gpm at {rep.governing.pressure_psi} psi
          {rep.governing.duration_min ? ` for ${rep.governing.duration_min} min` : ""}. FM plans for one fire at a time, so each building is checked against the whole supply.
        </p>
      )}
    </section>
  );
}
