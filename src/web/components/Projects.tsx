import { useEffect, useMemo, useState } from "react";
import { CRITERIA_VERSION } from "../../shared/criteria-log";
import { evaluate } from "../../shared/engine";
import { describePath, diffPaths } from "../../shared/paths";
import type { Finding } from "../../shared/types";
import type { LoadedModel } from "../App";
import type { User } from "../account";
import { STANDALONE, copyText } from "../env";
import {
  claimProject,
  deleteSharedVersion,
  getCollab,
  myProjects,
  openShared,
  removeMember,
  roleOf,
  setLinkAccess,
  setMember,
  type ServerProject,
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
import { usePrivate } from "../privacy";

/** Saved projects and their versions, with a side-by-side compare of any two. */
export function Projects({ onLoaded, user = null }: { onLoaded: (l: LoadedModel) => void; user?: User | null }) {
  const [projects, setProjects] = useState(listProjects);
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [links, setLinks] = useState(sharedLinks);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Record<string, string>>({});
  const [mine, setMine] = useState<Awaited<ReturnType<typeof myProjects>>>([]);
  // Private mode hides every control that talks to the server.
  const online = !STANDALONE && !usePrivate();
  useEffect(() => {
    if (!user || !online) return setMine([]);
    myProjects().then(setMine, () => setMine([]));
  }, [user, online]);
  const remote = mine.filter((r) => !Object.values(links).some((l) => l.id === r.id));
  if (!projects.length && !remote.length) return null;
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
        Saved in this browser only — not uploaded.{" "}
        {online ? "Share a project to open it on another computer or send it to a colleague; only projects you share are uploaded. " : !STANDALONE ? "Sharing is off in private mode (see the Privacy tab). " : ""}
        Tick two versions to compare them.
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      {projects.map((p) => (
        <div key={p.name} className="card project">
          <div className="project-head">
            <h4>
              {p.name}
              {links[p.name] && (
                <span className={`share-badge ${roleOf(links[p.name]) === "viewer" ? "view" : "edit"}`}>
                  {roleOf(links[p.name]) === "viewer" ? "Shared · view only" : roleOf(links[p.name]) === "owner" ? "Shared · owner" : "Shared · editor"}
                </span>
              )}
            </h4>
            {online && (
              <span className="version-actions">
                {!links[p.name] ? (
                  <button
                    className="btn small"
                    disabled={busy === p.name}
                    title="Upload this project's versions to the server and get a link"
                    onClick={() =>
                      confirm(`Upload “${p.name}” to the server? Its ${p.versions.length} saved version${p.versions.length === 1 ? "" : "s"} (the building model) will be stored there so anyone with the link can open it. Stop sharing deletes it again.`) &&
                      run(p.name, "Shared. Copy the edit link for your team, or the view link for anyone who should only look.", async () => void (await shareProject(p.name)))
                    }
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
                    {links[p.name].editKey && roleOf(links[p.name]) !== "viewer" && (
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
                        roleOf(links[p.name]) === "owner"
                          ? confirm(`Stop sharing “${p.name}”? Its links stop working for everyone. Your copy in this browser stays.`) &&
                            run(p.name, "No longer shared.", () => stopSharing(p.name))
                          : (forgetShared(p.name), refresh())
                      }
                    >
                      {roleOf(links[p.name]) === "owner" ? "Stop sharing" : "Unlink"}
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
          {links[p.name] && online && <Access name={p.name} user={user} onChanged={refresh} />}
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
                        if (!links[p.name] || roleOf(links[p.name]) === "viewer") {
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
      {remote.length > 0 && (
        <div className="card project">
          <h4>Your shared projects</h4>
          <p className="muted small">Projects you own or were added to as {user?.username}, not yet opened in this browser.</p>
          <ul className="versions">
            {remote.map((r) => (
              <li key={r.id}>
                <span>
                  <strong>{r.name}</strong>
                  <span className="muted small">
                    {" "}
                    · {r.role} · {r.versions} version{r.versions === 1 ? "" : "s"} · updated {new Date(r.updated).toLocaleDateString()}
                  </span>
                </span>
                <span className="version-actions">
                  <button
                    className="btn small"
                    disabled={busy === r.id}
                    onClick={() =>
                      run(r.id, "Opened.", async () => {
                        const { name, error } = await openShared(r.id);
                        const v = listProjects().find((x) => x.name === name)?.versions.at(-1);
                        if (v) onLoaded({ model: v.model, source: `${v.label} (shared project “${name}”)`, notes: [], ifcText: v.ifcText });
                        return error;
                      })
                    }
                  >
                    Open
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {pair.length === 2 && <Compare a={pair[0].at < pair[1].at ? pair[0] : pair[1]} b={pair[0].at < pair[1].at ? pair[1] : pair[0]} />}
    </div>
  );
}

/** Who can open a shared project: owner, members by account, and whether the links still work. */
function Access({ name, user, onChanged }: { name: string; user: User | null; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [p, setP] = useState<ServerProject | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [who, setWho] = useState("");
  const [role, setRole] = useState<"viewer" | "editor">("editor");
  const act = async (f: () => Promise<ServerProject>) => {
    setErr(null);
    try {
      setP(await f());
      onChanged();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  useEffect(() => {
    if (open) act(() => getCollab(name));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, user]);
  return (
    <details className="access" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="small">People and access</summary>
      {err && <p className="error small">{err}</p>}
      {p && (
        <div className="access-body small">
          <p>
            {p.owner ? (
              <>
                Owner: <strong>{p.owner}</strong>.{" "}
              </>
            ) : (
              "No owner yet: whoever holds the edit link controls it. "
            )}
            {p.linkAccess === "members" ? "Only members can open it; the view and edit links are off." : "Anyone with the view link can look; anyone with the edit link can change it."}
            {" "}You are {p.role === "owner" ? "the owner" : `${p.role === "editor" ? "an editor" : "a viewer"}${p.member ? " (member)" : " (by link)"}`}.
          </p>
          {!p.owner && p.role === "owner" && (
            user ? (
              <button className="btn small" onClick={() => act(() => claimProject(name))}>
                Take ownership as {user.username}
              </button>
            ) : (
              <p className="muted">Sign in (top right) to take ownership, then add people by account instead of sharing the edit link.</p>
            )
          )}
          {p.owner && p.role === "owner" && p.members && (
            <>
              <ul className="members">
                {p.members.map((m) => (
                  <li key={m.username}>
                    <strong>{m.username}</strong>
                    <select aria-label={`Role for ${m.username}`} value={m.role} onChange={(e) => act(() => setMember(name, m.username, e.target.value as "viewer" | "editor"))}>
                      <option value="viewer">Viewer (can comment)</option>
                      <option value="editor">Editor</option>
                    </select>
                    <button className="btn small ghost" onClick={() => act(() => removeMember(name, m.username))}>
                      Remove
                    </button>
                  </li>
                ))}
                {!p.members.length && <li className="muted">No members yet.</li>}
              </ul>
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (who.trim()) act(() => setMember(name, who.trim(), role)).then(() => setWho(""));
                }}
              >
                <input className="input" aria-label="Username to add" placeholder="username" value={who} onChange={(e) => setWho(e.target.value)} />
                <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value as "viewer" | "editor")}>
                  <option value="editor">Editor</option>
                  <option value="viewer">Viewer</option>
                </select>
                <button className="btn small" type="submit">
                  Add member
                </button>
              </form>
              <label className="row">
                <input type="checkbox" checked={p.linkAccess === "members"} onChange={(e) => act(() => setLinkAccess(name, e.target.checked ? "members" : "link"))} />
                Members only: turn the view and edit links off
              </label>
            </>
          )}
        </div>
      )}
    </details>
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
