// Shared projects: a project's saved versions kept on the server so a link can
// open them on another computer. One JSON file per project.
//
// Access: by default anyone with the link can view and the edit key (stored only as a
// hash) allows changes — fine inside a trusted team. A signed-in owner can add members
// by username as viewers or editors and switch the project to members-only, which turns
// the view and edit links off. Members and editors can comment on findings and assign them.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, readdir, rename, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

export const LIMITS = { versions: 50, bodyBytes: 8_000_000, nameChars: 200, comments: 2000, commentChars: 4000, members: 100 };

const VersionSchema = z.object({
  id: z.string().regex(/^[\w-]{1,40}$/),
  at: z.string().max(40),
  label: z.string().max(200),
  source: z.string().max(500),
  model: z.record(z.string(), z.unknown()),
  ifcText: z.string().optional(),
  criteria: z.string().max(40).optional(),
});
export type SharedVersion = z.infer<typeof VersionSchema>;

export const CreateSchema = z.object({
  name: z.string().min(1).max(LIMITS.nameChars),
  versions: z.array(VersionSchema).max(LIMITS.versions),
});
export const AddSchema = z.object({ versions: z.array(VersionSchema).max(LIMITS.versions) });

/** A finding is identified by its rule and location: "ruleId|location". */
const FindingKey = z.string().min(1).max(600);
export const CommentSchema = z.object({
  findingKey: FindingKey,
  text: z.string().trim().min(1).max(LIMITS.commentChars),
  /** Name shown for edit-link users without an account. */
  author: z.string().trim().max(60).optional(),
});
export const TaskSchema = z.object({
  assignee: z.string().trim().max(100),
  due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  status: z.enum(["open", "in-progress", "done"]),
});
export const MemberSchema = z.object({ username: z.string().trim().toLowerCase().max(32), role: z.enum(["viewer", "editor"]) });
export const SettingsSchema = z.object({ linkAccess: z.enum(["link", "members"]) });

export type Role = "owner" | "editor" | "viewer";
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

interface Stored {
  id: string;
  name: string;
  keyHash: string;
  created: string;
  updated: string;
  versions: SharedVersion[];
  owner?: string;
  members?: { username: string; role: "viewer" | "editor" }[];
  linkAccess?: "link" | "members";
  comments?: Comment[];
  tasks?: Record<string, Task>;
}
export interface PublicProject {
  id: string;
  name: string;
  updated: string;
  versions: SharedVersion[];
  role: Role;
  /** True when the caller is signed in as the owner or a member (not just holding a link). */
  member: boolean;
  owner: string | null;
  linkAccess: "link" | "members";
  members?: { username: string; role: "viewer" | "editor" }[];
  comments: Comment[];
  tasks: Record<string, Task>;
}

/** Who is asking: an optional edit key from the link and an optional signed-in user. */
export interface Caller {
  key?: string;
  user?: { username: string; displayName: string } | null;
}

const ID = /^[A-Za-z0-9_-]{12}$/;
const hash = (k: string) => createHash("sha256").update(k).digest("hex");
const RANK: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 };

export class SharedStore {
  constructor(private dir: string) {}

  private file(id: string) {
    if (!ID.test(id)) throw new StoreError(404, "No shared project with that link.");
    return path.join(this.dir, `${id}.json`);
  }

  private async load(id: string): Promise<Stored> {
    try {
      return JSON.parse(await readFile(this.file(id), "utf8")) as Stored;
    } catch (e) {
      if (e instanceof StoreError) throw e;
      throw new StoreError(404, "No shared project with that link.");
    }
  }

  private async save(p: Stored) {
    await mkdir(this.dir, { recursive: true });
    const f = this.file(p.id);
    const tmp = `${f}.${randomBytes(4).toString("hex")}.tmp`;
    await writeFile(tmp, JSON.stringify(p));
    await rename(tmp, f);
  }

  private keyOk(p: Stored, key: string | undefined) {
    if (!key) return false;
    const a = Buffer.from(hash(key), "hex");
    const b = Buffer.from(p.keyHash, "hex");
    return a.length === b.length && timingSafeEqual(a, b);
  }

  /** The caller's role, or null when they may not open the project at all. */
  private role(p: Stored, c: Caller): { role: Role; member: boolean } | null {
    const u = c.user?.username;
    if (u && p.owner === u) return { role: "owner", member: true };
    const m = u ? p.members?.find((x) => x.username === u) : undefined;
    const linkRole: Role | null = p.linkAccess === "members" ? null : this.keyOk(p, c.key) ? (p.owner ? "editor" : "owner") : "viewer";
    const memberRole: Role | null = m ? m.role : null;
    const best = [linkRole, memberRole].filter((r): r is Role => r !== null).sort((a, b) => RANK[b] - RANK[a])[0];
    return best ? { role: best, member: !!m } : null;
  }

