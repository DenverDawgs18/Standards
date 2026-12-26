import { useEffect, useMemo, useState } from "react";
import { SOURCES, sourceStatus } from "../../shared/criteria";
import { CRITERIA_VERSION } from "../../shared/criteria-log";
import { editionNote } from "./Sources";
import { SEVERITY_ORDER } from "../../shared/engine";
import type { Category, Finding, Report, Severity, Status } from "../../shared/types";
import type { LoadedModel } from "../App";
import { usePrivate } from "../privacy";
import { STANDALONE, copyText } from "../env";
import { PlanView } from "./PlanView";
import { addComment, deleteComment, findingKey, getCollab, resolveComment, saveVersion, setTask, sharedLinks, syncProject, type ServerProject, type Task } from "../projects";
import type { User } from "../account";
import { findingsBcf } from "../../shared/exporters/bcf";
import { findingsCsv, findingsTsv, findingsXlsx } from "../../shared/exporters/findings";

export const STATUS_META: Record<Status, { label: string; icon: string; cls: string }> = {
  fail: { label: "Fails", icon: "✕", cls: "s-fail" },
  warning: { label: "Warning", icon: "!", cls: "s-warning" },
  unknown: { label: "Needs info", icon: "?", cls: "s-unknown" },
  pass: { label: "Passes", icon: "✓", cls: "s-pass" },
};
const STATUS_ORDER: Status[] = ["fail", "warning", "unknown", "pass"];

const VERDICT = {
  "non-compliant": { title: "Does not meet FM data sheet criteria", cls: "v-fail", icon: "✕" },
  incomplete: { title: "No failures found, but some checks need more information", cls: "v-unknown", icon: "?" },
  compliant: { title: "Meets all checked FM data sheet criteria", cls: "v-pass", icon: "✓" },
} as const;

