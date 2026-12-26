import { CRITERIA_VERSION } from "../shared/criteria-log";
import { normalizeModel, type BuildingModel } from "../shared/model";
import { beforeServerCall } from "./privacy";

/** Saved versions of building models, kept in this browser only. */
export interface Version {
  id: string;
  at: string;
  label: string;
  source: string;
  model: BuildingModel;
  /** Original IFC, when small enough to keep, so exports can still add to it. */
  ifcText?: string;
  /** Criteria version (criteria-log.ts) in force when saved. */
  criteria?: string;
}
export interface Project {
  name: string;
  versions: Version[];
}

const KEY = "fm-standards-checker.projects";
const MAX_IFC_CHARS = 1_500_000;

export function listProjects(): Project[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as Project[];
    return raw.map((p) => ({ ...p, versions: p.versions.map((v) => ({ ...v, model: normalizeModel(v.model).model })) }));
  } catch {
    return [];
  }
}

function write(projects: Project[]): string | null {
  try {
    localStorage.setItem(KEY, JSON.stringify(projects));
    return null;
  } catch (e) {
    return (e as Error).name === "QuotaExceededError" ? "Browser storage is full — delete an old version first." : "This browser won't let the page save data.";
  }
}

/** Add a version under the model's name. Returns an error message, or null when saved. */
export function saveVersion(model: BuildingModel, source: string, label: string, ifcText?: string): string | null {
  const projects = listProjects();
  let p = projects.find((x) => x.name === model.name);
  if (!p) projects.unshift((p = { name: model.name, versions: [] }));
  p.versions.push({
    id: Math.random().toString(36).slice(2, 10),
    at: new Date().toISOString(),
    label: label || `Version ${p.versions.length + 1}`,
    source,
    model,
    ifcText: ifcText && ifcText.length <= MAX_IFC_CHARS ? ifcText : undefined,
    criteria: CRITERIA_VERSION,
  });
  return write(projects);
}

export function deleteVersion(project: string, id: string): string | null {
  const projects = listProjects()
    .map((p) => (p.name === project ? { ...p, versions: p.versions.filter((v) => v.id !== id) } : p))
    .filter((p) => p.versions.length);
  return write(projects);
}

// ---------- shared projects (server) ----------

export interface SharedLink {
  id: string;
  /** Present when this browser may add and delete versions. */
  editKey?: string;
  /** The role this browser last had (edit key and/or signed-in account). */
  role?: Role;
}
export type Role = "owner" | "editor" | "viewer";
type SharedMap = Record<string, SharedLink>;
const SHARED_KEY = "fm-standards-checker.shared";

export function sharedLinks(): SharedMap {
  try {
    return JSON.parse(localStorage.getItem(SHARED_KEY) ?? "{}") as SharedMap;
  } catch {
    return {};
  }
}
function setSharedLink(project: string, link: SharedLink | null) {
  const m = sharedLinks();
  if (link) m[project] = link;
  else delete m[project];
  try {
    localStorage.setItem(SHARED_KEY, JSON.stringify(m));
  } catch {
    /* private mode: the link still works, it just isn't remembered */
  }
}

/** Links saved before roles were recorded: an edit key meant full control. */
export const roleOf = (l: SharedLink): Role => l.role ?? (l.editKey ? "owner" : "viewer");

export function shareUrl(link: SharedLink, edit: boolean): string {
  const base = `${location.origin}${location.pathname}?shared=${link.id}`;
  // The key goes after # so it is never sent to the server in request logs.
  return edit && link.editKey ? `${base}#edit=${link.editKey}` : base;
}

export interface Comment {
  id: string;
  findingKey: string;
  text: string;
  author: string;
  account?: string;
  at: string;
  resolved?: boolean;
}
export interface Task {
  assignee: string;
  due?: string | null;
  status: "open" | "in-progress" | "done";
  by: string;
  at: string;
}
export interface ServerProject {
  id: string;
  name: string;
  updated: string;
  versions: Version[];
  editKey?: string;
  role: Role;
  member: boolean;
  owner: string | null;
  linkAccess: "link" | "members";
  members?: { username: string; role: "viewer" | "editor" }[];
  comments: Comment[];
  tasks: Record<string, Task>;
}

export async function api<T>(url: string, init: RequestInit & { key?: string } = {}): Promise<T> {
  // X-Requested-With marks the request as the app's own (the server refuses changes without it).
  const headers: Record<string, string> = { "content-type": "application/json", "x-requested-with": "fm-checker" };
  if (init.key) headers["x-edit-key"] = init.key;
  // The one door to the server: refuses in private mode, and records what is sent (Privacy tab).
  beforeServerCall(init.method ?? "GET", url, init.body);
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers });
  } catch {
    throw new Error("Couldn't reach the server. Check your connection and try again.");
  }
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `The server said ${res.status}.`);
  return body;
}

