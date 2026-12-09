import { useMemo, useState } from "react";
import { CRITERIA_VERSION } from "../../shared/criteria-log";
import { evaluate } from "../../shared/engine";
import { describePath, diffPaths } from "../../shared/paths";
import type { Finding } from "../../shared/types";
import type { LoadedModel } from "../App";
import { STANDALONE, copyText } from "../env";
import {
  deleteSharedVersion,
  deleteVersion,
  forgetShared,
  listProjects,
  shareProject,
  shareUrl,
  sharedLinks,
  stopSharing,
  syncProject,
  type Version,
} from "../projects";
import { STATUS_META } from "./Dashboard";

/** Saved projects and their versions, with a side-by-side compare of any two. */
export function Projects({ onLoaded }: { onLoaded: (l: LoadedModel) => void }) {
  const [projects, setProjects] = useState(listProjects);
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [links, setLinks] = useState(sharedLinks);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Record<string, string>>({});
  if (!projects.length) return null;
  const copyLink = async (name: string, edit: boolean, done: string) => {
    const ok = await copyText(shareUrl(links[name], edit));
    setNote((n) => ({ ...n, [name]: ok ? done : "Copy blocked by the browser." }));
  };

  const refresh = () => {
    setProjects(listProjects());
    setLinks(sharedLinks());
  };
  const run = async (name: string, what: string, f: () => Promise<string | null | void>) => {
    setBusy(name);
    setError(null);
    try {
      const err = await f();
      if (err) setError(err);
      else setNote((n) => ({ ...n, [name]: what }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
      refresh();
    }
  };


  const all = projects.flatMap((p) => p.versions);
  const pair = picked.map((id) => all.find((v) => v.id === id)).filter((v): v is Version => !!v);
  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur.slice(-1), id]));

  return (
    <div className="projects">
      <h3 className="section-title">Saved projects</h3>
      <p className="muted small">
        Saved in this browser. {STANDALONE ? "" : "Share a project to open it on another computer or send it to a colleague. "}Tick two versions to compare them.
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      {projects.map((p) => (
        <div key={p.name} className="card project">
          <div className="project-head">
            <h4>
              {p.name}
              {links[p.name] && <span className={`share-badge ${links[p.name].editKey ? "edit" : "view"}`}>{links[p.name].editKey ? "Shared" : "Shared · view only"}</span>}
            </h4>
            {!STANDALONE && (
              <span className="version-actions">
                {!links[p.name] ? (
                  <button
                    className="btn small"
                    disabled={busy === p.name}
                    title="Upload this project's versions and get a link"
                    onClick={() => run(p.name, "Shared. Copy the edit link for your team, or the view link for anyone who should only look.", async () => void (await shareProject(p.name)))}
                  >
                    Share
                  </button>
                ) : (
                  <>
                    <button className="btn small" disabled={busy === p.name} onClick={() => run(p.name, "Up to date with the shared link.", () => syncProject(p.name))}>
                      {busy === p.name ? "Syncing…" : "Sync"}
                    </button>
                    <button
                      className="btn small"
                      onClick={() => copyLink(p.name, false, "View link copied.")}
                    >
                      Copy view link
                    </button>
                    {links[p.name].editKey && (
                      <button
                        className="btn small"
                        title="Anyone with this link can add and delete versions"
                        onClick={() => copyLink(p.name, true, "Edit link copied — anyone with it can add and delete versions.")}
                      >
                        Copy edit link
                      </button>
                    )}
                    <button
                      className="btn small ghost"
                      onClick={() =>
                        links[p.name].editKey
                          ? confirm(`Stop sharing “${p.name}”? Its links stop working for everyone. Your copy in this browser stays.`) &&
                            run(p.name, "No longer shared.", () => stopSharing(p.name))
                          : (forgetShared(p.name), refresh())
                      }
                    >
                      {links[p.name].editKey ? "Stop sharing" : "Unlink"}
                    </button>
                  </>
                )}
              </span>
            )}
          </div>
          {note[p.name] && (
            <p className="small muted" role="status">
              {note[p.name]}
            </p>
          )}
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
                        setPicked((cur) => cur.filter((x) => x !== v.id));
                        if (!links[p.name]?.editKey) {
                          setError(deleteVersion(p.name, v.id));
                          return refresh();
                        }
                        // Shared: delete on the server first so the next sync doesn't bring it back.
                        run(p.name, "Version deleted here and on the shared link.", async () => {
                          await deleteSharedVersion(p.name, v.id);
                          return deleteVersion(p.name, v.id);
                        });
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
