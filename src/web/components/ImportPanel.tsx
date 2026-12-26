import { useRef, useState } from "react";
import { parseIfc } from "../../shared/importers/ifc";
import { normalizeModel } from "../../shared/model";
import { normalizeSite, splitModel, uniqueNames } from "../../shared/site";
import type { LoadedModel, SiteMember } from "../App";
import type { User } from "../account";
import { Projects } from "./Projects";
import { COMMON_SCALES, planFromVectors, type PdfVectors } from "../../shared/importers/pdf-plan";
import { readPdfVectors } from "../../shared/importers/pdf-read";
import { loadPdfJs } from "../pdf";
import { STANDALONE } from "../env";
import warehousePlan from "../../../samples/warehouse-plan.pdf?url";
import distributionCenter from "../../../samples/distribution-center.json?raw";
import officeCompliant from "../../../samples/office-compliant.json?raw";
import smallPlant from "../../../samples/small-plant.ifc?raw";

const SAMPLES = [
  { file: "distribution-center.json", text: distributionCenter, label: "Distribution center", hint: "Warehouse with ESFR racks — many issues" },
  { file: "office-compliant.json", text: officeCompliant, label: "Office building", hint: "Fully compliant example" },
  { file: "small-plant.ifc", text: smallPlant, label: "Small plant (IFC)", hint: "BIM model import" },
];

type PendingPdf = { name: string; vectors: PdfVectors & { pages: number; pageNumber: number }; scale: number };

