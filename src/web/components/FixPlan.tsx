import { useMemo, useState } from "react";
import { SOURCES } from "../../shared/criteria";
import { evaluate } from "../../shared/engine";
import { exportIfc } from "../../shared/exporters/ifc";
import type { BuildingModel } from "../../shared/model";
import { describePath, type FieldKind } from "../../shared/paths";
import { applyChanges, planFixes, type Change, type Step } from "../../shared/remediation";
import type { LoadedModel } from "../App";
import { STANDALONE, copyText, downloadText, fileSlug } from "../env";

interface Decision {
  step: Step;
  /** "refined" = input that reshapes the current step (e.g. room size); the step stays open. */
  outcome: "accepted" | "skipped" | "answered" | "refined";
  changes: Change[];
  before: BuildingModel;
}

/**
 * Walks the user through the plan one step at a time. After every decision the
 * plan is rebuilt from the updated model, so later steps always reflect earlier
 * answers (e.g. a new hazard category changes the sprinkler design).
 */
export function FixPlan({ loaded, hidden, onUseModel }: { loaded: LoadedModel; hidden: boolean; onUseModel: (m: BuildingModel) => void }) {
  const [model, setModel] = useState(loaded.model);
  const [history, setHistory] = useState<Decision[]>([]);
  const [finished, setFinished] = useState(false);

  const handled = useMemo(() => new Set(history.filter((d) => d.outcome !== "refined").map((d) => d.step.id)), [history]);
  const decisions = history.filter((d) => d.outcome !== "refined");
  const plan = useMemo(() => planFixes(model).filter((s) => !handled.has(s.id)), [model, handled]);
  const startReport = useMemo(() => evaluate(loaded.model), [loaded.model]);
  const report = useMemo(() => evaluate(model), [model]);
  const step = finished ? undefined : plan[0];

  const decide = (outcome: Decision["outcome"], changes: Change[]) => {
    if (!step) return;
    setHistory((h) => [...h, { step, outcome, changes, before: model }]);
    if (changes.length) setModel((m) => applyChanges(m, changes));
  };
  const back = () => {
    const last = history.at(-1);
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    setModel(last.before);
    setFinished(false);
  };

  const fixesLeft = plan.filter((s) => s.kind === "fix").length;
  const infoLeft = plan.length - fixesLeft;

  return (
    <section className="fixplan" hidden={hidden}>
      <div className="fix-head">
        <div>
          <p className="muted small">{model.name}</p>
          <h2>Fix plan</h2>
          <p className="small muted">
            One change at a time: accept it, skip it, or answer the questions. The plan updates after each step.
          </p>
        </div>
        <ScoreMove from={startReport.score} to={report.score} fails={report.counts.fail} />
      </div>

      <div className="fix-progress" aria-label="Progress">
        <span>
          <strong>{decisions.filter((d) => d.outcome !== "skipped").length}</strong> done · {decisions.filter((d) => d.outcome === "skipped").length} skipped
        </span>
        <span>
          {finished ? "Plan closed" : `${fixesLeft} fix${fixesLeft === 1 ? "" : "es"} and ${infoLeft} question${infoLeft === 1 ? "" : "s"} to go`}
        </span>
      </div>

      {step ? (
        <StepCard
          key={step.id + history.length}
          step={step}
          model={model}
          canBack={history.length > 0}
          onAccept={() => decide("accepted", step.changes)}
          onAnswer={(changes) => decide("answered", changes)}
          onSkip={() => decide("skipped", [])}
          onRefine={(changes) => decide("refined", changes)}
          onBack={back}
          onFinish={() => setFinished(true)}
        />
      ) : (
        <Summary
          loaded={loaded}
          model={model}
          history={decisions}
          startScore={startReport.score}
          score={report.score}
          remaining={report.counts}
          canResume={finished && plan.length > 0}
          onResume={() => setFinished(false)}
          onReviewSkipped={() => {
            setHistory((h) => h.filter((d) => d.outcome !== "skipped" && d.outcome !== "refined"));
            setFinished(false);
          }}
          onBack={back}
          onUseModel={() => onUseModel(model)}
        />
      )}
    </section>
  );
}

