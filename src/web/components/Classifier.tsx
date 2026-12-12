import { useMemo, useState } from "react";
import { classifyCommodity, exampleCommodity, LEVEL_LABEL, searchExamples, type ClassifyInput } from "../../shared/classify";
import type { BuildingModel } from "../../shared/model";

const PACKAGING: [ClassifyInput["packaging"], string][] = [
  ["none", "None / shrink wrap only"],
  ["single-carton", "Single-wall corrugated cartons or paper wrapping"],
  ["multi-carton", "Multiple-thickness corrugated cartons"],
  ["wood-box", "Slatted or solid wooden boxes"],
  ["wood-crate", "Closed solid wooden crate ≥ ¼ in thick"],
  ["metal-open-top", "Open-top solid metal container"],
  ["metal-closed", "Closed solid metal container"],
  ["plastic-container", "Plastic container (tote, bin, drum)"],
  ["flexible-ibc", "Flexible IBC (supersack)"],
];
const PALLET: [ClassifyInput["pallet"], string][] = [
  ["wood", "Wood or cardboard"],
  ["fm-approved", "FM Approved plastic"],
  ["plastic-unexpanded", "Plastic, not FM Approved"],
  ["plastic-expanded", "Expanded (foam) plastic, not FM Approved"],
];

const START: ClassifyInput = {
  material: "cellulosic",
  unexpandedPlastic_pct: 0,
  expandedPlastic_pct: 0,
  expandedExposed: false,
  plasticTrimOnly: false,
  emptyPlasticContainers: false,
  packaging: "single-carton",
  pallet: "wood",
  container: { sides: "solid", contents: "solids", volume_gal: 1, wall_in: 0.125 },
  palletVolume_pct: 10,
};