export function Dashboard({ report, loaded, user = null, onEditModel, onFixPlan }: { report: Report; loaded: LoadedModel; user?: User | null; onEditModel: () => void; onFixPlan: () => void }) {
  // Comments and assignments, when this building is a shared project.
  const project = loaded.model.name;
  const priv = usePrivate();
  const shared = !STANDALONE && !priv && !!sharedLinks()[project];
  const [collab, setCollab] = useState<ServerProject | null>(null);
  const [collabError, setCollabError] = useState<string | null>(null);
  useEffect(() => {
    setCollab(null);
    if (!shared) return;
    getCollab(project).then(
      (p) => (setCollab(p), setCollabError(null)),
      (e: Error) => setCollabError(e.message),
    );
  }, [project, shared, user]);
  const tracking = collab ? { tasks: collab.tasks, comments: collab.comments } : undefined;
  const [statusFilter, setStatusFilter] = useState<Status | "all" | "open">("open");
  const [categoryFilter, setCategoryFilter] = useState<Category | "all">("all");
  const [severityFilter, setSeverityFilter] = useState<Severity | "all">("all");
  const [query, setQuery] = useState("");
  const [room, setRoom] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const categories = useMemo(() => groupByCategory(report.findings), [report]);
  const sheets = useMemo(() => groupBySheet(report.findings), [report]);

  const filtered = report.findings.filter(
    (f) =>
      (statusFilter === "all" || (statusFilter === "open" ? f.status !== "pass" : f.status === statusFilter)) &&
      (categoryFilter === "all" || f.category === categoryFilter) &&
      (severityFilter === "all" || f.severity === severityFilter) &&
      (!room || f.location === room) &&
      (!query || `${f.title} ${f.message} ${f.location ?? ""} DS ${f.dataSheet}`.toLowerCase().includes(query.toLowerCase())),
  );
  const v = VERDICT[report.verdict];
  const criticalFails = report.findings.filter((f) => f.status === "fail" && f.severity === "critical").length;

  return (
    <section className="dashboard">
      <div className="print-only print-head">
        <strong>FM Standards Checker report</strong> · {loaded.source} · {new Date().toLocaleDateString()} · score {report.score}%
        {!shared && <> · Checked in the browser; the model was not uploaded</>}
      </div>
      <div className={`verdict ${v.cls}`}>
        <span className="verdict-icon" aria-hidden>
          {v.icon}
        </span>
        <div className="verdict-text">
          <p className="muted small">{report.buildingName}</p>
          <h2>{v.title}</h2>
          <p className="small">
            {report.counts.fail > 0
              ? `${report.counts.fail} failing check${report.counts.fail === 1 ? "" : "s"}${criticalFails ? `, ${criticalFails} critical` : ""}. Fix the critical items first — they are the most likely to lead to a large loss.`
              : report.counts.unknown > 0
                ? `Add the missing information to finish the review.`
                : `All ${report.counts.pass} checks pass.`}
          </p>
        </div>
        <div className="verdict-actions">
          {report.counts.fail + report.counts.warning + report.counts.unknown > 0 && (
            <button className="btn primary" onClick={onFixPlan}>
              {report.counts.fail + report.counts.warning > 0 ? "Get fixes" : "Fill in missing info"}
            </button>
          )}
          <button className="btn" onClick={onEditModel}>
            Edit model
          </button>
          <button
            className="btn"
            onClick={async () => {
              const err = saveVersion(loaded.model, loaded.source, "", loaded.ifcText);
              if (err) return setCopied(err);
              if (priv) return setCopied("Saved in this browser only (private mode: nothing uploaded) — find it under Import › Saved projects");
              if (!sharedLinks()[loaded.model.name]?.editKey) return setCopied("Saved in this browser — find it under Import › Saved projects");
              setCopied("Saved — uploading to the shared link…");
              try {
                setCopied((await syncProject(loaded.model.name)) ?? "Saved and uploaded to the shared link");
              } catch (e) {
                setCopied(`Saved here, but not uploaded: ${(e as Error).message} Use Sync under Saved projects.`);
              }
            }}
          >
            Save version
          </button>
          <button
            className="btn"
            onClick={async () => setCopied((await copyText(JSON.stringify(report, null, 2))) ? "Report copied" : "Copy blocked by the browser")}
          >
            Copy report JSON
          </button>
          <button
            className="btn"
            title="Copies the findings as a table you can paste into Excel or Google Sheets"
            onClick={async () => setCopied((await copyText(findingsTsv(report, { tracking }))) ? "Findings copied — paste into a spreadsheet" : "Copy blocked by the browser")}
          >
            Copy findings table
          </button>
          {!STANDALONE && (
            <>
              <button className="btn" onClick={() => download(findingsXlsx(report, { tracking }), "xlsx", report)} title="Findings with owner, due date and status columns for tracking fixes">
                Findings (Excel)
              </button>
              <button className="btn" onClick={() => download(findingsCsv(report, { tracking }), "csv", report)}>
                Findings (CSV)
              </button>
              <button
                className="btn"
                title="BCF 2.1 issues for Revit, Navisworks, Solibri, BIMcollab and other BIM tools; IFC models link each issue to its space"
                onClick={() =>
                  download(
                    findingsBcf(report, loaded.model, { ifcText: loaded.ifcText, ifcFilename: /^(.*?\.ifc)\b/i.exec(loaded.source)?.[1] }),
                    "bcfzip",
                    report,
                  )
                }
              >
                Issues (BCF)
              </button>
              <button className="btn" onClick={() => downloadReport(report)}>
                Export report
              </button>
              <button className="btn" onClick={() => window.print()} title="Print, or save as PDF from the print dialog">
                Print / PDF
              </button>
            </>
          )}
          {copied && <span className="muted small" role="status">{copied}</span>}
        </div>
      </div>

      {loaded.notes.length > 0 && (
        <details className="notes">
          <summary>
            Import notes from <strong>{loaded.source}</strong> ({loaded.notes.length})
          </summary>
          <ul>
            {loaded.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </details>
      )}

      <div className="kpis">
        <div className="kpi">
          <span className="kpi-label">Compliance score</span>
          <span className="kpi-value">{report.score}%</span>
          <span className="muted small">weighted by severity, of checks with data</span>
        </div>
        {STATUS_ORDER.map((s) => (
          <button
            key={s}
            className={`kpi kpi-btn ${statusFilter === s ? "selected" : ""}`}
            onClick={() => setStatusFilter(statusFilter === s ? "open" : s)}
            aria-pressed={statusFilter === s}
          >
            <span className="kpi-label">
              <StatusBadge status={s} />
            </span>
            <span className="kpi-value">{report.counts[s]}</span>
            <span className="muted small">{s === "unknown" ? "missing inputs" : "checks"}</span>
          </button>
        ))}
      </div>

      <PlanView model={loaded.model} findings={report.findings} selected={room} onSelect={setRoom} />

      <div className="panels">
        <div className="panel">
          <div className="panel-head">
            <h3>By category</h3>
            <Legend />
          </div>
          <div className="bars">
            {categories.map(([cat, counts]) => (
              <StackedBar
                key={cat}
                label={cat}
                counts={counts}
                active={categoryFilter === cat}
                onClick={() => setCategoryFilter(categoryFilter === cat ? "all" : cat)}
              />
            ))}
          </div>
        </div>
        <div className="panel">
          <div className="panel-head">
            <h3>By FM data sheet</h3>
          </div>
          <table className="sheet-table">
            <thead>
              <tr>
                <th>Data sheet</th>
                <th className="num">Fail</th>
                <th className="num">Warn</th>
                <th className="num">Info</th>
                <th className="num">Pass</th>
              </tr>
            </thead>
            <tbody>
              {sheets.map(([id, c]) => (
                <tr key={id} className={c.fail ? "row-fail" : ""}>
                  <td>
                    <span className="ds">DS {id}</span> {SOURCES[id as keyof typeof SOURCES]?.title}
                    {sourceStatus(id) === "review-due" && <span className="src-status src-due"> check edition</span>}
                  </td>
                  <td className="num">{c.fail || ""}</td>
                  <td className="num">{c.warning || ""}</td>
                  <td className="num">{c.unknown || ""}</td>
                  <td className="num">{c.pass || ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className="filters">
          <h3>Findings</h3>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)} aria-label="Status">
            <option value="open">Open issues (not passing)</option>
            <option value="all">All results</option>
            {STATUS_ORDER.map((s) => (
              <option key={s} value={s}>
                {STATUS_META[s].label}
              </option>
            ))}
          </select>
          <select value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value as typeof severityFilter)} aria-label="Severity">
            <option value="all">Any severity</option>
            {SEVERITY_ORDER.map((s) => (
              <option key={s} value={s}>
                {cap(s)}
              </option>
            ))}
          </select>
          <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value as typeof categoryFilter)} aria-label="Category">
            <option value="all">All categories</option>
            {categories.map(([c]) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input type="search" placeholder="Search findings…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search findings" />
          <span className="muted small">
            {filtered.length} of {report.findings.length}
          </span>
        </div>
        {collabError && <p className="muted small">Comments unavailable: {collabError}</p>}
        {filtered.length === 0 ? (
          <p className="empty muted">Nothing matches these filters.</p>
        ) : (
          <ul className="findings">
            {filtered.map((f, i) => (
              <FindingRow key={`${f.ruleId}-${f.location ?? ""}-${i}`} f={f} collab={collab} project={project} onCollab={setCollab} />
            ))}
          </ul>
        )}
      </div>
      <p className="criteria-foot muted small">
        Criteria version {CRITERIA_VERSION}.{" "}
        {sheets
          .map(([id]) => [id, editionNote(id)] as const)
          .filter(([, e]) => e)
          .map(([id, e]) => `DS ${id}: ${e}`)
          .join(" · ")}
        {sheets.some(([id]) => !editionNote(id)) && " · Other data sheets: values from public summaries (see Guide → Criteria sources)."}
      </p>
    </section>
  );
}

function FindingRow({ f, collab, project, onCollab }: { f: Finding; collab: ServerProject | null; project: string; onCollab: (p: ServerProject) => void }) {
  const src = SOURCES[f.dataSheet];
  const fk = findingKey(f);
  const task = collab?.tasks[fk];
  const nComments = collab?.comments.filter((c) => c.findingKey === fk && !c.resolved).length ?? 0;
  return (
    <li className={`finding ${STATUS_META[f.status].cls}`}>
      <details>
        <summary>
          <StatusBadge status={f.status} />
          <span className={`sev sev-${f.severity}`}>{cap(f.severity)}</span>
          <span className="finding-title">
            <strong>{f.title}</strong>
            {f.location && <span className="muted"> · {f.location}</span>}
            <span className="finding-msg">{f.message}</span>
          </span>
          <span className="finding-tags">
            {task && (
              <span className={`chip task-${task.status}`} title={`${TASK_STATUS[task.status]}${task.due ? `, due ${task.due}` : ""}`}>
                {task.assignee || "Unassigned"} · {TASK_STATUS[task.status]}
              </span>
            )}
            {nComments > 0 && (
              <span className="chip" title="Open comments">
                💬 {nComments}
              </span>
            )}
            <span className="ds">DS {f.dataSheet}</span>
          </span>
        </summary>
        <div className="finding-body">
          {(f.required || f.actual) && (
            <dl className="req">
              {f.required && (
                <>
                  <dt>Required</dt>
                  <dd>{f.required}</dd>
                </>
              )}
              {f.actual && (
                <>
                  <dt>This building</dt>
                  <dd>{f.actual}</dd>
                </>
              )}
            </dl>
          )}
          {f.missing && (
            <p>
              <strong>Missing:</strong>{" "}
              {f.missing.map((m) => (
                <code key={m} className="missing">
                  {m}
                </code>
              ))}
            </p>
          )}
          {f.recommendation && (
            <p>
              <strong>Recommendation:</strong> {f.recommendation}
            </p>
          )}
          <p className="muted small">
            Source: FM Data Sheet {src.dataSheet}, <em>{src.title}</em>
            {editionNote(f.dataSheet) ? ` (${editionNote(f.dataSheet)})` : ""} — {f.category}.
          </p>
          {collab && <FindingCollab fk={fk} collab={collab} project={project} onCollab={onCollab} />}
        </div>
      </details>
    </li>
  );
}

const TASK_STATUS = { open: "Open", "in-progress": "In progress", done: "Done" } as const;
const AUTHOR_KEY = "fm-standards-checker.author";

/** Assignment and comment thread for one finding of a shared project. */
function FindingCollab({ fk, collab, project, onCollab }: { fk: string; collab: ServerProject; project: string; onCollab: (p: ServerProject) => void }) {
  const task = collab.tasks[fk];
  const comments = collab.comments.filter((c) => c.findingKey === fk);
  const canEdit = collab.role !== "viewer";
  const canComment = canEdit || collab.member;
  const anonymous = !collab.member && collab.role !== "owner";
  const [assignee, setAssignee] = useState(task?.assignee ?? "");
  const [due, setDue] = useState(task?.due ?? "");
  const [status, setStatus] = useState<Task["status"]>(task?.status ?? "open");
  const [text, setText] = useState("");
  const [author, setAuthor] = useState(() => {
    try {
      return localStorage.getItem(AUTHOR_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [err, setErr] = useState<string | null>(null);
  const act = async (f: () => Promise<ServerProject>) => {
    setErr(null);
    try {
      onCollab(await f());
      return true;
    } catch (e) {
      setErr((e as Error).message);
      return false;
    }
  };
  return (
    <div className="collab">
      {canEdit ? (
        <form
          className="collab-task"
          onSubmit={(e) => {
            e.preventDefault();
            act(() => setTask(project, fk, { assignee: assignee.trim(), due: due || null, status }));
          }}
        >
          <label className="field">
            Assigned to
            <input value={assignee} maxLength={100} placeholder="Name or team" onChange={(e) => setAssignee(e.target.value)} />
          </label>
          <label className="field">
            Due
            <input type="date" value={due ?? ""} onChange={(e) => setDue(e.target.value)} />
          </label>
          <label className="field">
            Status
            <select value={status} onChange={(e) => setStatus(e.target.value as Task["status"])}>
              <option value="open">Open</option>
              <option value="in-progress">In progress</option>
              <option value="done">Done</option>
            </select>
          </label>
          <button className="btn small" type="submit">
            Save assignment
          </button>
          {task && (
            <span className="muted small">
              Last set by {task.by}, {new Date(task.at).toLocaleDateString()}
            </span>
          )}
        </form>
      ) : (
        task && (
          <p className="small">
            Assigned to <strong>{task.assignee || "nobody"}</strong> · {TASK_STATUS[task.status]}
            {task.due ? ` · due ${task.due}` : ""}
          </p>
        )
      )}
      <ul className="comments">
        {comments.map((c) => (
          <li key={c.id} className={c.resolved ? "resolved" : ""}>
            <p className="small">
              <strong>{c.author}</strong> <span className="muted">{new Date(c.at).toLocaleString()}</span>
              {c.resolved && <span className="muted"> · resolved</span>}
            </p>
            <p>{c.text}</p>
            {canComment && (
              <span className="row">
                <button className="btn small ghost" onClick={() => act(() => resolveComment(project, c.id, !c.resolved))}>
                  {c.resolved ? "Reopen" : "Resolve"}
                </button>
                {collab.role === "owner" && (
                  <button className="btn small ghost" onClick={() => act(() => deleteComment(project, c.id))}>
                    Delete
                  </button>
                )}
              </span>
            )}
          </li>
        ))}
      </ul>
      {canComment ? (
        <form
          className="collab-comment"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!text.trim()) return;
            try {
              if (anonymous) localStorage.setItem(AUTHOR_KEY, author);
            } catch {
              /* not remembered */
            }
            if (await act(() => addComment(project, fk, text.trim(), anonymous ? author.trim() || undefined : undefined))) setText("");
          }}
        >
          {anonymous && <input aria-label="Your name" placeholder="Your name" value={author} maxLength={60} onChange={(e) => setAuthor(e.target.value)} />}
          <textarea aria-label="Comment" placeholder="Add a comment for the team…" value={text} maxLength={4000} rows={2} onChange={(e) => setText(e.target.value)} />
          <button className="btn small" type="submit" disabled={!text.trim()}>
            Comment
          </button>
        </form>
      ) : (
        <p className="muted small">Sign in as a member, or open the edit link, to comment.</p>
      )}
      {err && <p className="error small">{err}</p>}
    </div>
  );
}

export function StatusBadge({ status }: { status: Status }) {
  const m = STATUS_META[status];
  return (
    <span className={`badge ${m.cls}`}>
      <span className="badge-icon" aria-hidden>
        {m.icon}
      </span>
      {m.label}
    </span>
  );
}

function Legend() {
  return (
    <div className="legend">
      {STATUS_ORDER.map((s) => (
        <span key={s} className="legend-item">
          <span className={`swatch ${STATUS_META[s].cls}`} aria-hidden />
          {STATUS_META[s].label}
        </span>
      ))}
    </div>
  );
}

function StackedBar({ label, counts, active, onClick }: { label: string; counts: Record<Status, number>; active: boolean; onClick: () => void }) {
  const total = STATUS_ORDER.reduce((s, k) => s + counts[k], 0);
  const [hover, setHover] = useState<Status | null>(null);
  return (
    <button className={`bar-row ${active ? "active" : ""}`} onClick={onClick} aria-pressed={active}>
      <span className="bar-label">{label}</span>
      <span className="bar-track" onMouseLeave={() => setHover(null)}>
        {STATUS_ORDER.filter((s) => counts[s] > 0).map((s) => (
          <span
            key={s}
            className={`bar-seg ${STATUS_META[s].cls}`}
            style={{ flexGrow: counts[s] }}
            onMouseEnter={() => setHover(s)}
            title={`${label}: ${counts[s]} ${STATUS_META[s].label.toLowerCase()}`}
          />
        ))}
        {hover && (
          <span className="tooltip" role="tooltip">
            <StatusBadge status={hover} /> {counts[hover]} of {total}
          </span>
        )}
      </span>
      <span className="bar-value">
        {counts.fail > 0 ? <strong className="fail-text">{counts.fail} failing</strong> : <span className="muted">{counts.pass}/{total} pass</span>}
      </span>
    </button>
  );
}

function groupByCategory(findings: Finding[]): [Category, Record<Status, number>][] {
  const m = new Map<Category, Record<Status, number>>();
  for (const f of findings) {
    const c = m.get(f.category) ?? { pass: 0, fail: 0, warning: 0, unknown: 0 };
    c[f.status]++;
    m.set(f.category, c);
  }
  return [...m.entries()].sort((a, b) => b[1].fail - a[1].fail || b[1].warning - a[1].warning || a[0].localeCompare(b[0]));
}

function groupBySheet(findings: Finding[]): [string, Record<Status, number>][] {
  const m = new Map<string, Record<Status, number>>();
  for (const f of findings) {
    const c = m.get(f.dataSheet) ?? { pass: 0, fail: 0, warning: 0, unknown: 0 };
    c[f.status]++;
    m.set(f.dataSheet, c);
  }
  const key = (s: string) => s.split("-").map((n) => n.padStart(3, "0")).join("-");
  return [...m.entries()].sort((a, b) => key(a[0]).localeCompare(key(b[0])));
}

const MIME = { xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", csv: "text/csv;charset=utf-8", bcfzip: "application/zip" } as const;

function download(data: Uint8Array | string, ext: keyof typeof MIME, report: Report) {
  const blob = new Blob([data as BlobPart], { type: MIME[ext] });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `fm-findings-${report.buildingName.replace(/[^\w-]+/g, "-").toLowerCase()}.${ext}`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function downloadReport(report: Report) {
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `fm-compliance-report-${report.buildingName.replace(/[^\w-]+/g, "-").toLowerCase()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
