// Shared projects: a project's saved versions kept on the server so a link can
// open them on another computer. One JSON file per project. Anyone with the
// link can view; adding or deleting versions needs the edit key, which is only
// stored as a hash.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

export const LIMITS = { versions: 50, bodyBytes: 8_000_000, nameChars: 200 };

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

interface Stored {
  id: string;
  name: string;
  keyHash: string;
  created: string;
  updated: string;
  versions: SharedVersion[];
}
export interface PublicProject {
  id: string;
  name: string;
  updated: string;
  versions: SharedVersion[];
}

const ID = /^[A-Za-z0-9_-]{12}$/;
const hash = (k: string) => createHash("sha256").update(k).digest("hex");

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

  private check(p: Stored, key: string | undefined) {
    const a = Buffer.from(hash(key ?? ""), "hex");
    const b = Buffer.from(p.keyHash, "hex");
    if (!key || a.length !== b.length || !timingSafeEqual(a, b)) throw new StoreError(403, "This link is view-only. Use the edit link to change it.");
  }

  private view(p: Stored): PublicProject {
    return { id: p.id, name: p.name, updated: p.updated, versions: p.versions };
  }

  async create(input: z.infer<typeof CreateSchema>): Promise<{ project: PublicProject; editKey: string }> {
    const id = randomBytes(9).toString("base64url");
    const editKey = randomBytes(18).toString("base64url");
    const now = new Date().toISOString();
    const p: Stored = { id, name: input.name, keyHash: hash(editKey), created: now, updated: now, versions: dedupe(input.versions) };
    await this.save(p);
    return { project: this.view(p), editKey };
  }

  async get(id: string): Promise<PublicProject> {
    return this.view(await this.load(id));
  }

  /** Adds versions whose ids the project doesn't have yet. */
  async add(id: string, key: string | undefined, versions: SharedVersion[]): Promise<PublicProject> {
    const p = await this.load(id);
    this.check(p, key);
    const merged = dedupe([...p.versions, ...versions]);
    if (merged.length > LIMITS.versions) throw new StoreError(413, `A shared project can hold ${LIMITS.versions} versions. Delete old ones first.`);
    p.versions = merged;
    p.updated = new Date().toISOString();
    await this.save(p);
    return this.view(p);
  }

  async removeVersion(id: string, key: string | undefined, versionId: string): Promise<PublicProject> {
    const p = await this.load(id);
    this.check(p, key);
    p.versions = p.versions.filter((v) => v.id !== versionId);
    p.updated = new Date().toISOString();
    await this.save(p);
    return this.view(p);
  }

  async remove(id: string, key: string | undefined): Promise<void> {
    const p = await this.load(id);
    this.check(p, key);
    await unlink(this.file(id));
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
