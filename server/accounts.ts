// Accounts for shared projects: username + password (scrypt), and sessions held in an
// HttpOnly cookie. Only hashes are stored: the password's scrypt hash and the session
// token's SHA-256.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { StoreError } from "./shared-store";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export const SESSION_DAYS = 30;
export const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export const RegisterSchema = z.object({
  username: z
    .string()
    .transform((s) => s.trim().toLowerCase())
    .pipe(z.string().regex(USERNAME, "Use 3–32 letters, digits, dots, dashes or underscores.")),
  password: z.string().min(10, "Use at least 10 characters.").max(200),
  displayName: z.string().trim().max(60).optional(),
});
export const LoginSchema = z.object({ username: z.string().trim().toLowerCase().max(32), password: z.string().max(200) });

interface StoredUser {
  username: string;
  displayName: string;
  salt: string;
  hash: string;
  created: string;
}
export interface User {
  username: string;
  displayName: string;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export class AccountStore {
  private users: string;
  private sessions: string;
  constructor(dir: string) {
    this.users = path.join(dir, "users");
    this.sessions = path.join(dir, "sessions");
  }

  private async write(file: string, data: unknown) {
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
    await writeFile(tmp, JSON.stringify(data), { mode: 0o600 });
    await rename(tmp, file);
  }

  private userFile(username: string) {
    if (!USERNAME.test(username)) throw new StoreError(400, "That isn't a valid username.");
    return path.join(this.users, `${username}.json`);
  }

  private async loadUser(username: string): Promise<StoredUser | null> {
    if (!USERNAME.test(username)) return null;
    try {
      return JSON.parse(await readFile(this.userFile(username), "utf8")) as StoredUser;
    } catch {
      return null;
    }
  }

  async exists(username: string): Promise<boolean> {
    return (await this.loadUser(username)) !== null;
  }

  async user(username: string): Promise<User | null> {
    const u = await this.loadUser(username);
    return u && { username: u.username, displayName: u.displayName };
  }

  async register(input: z.infer<typeof RegisterSchema>): Promise<{ user: User; token: string }> {
    if (await this.loadUser(input.username)) throw new StoreError(409, "That username is taken.");
    const salt = randomBytes(16);
    const hash = await scrypt(input.password, salt, 64);
    const u: StoredUser = { username: input.username, displayName: input.displayName || input.username, salt: salt.toString("hex"), hash: hash.toString("hex"), created: new Date().toISOString() };
    await this.write(this.userFile(u.username), u);
    return { user: { username: u.username, displayName: u.displayName }, token: await this.newSession(u.username) };
  }

  async login(input: z.infer<typeof LoginSchema>): Promise<{ user: User; token: string }> {
    const u = await this.loadUser(input.username);
    // Hash even for unknown users so response time doesn't reveal which usernames exist.
    const salt = u ? Buffer.from(u.salt, "hex") : randomBytes(16);
    const got = await scrypt(input.password, salt, 64);
    if (!u || !timingSafeEqual(got, Buffer.from(u.hash, "hex"))) throw new StoreError(401, "Wrong username or password.");
    return { user: { username: u.username, displayName: u.displayName }, token: await this.newSession(u.username) };
  }

  private async newSession(username: string): Promise<string> {
    const token = randomBytes(32).toString("base64url");
    await this.write(path.join(this.sessions, `${sha(token)}.json`), { username, expires: Date.now() + SESSION_DAYS * 86_400_000 });
    return token;
  }

  async session(token: string | undefined): Promise<User | null> {
    if (!token || !/^[\w-]{20,100}$/.test(token)) return null;
    try {
      const s = JSON.parse(await readFile(path.join(this.sessions, `${sha(token)}.json`), "utf8")) as { username: string; expires: number };
      if (s.expires < Date.now()) {
        await this.logout(token);
        return null;
      }
      return await this.user(s.username);
    } catch {
      return null;
    }
  }

  async logout(token: string | undefined) {
    if (!token || !/^[\w-]{20,100}$/.test(token)) return;
    await unlink(path.join(this.sessions, `${sha(token)}.json`)).catch(() => {});
  }

  /** Remove expired session files (called occasionally). */
  async sweep() {
    const files = await readdir(this.sessions).catch(() => [] as string[]);
    for (const f of files) {
      try {
        const s = JSON.parse(await readFile(path.join(this.sessions, f), "utf8")) as { expires: number };
        if (s.expires < Date.now()) await unlink(path.join(this.sessions, f));
      } catch {
        /* ignore */
      }
    }
  }
}