export function ImportPanel({ onLoaded: deliver, current, user = null, addDefault = false }: { onLoaded: (l: LoadedModel) => void; current?: LoadedModel | null; user?: User | null; addDefault?: boolean }) {
  const [addToSite, setAddToSite] = useState(addDefault);
  // With "add as another building", the new building(s) join the loaded model as one site.
  const onLoaded = (l: LoadedModel) => {
    if (!addToSite || !current) return deliver(l);
    const old: SiteMember[] = current.site?.members ?? [{ model: current.model, source: current.source, ifcText: current.ifcText }];
    const added: SiteMember[] = l.site?.members ?? [{ model: l.model, source: l.source, ifcText: l.ifcText }];
    const names = uniqueNames([...old, ...added].map((m) => m.model));
    const members = [...old, ...added].map((m, i) => ({ ...m, model: names[i] }));
    const index = old.length;
    deliver({
      ...members[index],
      notes: [...l.notes, `Added to the site as building ${index + 1} of ${members.length}.`],
      site: { name: current.site?.name ?? `${current.model.name} site`, sharedWaterSupply: current.site?.sharedWaterSupply ?? true, index, members },
    });
  };
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [pendingPdf, setPendingPdf] = useState<PendingPdf | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleFiles(list: FileList | File[]) {
    const files = [...list];
    if (!files.length) return;
    setError(null);
    try {
      if (files.length > 1) throw new Error("Upload one model file at a time.");
      const file = files[0];
      if (/\.pdf$/i.test(file.name)) return await readPdf(file.name, new Uint8Array(await file.arrayBuffer()));
      if (!/\.(json|ifc)$/i.test(file.name)) throw new Error(`${file.name} isn't a supported file. Upload a building model as .ifc or .json, or a vector PDF floor plan.`);
      await readModelFile(file.name, await file.text());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function readPdf(name: string, data: Uint8Array) {
    setBusy("Reading PDF floor plan…");
    setPendingPdf(null);
    const vectors = await readPdfVectors(await loadPdfJs(), data);
    const first = planFromVectors(vectors, name.replace(/\.pdf$/i, ""));
    // Without a scale on the sheet (or area labels to work it out), ask before guessing sizes.
    if (first.scale.source === "assumed" && first.rooms > 0) {
      setPendingPdf({ name, vectors, scale: 3 });
      return;
    }
    finishPdf(name, vectors, first);
  }

  function finishPdf(name: string, vectors: PendingPdf["vectors"], result: ReturnType<typeof planFromVectors>) {
    if (!result.rooms) throw new Error(`${name}: ${result.notes[0]}`);
    setPendingPdf(null);
    const page = vectors.pages > 1 ? `, page ${vectors.pageNumber} of ${vectors.pages}` : "";
    onLoaded({ model: result.model, source: `${name} (PDF plan${page}: ${result.rooms} rooms at ${result.scale.label})`, notes: result.notes });
  }

  async function readModelFile(name: string, text: string) {
    if (/\.ifc$/i.test(name) || text.startsWith("ISO-10303-21")) {
      setBusy("Reading IFC model…");
      const { model, notes, stats, restored, buildings } = parseIfc(text, name);
      const source = `${name} (IFC: ${stats.spaces} spaces, ${stats.fireWalls} fire walls, ${stats.sprinklers} sprinklers)`;
      const allNotes = restored ? notes : [...notes, "IFC models rarely carry water supply, site hazard or sprinkler design data; fill these in on the Model tab or answer them in the fix plan."];
      if (buildings) {
        const members = splitModel(model, buildings).map((m) => ({ model: m, source: `${name} › ${m.name}`, ifcText: text }));
        onLoaded({ ...members[0], notes: allNotes, site: { name: model.name, sharedWaterSupply: true, index: 0, members } });
        return;
      }
      onLoaded({ model, ifcText: text, source, notes: allNotes });
      return;
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`${name} is not valid JSON or IFC.`);
    }
    const site = normalizeSite(json);
    if (site) {
      const names = uniqueNames(site.site.buildings);
      const members = names.map((m) => ({ model: m, source: `${name} › ${m.name}` }));
      onLoaded({ ...members[0], notes: site.issues.map((i) => `Schema: ${i}`), site: { name: site.site.name, sharedWaterSupply: site.site.sharedWaterSupply, index: 0, members } });
      return;
    }
    const { model, issues } = normalizeModel(json);
    onLoaded({ model, source: name, notes: issues.map((i) => `Schema: ${i}`) });
  }

  async function loadSample(file: string, text: string) {
    setError(null);
    try {
      await readModelFile(file, text);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="import">
      <div
        className={`dropzone ${dragging ? "dragging" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
      >
        <input
          ref={inputRef}
          type="file"
          hidden
          accept=".json,.ifc,.pdf"
          onChange={(e) => e.target.files && handleFiles(e.target.files)}
        />
        <div className="drop-icon" aria-hidden>
          ↓
        </div>
        <h2>Drop a building model</h2>
        <p className="muted">IFC, JSON or a vector PDF floor plan — or click to choose a file</p>
        <p className="local-note">
          <span aria-hidden>🔒</span> Opened and checked on this computer. The file is never uploaded.
        </p>
        {current && (
          <label className="add-to-site" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
            <input type="checkbox" checked={addToSite} onChange={(e) => setAddToSite(e.target.checked)} /> Add as another building on the {current.site ? `“${current.site.name}”` : `“${current.model.name}”`} site
          </label>
        )}
        {busy && <p className="busy" role="status">{busy}</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>

      {pendingPdf && (
        <div className="card pdf-scale" role="group" aria-label="Drawing scale">
          <p>
            <strong>{pendingPdf.name}</strong>: found {planFromVectors(pendingPdf.vectors, "").rooms} rooms, but no drawing scale on the sheet. What scale is it drawn at?
          </p>
          <div className="pdf-scale-row">
            <select value={pendingPdf.scale} onChange={(e) => setPendingPdf({ ...pendingPdf, scale: Number(e.target.value) })} aria-label="Drawing scale">
              {COMMON_SCALES.map((sc, i) => (
                <option key={sc.label} value={i}>
                  {sc.label}
                </option>
              ))}
            </select>
            <button
              className="btn primary"
              onClick={() => {
                try {
                  finishPdf(pendingPdf.name, pendingPdf.vectors, planFromVectors(pendingPdf.vectors, pendingPdf.name.replace(/\.pdf$/i, ""), COMMON_SCALES[pendingPdf.scale]));
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              Import plan
            </button>
            <button className="btn" onClick={() => setPendingPdf(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {!STANDALONE && (
        <div className="card demo">
          <div className="demo-text">
            <h3>See it in under a minute</h3>
            <p className="muted">
              A walk through the sample distribution center: why your client's model never leaves your computer, the dashboard, a DS 8-9 storage finding, the fix
              plan taking the score from 52% to 100%, the commodity classifier and opt-in sharing.
            </p>
            <p className="muted small">Want to try it yourself? Load the distribution center sample below.</p>
          </div>
          <video className="demo-video" src="/media/demo.mp4?v=2" poster="/media/demo-poster.jpg?v=2" controls preload="none" playsInline aria-label="51-second demo of FM Standards Checker" />
        </div>
      )}

      <div className="import-grid">
        <ImportCard title="BIM model" formats="IFC 2x3 / IFC4">
          Reads spaces, areas, heights, fire ratings of walls and doors, sprinkler terminals, roof ratings and transformers from standard property sets.
        </ImportCard>
        <ImportCard title="PDF floor plan" formats="vector .pdf">
          Reads rooms from closed outlines (room boundaries, area plans, colour fills) and names them from the text inside. Scanned drawings can't be read.
        </ImportCard>
        <ImportCard title="Building model JSON" formats=".json">
          The checker's own format. Missing keys are treated as unknown. Copy one from the Model tab to use as a template.
        </ImportCard>
      </div>

      <h3 className="section-title">Or try a sample</h3>
      <div className="samples">
        {SAMPLES.map((s) => (
          <button key={s.file} className="sample" onClick={() => loadSample(s.file, s.text)} disabled={!!busy}>
            <strong>{s.label}</strong>
            <span className="muted small">{s.hint}</span>
          </button>
        ))}
        <button
          className="sample"
          disabled={!!busy}
          onClick={async () => {
            setError(null);
            try {
              // Inlined as a data: URL in the single-file build, where fetch may be blocked.
              const bytes = warehousePlan.startsWith("data:")
                ? Uint8Array.from(atob(warehousePlan.slice(warehousePlan.indexOf(",") + 1)), (c) => c.charCodeAt(0))
                : new Uint8Array(await (await fetch(warehousePlan)).arrayBuffer());
              await readPdf("warehouse-plan.pdf", bytes);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(null);
            }
          }}
        >
          <strong>Warehouse plan (PDF)</strong>
          <span className="muted small">Vector floor plan import</span>
        </button>
      </div>

      <Projects onLoaded={onLoaded} user={user} />
    </section>
  );
}

function ImportCard({ title, formats, children }: { title: string; formats: string; children: React.ReactNode }) {
  return (
    <div className="card">
      <div className="card-head">
        <h3>{title}</h3>
        <span className="chip">{formats}</span>
      </div>
      <div className="muted small">{children}</div>
    </div>
  );
}