/** DS 8-1 commodity classification: the three-step method and the Table 2.3 examples. */
export function Classifier({ model, onApply }: { model: BuildingModel | null; onApply: (m: BuildingModel) => void }) {
  const [input, setInput] = useState<ClassifyInput>(START);
  const [query, setQuery] = useState("");
  const result = useMemo(() => classifyCommodity(input), [input]);
  const found = useMemo(() => searchExamples(query), [query]);
  const storageAreas = model?.areas.map((a, i) => ({ a, i })).filter(({ a }) => a.storage?.arrangement) ?? [];
  const [target, setTarget] = useState(0);
  const [applied, setApplied] = useState<string | null>(null);
  const cartoned = input.packaging === "single-carton" || input.packaging === "multi-carton";
  const set = <K extends keyof ClassifyInput>(k: K, v: ClassifyInput[K]) => {
    setApplied(null);
    setInput((p) => ({ ...p, [k]: v }));
  };
  const num = (v: string) => (v === "" ? 0 : Math.max(0, Number(v)));

  function apply(commodity: string | null) {
    if (!model || commodity === null) return;
    const pick = storageAreas[target];
    if (!pick) return;
    const areas = model.areas.map((a, i) => (i === pick.i ? { ...a, storage: { ...a.storage!, commodity: commodity as NonNullable<typeof a.storage>["commodity"] } } : a));
    onApply({ ...model, areas });
    setApplied(`Set “${pick.a.name}” to ${commodity.replace(/-/g, " ")}.`);
  }

  const applyRow = (commodity: string | null) =>
    model && storageAreas.length > 0 && commodity ? (
      <div className="row">
        {storageAreas.length > 1 && (
          <label className="field">
            Storage area
            <select value={target} onChange={(e) => setTarget(Number(e.target.value))}>
              {storageAreas.map(({ a }, j) => (
                <option key={j} value={j}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <button className="btn primary" onClick={() => apply(commodity)}>
          Use for {storageAreas.length === 1 ? `“${storageAreas[0].a.name}”` : "this area"} &amp; re-check
        </button>
      </div>
    ) : null;

  return (
    <section className="classifier">
      <div className="card">
        <h2>Commodity classification</h2>
        <p className="muted small">
          DS 8-1 (April 2014, interim revision October 2025) classifies a commodity in three steps: the material and its internal packing, the external packaging, then the pallet. Percentages are of the material and internal packing only;
          expanded plastic may be taken as 2 lb/ft³.
        </p>
        <div className="info-form">
          <label className="field">
            Material (apart from plastic)
            <select value={input.material} onChange={(e) => set("material", e.target.value as ClassifyInput["material"])}>
              <option value="noncombustible">Noncombustible (metal, glass, ceramic…)</option>
              <option value="cellulosic">Combustible: wood, paper, natural textiles, food…</option>
            </select>
          </label>
          <label className="field">
            Unexpanded plastic, % by weight or volume
            <input type="number" min={0} max={100} value={input.unexpandedPlastic_pct} onChange={(e) => set("unexpandedPlastic_pct", num(e.target.value))} />
          </label>
          <label className="field">
            Expanded (foam) plastic, % by volume
            <input type="number" min={0} max={100} value={input.expandedPlastic_pct} onChange={(e) => set("expandedPlastic_pct", num(e.target.value))} />
          </label>
          <label className="field">
            External packaging
            <select value={input.packaging} onChange={(e) => set("packaging", e.target.value as ClassifyInput["packaging"])}>
              {PACKAGING.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Pallet
            <select value={input.pallet} onChange={(e) => set("pallet", e.target.value as ClassifyInput["pallet"])}>
              {PALLET.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          {input.pallet === "plastic-expanded" && (
            <label className="field">
              Pallet's share of the load, % by volume
              <input type="number" min={0} max={100} value={input.palletVolume_pct ?? 0} onChange={(e) => set("palletVolume_pct", num(e.target.value))} />
            </label>
          )}
        </div>
        <div className="checks">
          <label>
            <input type="checkbox" checked={input.expandedExposed} onChange={(e) => set("expandedExposed", e.target.checked)} /> Foam is exposed or wraps the material
          </label>
          <label>
            <input type="checkbox" checked={input.plasticTrimOnly} onChange={(e) => set("plasticTrimOnly", e.target.checked)} /> Plastic is only small trim (knobs, handles)
          </label>
          <label>
            <input type="checkbox" checked={input.emptyPlasticContainers} onChange={(e) => set("emptyPlasticContainers", e.target.checked)} /> Empty plastic containers over 32 oz, not nested
          </label>
          <label>
            <input type="checkbox" checked={!!input.lithiumIon} onChange={(e) => set("lithiumIon", e.target.checked)} /> Contains lithium-ion batteries
          </label>
        </div>
        {input.packaging === "plastic-container" && input.container && (
          <div className="info-form">
            <label className="field">
              Container sides and bottom
              <select value={input.container.sides} onChange={(e) => set("container", { ...input.container!, sides: e.target.value as "solid" | "gridded" })}>
                <option value="solid">Solid</option>
                <option value="gridded">Gridded (open)</option>
              </select>
            </label>
            <label className="field">
              Contents
              <select value={input.container.contents} onChange={(e) => set("container", { ...input.container!, contents: e.target.value as "solids" | "liquids" | "liquids-in-bottles" })}>
                <option value="solids">Solids</option>
                <option value="liquids-in-bottles">Bottles or jars of nonignitable liquid</option>
                <option value="liquids">Nonignitable liquid directly in the container</option>
              </select>
            </label>
            <label className="field">
              Container volume, gal
              <input type="number" min={0} step="any" value={input.container.volume_gal} onChange={(e) => set("container", { ...input.container!, volume_gal: num(e.target.value) })} />
            </label>
            <label className="field">
              Wall thickness, in
              <input type="number" min={0} step="any" value={input.container.wall_in} onChange={(e) => set("container", { ...input.container!, wall_in: num(e.target.value) })} />
            </label>
          </div>
        )}
        <div className="classify-result" aria-live="polite">
          <p className="classify-level">
            <strong>{result.label}</strong>
            {result.commodity && <span className="muted small"> · model value {result.commodity}</span>}
          </p>
          <ol className="classify-steps">
            {result.steps.map((s) => (
              <li key={s.step}>
                <strong>{s.step}:</strong> {s.basis} → {s.resultLabel ?? LEVEL_LABEL[s.result]}
              </li>
            ))}
          </ol>
          {result.warnings.map((w) => (
            <p key={w} className="warn-text small">
              {w}
            </p>
          ))}
          {result.level === "noncombustible" && <p className="muted small">Noncombustible goods need no sprinklers by themselves, but the building, occupancy and handling usually do (2.2.1.1).</p>}
          {applyRow(result.commodity)}
          {applied && (
            <p className="muted small" role="status">
              {applied}
            </p>
          )}
        </div>
      </div>

      <div className="card">
        <h2>Look up an example (DS 8-1 Table 2.3)</h2>
        <label className="field">
          Search 210 example materials
          <input type="search" placeholder="e.g. tissue, PET bottles, mattresses" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {query && !found.length && <p className="muted small">No example matches; use the three steps above.</p>}
        {found.length > 0 && (
          <table className="sheet-table classify-examples">
            <thead>
              <tr>
                <th>Item</th>
                <th>Material</th>
                <th>Class</th>
                {model && storageAreas.length > 0 && <th />}
              </tr>
            </thead>
            <tbody>
              {found.map((e) => {
                const c = exampleCommodity(e.class, cartoned);
                return (
                  <tr key={e.item}>
                    <td>{e.item}</td>
                    <td>
                      {e.material}
                      <div className="muted small">{e.category}</div>
                    </td>
                    <td>{e.class}</td>
                    {model && storageAreas.length > 0 && (
                      <td>
                        {c && (
                          <button className="btn" onClick={() => apply(c)} title={/^(UP|EP)\b/.test(e.class) ? "UP / EP: cartoned or not follows the packaging chosen above" : undefined}>
                            Use
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
