import { useMemo, useState } from "react";
import { CRITERIA_VERSION } from "../../shared/criteria-log";
import { evaluate } from "../../shared/engine";
import { describePath, diffPaths } from "../../shared/paths";
import type { Finding } from "../../shared/types";
import type { LoadedModel } from "../App";
import { deleteVersion, listProjects, type Version } from "../projects";
import { STATUS_META } from "./Dashboard";

/** Saved projects and their versions, with a side-by-side compare of any two. */
export function Projects({ onLoaded }: { onLoaded: (l: LoadedModel) => void }) {
  const [projects, setProjects] = useState(listProjects);
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  if (!projects.length) return null;

  const all = projects.flatMap((p) => p.versions);
  const pair = picked.map((id) => all.find((v) => v.id === id)).filter((v): v is Version => !!v);
  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur.slice(-1), id]));

  return (
    <div className="projects">
      <h3 className="section-title">Saved projects</h3>
      <p className="muted small">Saved in this browser only. Tick two versions to compare them.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {projects.map((p) => (
        <div key={p.name} className="card project">
          <h4>{p.name}</h4>
          <ul className="versions">
            {[...p.versions].reverse().map((v) => {
              const r = evaluate(v.model);
              return (
                <li key={v.id}>
                  <label className="pick">
                    <input type="checkbox" checked={picked.includes(v.id)} onChange={() => toggle(v.id)} aria-label={`Compare ${v.label}`} />
                    <span>
                      <strong>{v.label}</strong>
                      <span className="muted small"> · {new Date(v.at).toLocaleString()} · score {r.score}% · {r.counts.fail} failing</span>
                    </span>
                  </label>
                  <span className="version-actions">
                    <button className="btn small" onClick={() => onLoaded({ model: v.model, source: `${v.label} (saved ${new Date(v.at).toLocaleDateString()})`, notes: [], ifcText: v.ifcText })}>
                      Open
                    </button>
                    <button
                      className="btn small ghost"
                      onClick={() => {
                        setError(deleteVersion(p.name, v.id));
                        setPicked((cur) => cur.filter((x) => x !== v.id));
                        setProjects(listProjects());
                      }}
                    >
                      Delete
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {pair.length === 2 && <Compare a={pair[0].at < pair[1].at ? pair[0] : pair[1]} b={pair[0].at < pair[1].at ? pair[1] : pair[0]} />}
    </div>
  );
}

const key = (f: Finding) => `${f.ruleId}|${f.location ?? ""}`;

function Compare({ a, b }: { a: Version; b: Version }) {
  const { ra, rb, changed, fixed, broke, fields } = useMemo(() => {
    const ra = evaluate(a.model);
    const rb = evaluate(b.model);
    const before = new Map(ra.findings.map((f) => [key(f), f]));
    const changed = rb.findings.filter((f) => before.get(key(f))?.status !== f.status);
    const fixed = changed.filter((f) => before.get(key(f)) && before.get(key(f))!.status !== "pass" && f.status === "pass");
    const broke = changed.filter((f) => f.status === "fail");
    const fields = diffPaths(a.model, b.model);
    return { ra, rb, changed, fixed, broke, fields };
  }, [a, b]);
  return (
    <div className="card compare" aria-live="polite">
      <h4>
        {a.label} → {b.label}
      </h4>
      <div className="compare-kpis">
        <span>
          Score <strong>{ra.score}%</strong> → <strong>{rb.score}%</strong>
        </span>
        {(["fail", "warning", "unknown", "pass"] as const).map((s) => (
          <span key={s}>
            {STATUS_META[s].label}: {ra.counts[s]} → <strong>{rb.counts[s]}</strong>
          </span>
        ))}
      </div>
      <p className="small muted">
        Both versions are checked here against the current criteria ({CRITERIA_VERSION}).
        {[a, b].some((v) => v.criteria !== CRITERIA_VERSION) &&
          ` ${[a, b]
            .filter((v) => v.criteria !== CRITERIA_VERSION)
            .map((v) => `“${v.label}” was saved under ${v.criteria ? `criteria ${v.criteria}` : "earlier criteria"}`)
            .join("; ")}, so its results then may differ — see Guide → Criteria sources for what changed.`}
      </p>
      <p className="small">
        {fixed.length} resolved, {broke.length} now failing, {changed.length} changed status in all; {fields.length} model value{fields.length === 1 ? "" : "s"} differ.
      </p>
      {changed.length > 0 && (
        <table className="changes">
          <thead>
            <tr>
              <th>Check</th>
              <th>Before</th>
              <th>After</th>
            </tr>
          </thead>
          <tbody>
            {changed.slice(0, 40).map((f) => {
              const was = ra.findings.find((x) => key(x) === key(f))?.status;
              return (
                <tr key={key(f)}>
                  <td>
                    {f.title}
                    {f.location ? <span className="muted"> · {f.location}</span> : null}
                  </td>
                  <td>{was ? STATUS_META[was].label : "—"}</td>
                  <td>{STATUS_META[f.status].label}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {fields.length > 0 && (
        <details>
          <summary className="small">Changed values ({fields.length})</summary>
          <ul className="small field-list">
            {fields.slice(0, 80).map((p) => (
              <li key={p}>{describePath(b.model, p)}</li>
            ))}
            {fields.length > 80 && <li className="muted">…and {fields.length - 80} more</li>}
          </ul>
        </details>
      )}
    </div>
  );
}