  private need(p: Stored, c: Caller, min: Role): Role {
    const r = this.role(p, c);
    if (!r)
      throw new StoreError(c.user ? 403 : 401, c.user ? "This project is open to its members only. Ask the owner to add you." : "This project is open to its members only. Sign in to open it.");
    if (RANK[r.role] < RANK[min])
      throw new StoreError(403, min === "owner" ? "Only the project's owner can do that." : r.role === "viewer" ? "You can view this project but not change it. Use the edit link, or ask the owner to make you an editor." : "Not allowed.");
    return r.role;
  }

  private view(p: Stored, c: Caller): PublicProject {
    const r = this.role(p, c)!;
    return {
      id: p.id,
      name: p.name,
      updated: p.updated,
      versions: p.versions,
      role: r.role,
      member: r.member,
      owner: p.owner ?? null,
      linkAccess: p.linkAccess ?? "link",
      ...(r.role === "owner" ? { members: p.members ?? [] } : {}),
      comments: p.comments ?? [],
      tasks: p.tasks ?? {},
    };
  }

  private touch(p: Stored) {
    p.updated = new Date().toISOString();
    return this.save(p);
  }

  async create(input: z.infer<typeof CreateSchema>, user?: Caller["user"]): Promise<{ project: PublicProject; editKey: string }> {
    const id = randomBytes(9).toString("base64url");
    const editKey = randomBytes(18).toString("base64url");
    const now = new Date().toISOString();
    const p: Stored = { id, name: input.name, keyHash: hash(editKey), created: now, updated: now, versions: dedupe(input.versions), ...(user ? { owner: user.username } : {}) };
    await this.save(p);
    return { project: this.view(p, { key: editKey, user }), editKey };
  }

  async get(id: string, c: Caller = {}): Promise<PublicProject> {
    const p = await this.load(id);
    this.need(p, c, "viewer");
    return this.view(p, c);
  }

  /** Adds versions whose ids the project doesn't have yet. */
  async add(id: string, c: Caller, versions: SharedVersion[]): Promise<PublicProject> {
    const p = await this.load(id);
    this.need(p, c, "editor");
    const merged = dedupe([...p.versions, ...versions]);
    if (merged.length > LIMITS.versions) throw new StoreError(413, `A shared project can hold ${LIMITS.versions} versions. Delete old ones first.`);
    p.versions = merged;
    await this.touch(p);
    return this.view(p, c);
  }

  async removeVersion(id: string, c: Caller, versionId: string): Promise<PublicProject> {
    const p = await this.load(id);
    this.need(p, c, "editor");
    p.versions = p.versions.filter((v) => v.id !== versionId);
    await this.touch(p);
    return this.view(p, c);
  }

  async remove(id: string, c: Caller): Promise<void> {
    const p = await this.load(id);
    this.need(p, c, "owner");
    await unlink(this.file(id));
  }

  /** A signed-in holder of the edit key takes ownership of a project that has none. */
  async claim(id: string, c: Caller): Promise<PublicProject> {
    const p = await this.load(id);
    if (!c.user) throw new StoreError(401, "Sign in to take ownership.");
    if (p.owner && p.owner !== c.user.username) throw new StoreError(409, `This project already belongs to ${p.owner}.`);
    if (!this.keyOk(p, c.key) && p.owner !== c.user.username) throw new StoreError(403, "Open the project with its edit link to take ownership.");
    p.owner = c.user.username;
    p.members = (p.members ?? []).filter((m) => m.username !== c.user!.username);
    await this.touch(p);
    return this.view(p, c);
  }

  async setMember(id: string, c: Caller, m: z.infer<typeof MemberSchema>, exists: (u: string) => Promise<boolean>): Promise<PublicProject> {
    const p = await this.load(id);
    this.need(p, c, "owner");
    if (!p.owner) throw new StoreError(409, "Sign in and take ownership before adding members.");
    if (m.username === p.owner) throw new StoreError(400, "That's the owner.");
    if (!(await exists(m.username))) throw new StoreError(404, `No account named “${m.username}”. They need to create one first.`);
    const others = (p.members ?? []).filter((x) => x.username !== m.username);
    if (others.length >= LIMITS.members) throw new StoreError(413, `A project can have ${LIMITS.members} members.`);
    p.members = [...others, m].sort((a, b) => a.username.localeCompare(b.username));
    await this.touch(p);
    return this.view(p, c);
  }