/** Replace the local copy of a project with the server's versions. */
function storeLocal(name: string, versions: Version[]): string | null {
  const projects = listProjects().filter((p) => p.name !== name);
  projects.unshift({ name, versions: versions.map((v) => ({ ...v, model: normalizeModel(v.model).model })) });
  return write(projects);
}

/** Upload a saved project and return its link (with edit key). */
export async function shareProject(name: string): Promise<SharedLink> {
  const p = listProjects().find((x) => x.name === name);
  if (!p) throw new Error("That project isn't saved in this browser.");
  const r = await api<ServerProject>("/api/shared", { method: "POST", body: JSON.stringify({ name, versions: p.versions }) });
  const link = { id: r.id, editKey: r.editKey, role: r.role };
  setSharedLink(name, link);
  return link;
}

/** Push local versions the server lacks, then pull the server's list. */
export async function syncProject(name: string): Promise<string | null> {
  const link = sharedLinks()[name];
  if (!link) return null;
  const local = listProjects().find((p) => p.name === name)?.versions ?? [];
  let r = await api<ServerProject>(`/api/shared/${link.id}`, { key: link.editKey });
  if (r.role !== "viewer") {
    const have = new Set(r.versions.map((v) => v.id));
    const missing = local.filter((v) => !have.has(v.id));
    if (missing.length) r = await api<ServerProject>(`/api/shared/${link.id}/versions`, { method: "POST", key: link.editKey, body: JSON.stringify({ versions: missing }) });
  }
  setSharedLink(name, { ...link, role: r.role });
  return storeLocal(name, r.versions);
}

/** Open a link: copy the shared project into this browser and remember the link. */
export async function openShared(id: string, editKey?: string): Promise<{ name: string; error: string | null }> {
  const existing = Object.entries(sharedLinks()).find(([, l]) => l.id === id);
  const r = await api<ServerProject>(`/api/shared/${encodeURIComponent(id)}`, { key: editKey ?? existing?.[1].editKey });
  // Don't overwrite an unrelated local project that happens to share the name.
  let name = existing?.[0] ?? r.name;
  if (!existing && listProjects().some((p) => p.name === name)) name = `${r.name} (shared)`;
  setSharedLink(name, { id, editKey: editKey ?? existing?.[1].editKey, role: r.role });
  return { name, error: storeLocal(name, r.versions) };
}

export async function deleteSharedVersion(name: string, versionId: string): Promise<void> {
  const link = sharedLinks()[name];
  if (link && roleOf(link) !== "viewer") await api(`/api/shared/${link.id}/versions/${encodeURIComponent(versionId)}`, { method: "DELETE", key: link.editKey });
}

export async function stopSharing(name: string): Promise<void> {
  const link = sharedLinks()[name];
  if (link && roleOf(link) === "owner") await api(`/api/shared/${link.id}`, { method: "DELETE", key: link.editKey });
  setSharedLink(name, null);
}

export function forgetShared(name: string) {
  setSharedLink(name, null);
}

// ---------- collaboration: comments, assignments, members ----------

/** Stable id of a finding within a project: its rule and location. */
export const findingKey = (f: { ruleId: string; location?: string }) => `${f.ruleId}|${f.location ?? ""}`;

function linkFor(name: string): SharedLink {
  const link = sharedLinks()[name];
  if (!link) throw new Error("This project isn't shared.");
  return link;
}
async function call(name: string, path: string, method: string, body?: unknown): Promise<ServerProject> {
  const link = linkFor(name);
  const r = await api<ServerProject>(`/api/shared/${link.id}${path}`, { method, key: link.editKey, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  if (r?.role) setSharedLink(name, { ...link, role: r.role });
  return r;
}

export const getCollab = (name: string) => call(name, "", "GET");
export const addComment = (name: string, key: string, text: string, author?: string) => call(name, "/comments", "POST", { findingKey: key, text, author });
export const resolveComment = (name: string, id: string, resolved: boolean) => call(name, `/comments/${encodeURIComponent(id)}`, "PATCH", { resolved });
export const deleteComment = (name: string, id: string) => call(name, `/comments/${encodeURIComponent(id)}`, "DELETE");
export const setTask = (name: string, key: string, task: Pick<Task, "assignee" | "due" | "status"> | null) => call(name, "/tasks", "PUT", { findingKey: key, task });
export const claimProject = (name: string) => call(name, "/claim", "POST");
export const setMember = (name: string, username: string, role: "viewer" | "editor") => call(name, "/members", "PUT", { username, role });
export const removeMember = (name: string, username: string) => call(name, `/members/${encodeURIComponent(username)}`, "DELETE");
export const setLinkAccess = (name: string, linkAccess: "link" | "members") => call(name, "/settings", "PATCH", { linkAccess });

export async function myProjects(): Promise<{ id: string; name: string; role: Role; updated: string; versions: number }[]> {
  return (await api<{ projects: { id: string; name: string; role: Role; updated: string; versions: number }[] }>("/api/me/projects")).projects;
}