function ScoreMove({ from, to, fails }: { from: number; to: number; fails: number }) {
  return (
    <div className="score-move" aria-label={`Compliance score ${from}% now ${to}%`}>
      <span className="kpi-label">Compliance score</span>
      <span className="score-values">
        <span className="muted">{from}%</span>
        <span aria-hidden>→</span>
        <strong className={to > from ? "up" : ""}>{to}%</strong>
      </span>
      <span className="muted small">{fails} failing check{fails === 1 ? "" : "s"} left</span>
    </div>
  );
}

// ---------------------------------------------------------------- step

function StepCard(props: {
  step: Step;
  model: BuildingModel;
  canBack: boolean;
  onAccept: () => void;
  onAnswer: (c: Change[]) => void;
  onSkip: () => void;
  onRefine: (c: Change[]) => void;
  onBack: () => void;
  onFinish: () => void;
}) {
  const { step, model } = props;
  const [values, setValues] = useState<Record<string, string>>({});
  const src = SOURCES[step.dataSheet];
  const answers: Change[] = (step.fields ?? []).flatMap((f) => {
    const raw = values[f.path];
    if (raw === undefined || raw === "") return [];
    const to = f.field.kind === "number" ? Number(raw) : f.field.kind === "boolean" ? raw === "true" : raw;
    if (typeof to === "number" && !Number.isFinite(to)) return [];
    return [{ path: f.path, from: f.current, to }];
  });

  const form = (
    <form
      className="info-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (answers.length) props.onAnswer(answers);
      }}
    >
      {(step.fields ?? []).map((f) => (
        <label key={f.path} className="field">
          <span>{describePath(model, f.path)}</span>
          <FieldInput kind={f.field} value={values[f.path] ?? ""} onChange={(v) => setValues((s) => ({ ...s, [f.path]: v }))} />
        </label>
      ))}
      <button type="submit" hidden />
    </form>
  );

  return (
    <article className={`card step step-${step.kind}`} aria-live="polite">
      <div className="step-meta">
        <span className={`chip step-kind ${step.kind}`}>{step.kind === "fix" ? "Proposed fix" : "Needs info"}</span>
        <span className={`sev sev-${step.severity}`}>{cap(step.severity)}</span>
        <span className="chip" title={src?.title}>
          DS {step.dataSheet}
        </span>
      </div>
      <h3>{step.title}</h3>
      {step.location && <p className="muted small">{step.location}</p>}
      <p className="step-problem">{step.problem}</p>

      {step.kind === "fix" && (
        <>
          <p className="step-action">
            <strong>Change:</strong> {step.action}
          </p>
          {step.layout && <LayoutView layout={step.layout} />}
          {step.layout?.assumedSquare && <RoomSize model={model} areaName={step.layout.areaName} onSet={props.onRefine} />}
          <table className="changes">
            <thead>
              <tr>
                <th scope="col">Field</th>
                <th scope="col">Now</th>
                <th scope="col">Proposed</th>
              </tr>
            </thead>
            <tbody>
              {step.changes.map((c) => (
                <tr key={c.path}>
                  <td>{describePath(model, c.path)}</td>
                  <td className="muted">{show(c.from)}</td>
                  <td>
                    <strong>{show(c.to)}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {step.kind === "info" && form}
      {step.kind === "fix" && !!step.fields?.length && (
        <details className="own-values">
          <summary>Or enter the existing values instead</summary>
          {form}
        </details>
      )}

      {step.notes.length > 0 && (
        <ul className="step-notes small">
          {step.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
      {src && !src.confirmed && <p className="muted small">Criteria from DS {step.dataSheet} are not yet confirmed against the current edition.</p>}

      <div className="step-actions">
        {step.kind === "fix" ? (
          <>
            <button className="btn primary" onClick={props.onAccept}>
              Accept change
            </button>
            {answers.length > 0 && (
              <button className="btn" onClick={() => props.onAnswer(answers)}>
                Use my values
              </button>
            )}
          </>
        ) : (
          <button className="btn primary" disabled={!answers.length} onClick={() => props.onAnswer(answers)}>
            Save answers
          </button>
        )}
        <button className="btn" onClick={props.onSkip}>
          Skip
        </button>
        <span className="spacer" />
        <button className="btn" onClick={props.onBack} disabled={!props.canBack}>
          Back
        </button>
        <button className="btn" onClick={props.onFinish}>
          Finish &amp; export
        </button>
      </div>
    </article>
  );
}

function FieldInput({ kind, value, onChange }: { kind: FieldKind; value: string; onChange: (v: string) => void }) {
  if (kind.kind === "number") return <input type="number" step="any" inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} />;
  if (kind.kind === "boolean" || kind.kind === "enum") {
    const options = kind.kind === "boolean" ? [["true", "Yes"], ["false", "No"]] : kind.options.map((o) => [o, o]);
    return (
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Unknown</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    );
  }
  return <input type="text" value={value} onChange={(e) => onChange(e.target.value)} />;
}

/** Room width/length, so the layout can be drawn for the real room instead of an assumed square. */
function RoomSize({ model, areaName, onSet }: { model: BuildingModel; areaName: string; onSet: (c: Change[]) => void }) {
  const i = model.areas.findIndex((a) => a.name === areaName);
  const [w, setW] = useState("");
  const [l, setL] = useState("");
  const area = model.areas[i]?.floorArea_ft2;
  const W = Number(w);
  const L = Number(l);
  const ok = W > 0 && L > 0;
  return (
    <form
      className="room-size"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok || i < 0) return;
        onSet([
          { path: `areas[${i}].width_ft`, from: model.areas[i].width_ft, to: W },
          { path: `areas[${i}].length_ft`, from: model.areas[i].length_ft, to: L },
        ]);
      }}
    >
      <span className="small">Know the room size? Lay it out for the real room:</span>
      <label className="field">
        <span>Width (ft)</span>
        <input type="number" step="any" min="0" inputMode="decimal" value={w} onChange={(e) => setW(e.target.value)} />
      </label>
      <label className="field">
        <span>Length (ft)</span>
        <input type="number" step="any" min="0" inputMode="decimal" value={l} onChange={(e) => setL(e.target.value)} />
      </label>
      <button className="btn" type="submit" disabled={!ok}>
        Redraw layout
      </button>
      {ok && area && Math.abs(W * L - area) / area > 0.15 && (
        <span className="small warn-text">
          {W} × {L} ft is {Math.round(W * L).toLocaleString()} ft², but the model says {area.toLocaleString()} ft².
        </span>
      )}
    </form>
  );
}

/** Plan view of the room with the proposed sprinkler grid. */
function LayoutView({ layout }: { layout: NonNullable<Step["layout"]> }) {
  const W = 520;
  const pad = 28;
  const scale = Math.min((W - pad * 2) / layout.width_ft, 340 / layout.length_ft);
  const w = layout.width_ft * scale;
  const h = layout.length_ft * scale;
  const r = Math.max(1.4, Math.min(5, (Math.min(layout.spacingX_ft, layout.spacingY_ft) * scale) / 4));
  const many = layout.positions.length > 400;
  return (
    <figure className="layout">
      <svg viewBox={`0 0 ${w + pad * 2} ${h + pad * 2}`} role="img" aria-label={`Sprinkler layout for ${layout.areaName}: ${layout.columns} by ${layout.rows} grid`}>
        <rect x={pad} y={pad} width={w} height={h} className="room" />
        {layout.positions.map((p, i) => (
          <circle key={i} cx={pad + p.x_ft * scale} cy={pad + p.y_ft * scale} r={r} className="spr" />
        ))}
        {!many && layout.positions.length > 1 && layout.columns > 1 && (
          <g className="dim">
            <line x1={pad + layout.positions[0].x_ft * scale} x2={pad + layout.positions[1].x_ft * scale} y1={pad - 10} y2={pad - 10} />
            <text x={pad + ((layout.positions[0].x_ft + layout.positions[1].x_ft) / 2) * scale} y={pad - 14} textAnchor="middle">
              {layout.spacingX_ft} ft
            </text>
          </g>
        )}
        <text x={pad + w / 2} y={h + pad * 2 - 8} textAnchor="middle" className="axis-label">
          {layout.width_ft} ft
        </text>
        <text x={12} y={pad + h / 2} textAnchor="middle" className="axis-label" transform={`rotate(-90 12 ${pad + h / 2})`}>
          {layout.length_ft} ft
        </text>
      </svg>
      <figcaption className="small muted">
        {layout.areaName}: {layout.positions.length} sprinklers, {layout.columns} × {layout.rows} grid at {layout.spacingX_ft} × {layout.spacingY_ft} ft, {layout.coverage_ft2} ft² each (limit{" "}
        {layout.limits.maxSpacing_ft} ft / {layout.limits.maxCoverage_ft2} ft²). Half a spacing from the walls.
        {layout.assumedSquare && " Square room assumed: room size unknown."}
      </figcaption>
    </figure>
  );
}

// ---------------------------------------------------------------- summary

function Summary(props: {
  loaded: LoadedModel;
  model: BuildingModel;
  history: Decision[];
  startScore: number;
  score: number;
  remaining: { fail: number; warning: number; unknown: number; pass: number };
  canResume: boolean;
  onResume: () => void;
  onReviewSkipped: () => void;
  onBack: () => void;
  onUseModel: () => void;
}) {
  const { model, history, loaded } = props;
  const [status, setStatus] = useState<string | null>(null);
  const done = history.filter((d) => d.outcome !== "skipped");
  const skipped = history.filter((d) => d.outcome === "skipped");
  const sprinklers = model.areas.reduce((n, a) => n + (a.proposedSprinklers?.length ?? 0), 0);
  const slug = fileSlug(model.name);
  const fromIfc = !!loaded.ifcText;
  const json = () => JSON.stringify(model, null, 2);
  const ifc = () => exportIfc(model, loaded.ifcText);

  const save = async (kind: "json" | "ifc") => {
    const text = kind === "json" ? json() : ifc();
    if (STANDALONE) {
      setStatus((await copyText(text)) ? `${kind.toUpperCase()} copied. Paste it into a .${kind} file.` : "Copy blocked by the browser.");
      return;
    }
    downloadText(`${slug}-fm-fixed.${kind}`, text, kind === "json" ? "application/json" : "application/x-step");
    setStatus(`Saved ${slug}-fm-fixed.${kind}`);
  };

  return (
    <article className="card summary">
      <h3>{history.length ? "Plan complete" : "Nothing to fix"}</h3>
      <p>
        {done.length} change{done.length === 1 ? "" : "s"} made{skipped.length ? `, ${skipped.length} skipped` : ""}.{" "}
        {props.remaining.fail === 0 && props.remaining.warning === 0
          ? props.remaining.unknown
            ? `No failing checks; ${props.remaining.unknown} still need information.`
            : "Every check passes."
          : `${props.remaining.fail} failing and ${props.remaining.warning} warning check${props.remaining.warning === 1 ? "" : "s"} remain.`}
      </p>

      <div className="export-row">
        <button className="btn primary" onClick={() => save("ifc")}>
          {STANDALONE ? "Copy IFC" : "Export IFC"}
        </button>
        <button className="btn primary" onClick={() => save("json")}>
          {STANDALONE ? "Copy JSON" : "Export JSON"}
        </button>
        <button className="btn" onClick={props.onUseModel}>
          Use updated model
        </button>
        {status && (
          <span className="muted small" role="status">
            {status}
          </span>
        )}
      </div>
      <p className="small muted">
        IFC: {fromIfc ? `your original file with ${sprinklers ? `${sprinklers} proposed sprinkler terminals and ` : ""}FM_Compliance property sets added; nothing in it is removed.` : `a new IFC4 file with a space per area${sprinklers ? `, ${sprinklers} proposed sprinkler terminals` : ""} and FM_Compliance property sets.`}{" "}
        Both formats re-open here with every value intact.
      </p>

      {done.length > 0 && (
        <details open={done.length <= 8}>
          <summary>Changes made ({done.length})</summary>
          <ol className="done-list">
            {done.map((d) => (
              <li key={d.step.id}>
                <strong>{d.step.kind === "fix" ? d.step.action : `Answered: ${d.step.title}`}</strong>
                {d.step.location && <span className="muted"> · {d.step.location}</span>}
              </li>
            ))}
          </ol>
        </details>
      )}
      {skipped.length > 0 && (
        <details>
          <summary>Skipped ({skipped.length})</summary>
          <ul className="done-list">
            {skipped.map((d) => (
              <li key={d.step.id}>
                {d.step.title}
                {d.step.location && <span className="muted"> · {d.step.location}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="step-actions">
        {props.canResume && (
          <button className="btn" onClick={props.onResume}>
            Continue plan
          </button>
        )}
        {skipped.length > 0 && (
          <button className="btn" onClick={props.onReviewSkipped}>
            Review skipped
          </button>
        )}
        <span className="spacer" />
        <button className="btn" onClick={props.onBack} disabled={!history.length}>
          Back
        </button>
      </div>
    </article>
  );
}

function show(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v)) return `${v.length} position${v.length === 1 ? "" : "s"}`;
  return String(v);
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