  /** Returns null when callers removed themselves and can no longer open the project. */
  async removeMember(id: string, c: Caller, username: string): Promise<PublicProject | null> {
    const p = await this.load(id);
    // Owners remove anyone; members can leave.
    if (c.user?.username !== username) this.need(p, c, "owner");
    p.members = (p.members ?? []).filter((x) => x.username !== username);
    await this.touch(p);
    return this.role(p, c) ? this.view(p, c) : null;
  }

  async settings(id: string, c: Caller, s: z.infer<typeof SettingsSchema>): Promise<PublicProject> {
    const p = await this.load(id);
    this.need(p, c, "owner");
    if (s.linkAccess === "members" && !p.owner) throw new StoreError(409, "Sign in and take ownership before turning link access off.");
    p.linkAccess = s.linkAccess;
    await this.touch(p);
    return this.view(p, c);
  }

  async addComment(id: string, c: Caller, input: z.infer<typeof CommentSchema>): Promise<PublicProject> {
    const p = await this.load(id);
    const r = this.role(p, c);
    // Signed-in members (viewers included) and editors may comment; anonymous link viewers may not.
    if (!r || (r.role === "viewer" && !r.member)) this.need(p, c, "editor");
    const comments = p.comments ?? [];
    if (comments.length >= LIMITS.comments) throw new StoreError(413, `A project can hold ${LIMITS.comments} comments.`);
    comments.push({
      id: randomBytes(6).toString("base64url"),
      findingKey: input.findingKey,
      text: input.text,
      author: c.user?.displayName || input.author || "Edit-link user",
      ...(c.user ? { account: c.user.username } : {}),
      at: new Date().toISOString(),
    });
    p.comments = comments;
    await this.touch(p);
    return this.view(p, c);
  }

  async updateComment(id: string, c: Caller, commentId: string, change: { resolved?: boolean; delete?: boolean }): Promise<PublicProject> {
    const p = await this.load(id);
    const cm = (p.comments ?? []).find((x) => x.id === commentId);
    if (!cm) throw new StoreError(404, "That comment was deleted.");
    const own = !!c.user && cm.account === c.user.username;
    if (!own) this.need(p, c, change.delete ? "owner" : "editor");
    else this.need(p, c, "viewer");
    if (change.delete) p.comments = p.comments!.filter((x) => x.id !== commentId);
    else if (change.resolved !== undefined) cm.resolved = change.resolved;
    await this.touch(p);
    return this.view(p, c);
  }

  async setTask(id: string, c: Caller, findingKey: string, t: z.infer<typeof TaskSchema> | null): Promise<PublicProject> {
    const p = await this.load(id);
    this.need(p, c, "editor");
    const tasks = p.tasks ?? {};
    if (t === null || (!t.assignee && !t.due && t.status === "open")) delete tasks[findingKey];
    else tasks[findingKey] = { ...t, by: c.user?.displayName ?? "Edit-link user", at: new Date().toISOString() };
    p.tasks = tasks;
    await this.touch(p);
    return this.view(p, c);
  }

  /** Projects the user owns or is a member of. */
  async listFor(username: string): Promise<{ id: string; name: string; role: Role; updated: string; versions: number }[]> {
    const files = await readdir(this.dir).catch(() => [] as string[]);
    const out: { id: string; name: string; role: Role; updated: string; versions: number }[] = [];
    for (const f of files) {
      if (!/^[A-Za-z0-9_-]{12}\.json$/.test(f)) continue;
      try {
        const p = JSON.parse(await readFile(path.join(this.dir, f), "utf8")) as Stored;
        const role: Role | undefined = p.owner === username ? "owner" : p.members?.find((m) => m.username === username)?.role;
        if (role) out.push({ id: p.id, name: p.name, role, updated: p.updated, versions: p.versions.length });
      } catch {
        /* skip unreadable files */
      }
    }
    return out.sort((a, b) => b.updated.localeCompare(a.updated));
  }
}

function dedupe(vs: SharedVersion[]): SharedVersion[] {
  const seen = new Set<string>();
  return vs.filter((v) => !seen.has(v.id) && !!seen.add(v.id)).sort((a, b) => a.at.localeCompare(b.at));
}

export class StoreError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
