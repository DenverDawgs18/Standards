import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AccountStore, LoginSchema, RegisterSchema, SESSION_DAYS, type User } from "./accounts";
import { AddSchema, CommentSchema, CreateSchema, LIMITS, MemberSchema, SettingsSchema, SharedStore, StoreError, TaskSchema, type Caller } from "./shared-store";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");

// The page may load code and data only from this server and may send requests only here, so
// even a bug or a compromised dependency can't post a model to another site. (What this server
// receives is controlled in the browser: nothing at all unless the user turns sharing on.)
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self'",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");
app.use((_req, res, next) => {
  res.setHeader("Content-Security-Policy", CSP);
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), interest-cohort=()");
  next();
});

const dataDir = process.env.DATA_DIR ?? path.resolve(here, "../data");
const store = new SharedStore(dataDir);
const accounts = new AccountStore(dataDir);
const json = express.json({ limit: LIMITS.bodyBytes });
const small = express.json({ limit: 64_000 });
const COOKIE = "fm_session";
const secure = process.env.NODE_ENV === "production";

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, sharing: true, accounts: true });
});

/** Per-address rate limit: at most `max` events per `windowMs`. */
function limiter(max: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (ip: string) => {
    const now = Date.now();
    const recent = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= max) return false;
    hits.set(ip, [...recent, now]);
    if (hits.size > 10_000) hits.clear();
    return true;
  };
}
const allowCreate = limiter(30, 3_600_000);
const allowAuth = limiter(20, 900_000);
const allowWrite = limiter(600, 3_600_000);
const ipOf = (req: express.Request) => req.get("fly-client-ip") ?? req.ip ?? "?";

function cookieToken(req: express.Request): string | undefined {
  const raw = req.get("cookie") ?? "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === COOKIE) return decodeURIComponent(v.join("="));
  }
  return undefined;
}
function setSession(res: express.Response, token: string | null) {
  const attrs = [`${COOKIE}=${token ?? ""}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${token ? SESSION_DAYS * 86_400 : 0}`, ...(secure ? ["Secure"] : [])];
  res.setHeader("Set-Cookie", attrs.join("; "));
}

// Requests that change data must carry X-Requested-With, which a cross-site form or image can't
// send without a CORS preflight this server never approves. That keeps the session cookie from
// being used by other sites (CSRF).
app.use("/api", (req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD" && req.get("x-requested-with") !== "fm-checker")
    return res.status(403).json({ error: "Missing request header. Reload the page and try again." });
  next();
});

type Handler = (req: express.Request, res: express.Response, user: User | null) => Promise<unknown>;
const wrap = (h: Handler) => async (req: express.Request, res: express.Response) => {
  try {
    const user = await accounts.session(cookieToken(req));
    if (req.method !== "GET" && !allowWrite(ipOf(req))) return res.status(429).json({ error: "Too many changes from this address. Wait a while and try again." });
    await h(req, res, user);
  } catch (e) {
    if (e instanceof StoreError) return res.status(e.status).json({ error: e.message });
    if (e && typeof e === "object" && "issues" in e) {
      const first = (e as { issues: { message?: string }[] }).issues[0]?.message;
      return res.status(400).json({ error: first && !/^Invalid|Expected/.test(first) ? first : "That data isn't in the expected format." });
    }
    console.error(e);
    res.status(500).json({ error: "The server couldn't save that. Try again." });
  }
};
const caller = (req: express.Request, user: User | null): Caller => ({ key: req.get("x-edit-key") ?? undefined, user });
const id = (req: express.Request) => String(req.params.id);

// ---- accounts ----
app.post(
  "/api/auth/register",
  small,
  wrap(async (req, res) => {
    if (!allowAuth(ipOf(req))) return res.status(429).json({ error: "Too many attempts. Wait 15 minutes." });
    const { user, token } = await accounts.register(RegisterSchema.parse(req.body));
    setSession(res, token);
    res.status(201).json({ user });
  }),
);
app.post(
  "/api/auth/login",
  small,
  wrap(async (req, res) => {
    if (!allowAuth(ipOf(req))) return res.status(429).json({ error: "Too many attempts. Wait 15 minutes." });
    const { user, token } = await accounts.login(LoginSchema.parse(req.body));
    setSession(res, token);
    res.json({ user });
  }),
);
app.post(
  "/api/auth/logout",
  wrap(async (req, res) => {
    await accounts.logout(cookieToken(req));
    setSession(res, null);
    res.status(204).end();
  }),
);
app.get(
  "/api/auth/me",
  wrap(async (_req, res, user) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ user });
  }),
);
app.get(
  "/api/me/projects",
  wrap(async (_req, res, user) => {
    if (!user) return res.status(401).json({ error: "Sign in to see your projects." });
    res.json({ projects: await store.listFor(user.username) });
  }),
);

// ---- shared projects ----
app.post(
  "/api/shared",
  json,
  wrap(async (req, res, user) => {
    if (!allowCreate(ipOf(req))) return res.status(429).json({ error: "Too many shared projects from this address in the last hour." });
    const { project, editKey } = await store.create(CreateSchema.parse(req.body), user);
    res.status(201).json({ ...project, editKey });
  }),
);
app.get(
  "/api/shared/:id",
  wrap(async (req, res, user) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(await store.get(id(req), caller(req, user)));
  }),
);
app.post(
  "/api/shared/:id/versions",
  json,
  wrap(async (req, res, user) => res.json(await store.add(id(req), caller(req, user), AddSchema.parse(req.body).versions))),
);
app.delete(
  "/api/shared/:id/versions/:vid",
  wrap(async (req, res, user) => res.json(await store.removeVersion(id(req), caller(req, user), String(req.params.vid)))),
);
app.delete(
  "/api/shared/:id",
  wrap(async (req, res, user) => {
    await store.remove(id(req), caller(req, user));
    res.status(204).end();
  }),
);
app.post(
  "/api/shared/:id/claim",
  wrap(async (req, res, user) => res.json(await store.claim(id(req), caller(req, user)))),
);
app.put(
  "/api/shared/:id/members",
  small,
  wrap(async (req, res, user) => res.json(await store.setMember(id(req), caller(req, user), MemberSchema.parse(req.body), (u) => accounts.exists(u)))),
);
app.delete(
  "/api/shared/:id/members/:username",
  wrap(async (req, res, user) => {
    const p = await store.removeMember(id(req), caller(req, user), String(req.params.username).toLowerCase());
    if (!p) return res.status(204).end();
    res.json(p);
  }),
);
app.patch(
  "/api/shared/:id/settings",
  small,
  wrap(async (req, res, user) => res.json(await store.settings(id(req), caller(req, user), SettingsSchema.parse(req.body)))),
);
app.post(
  "/api/shared/:id/comments",
  small,
  wrap(async (req, res, user) => res.status(201).json(await store.addComment(id(req), caller(req, user), CommentSchema.parse(req.body)))),
);
app.patch(
  "/api/shared/:id/comments/:cid",
  small,
  wrap(async (req, res, user) => res.json(await store.updateComment(id(req), caller(req, user), String(req.params.cid), { resolved: !!(req.body as { resolved?: boolean })?.resolved }))),
);
app.delete(
  "/api/shared/:id/comments/:cid",
  wrap(async (req, res, user) => res.json(await store.updateComment(id(req), caller(req, user), String(req.params.cid), { delete: true }))),
);
app.put(
  "/api/shared/:id/tasks",
  small,
  wrap(async (req, res, user) => {
    const body = req.body as { findingKey?: unknown; task?: unknown };
    const key = typeof body?.findingKey === "string" && body.findingKey.length <= 600 ? body.findingKey : null;
    if (!key) return res.status(400).json({ error: "Which finding?" });
    res.json(await store.setTask(id(req), caller(req, user), key, body.task === null ? null : TaskSchema.parse(body.task)));
  }),
);

// Demo video and poster (large binaries kept out of the Vite bundle).
app.use("/media", express.static(path.resolve(here, "../media"), { maxAge: "7d", fallthrough: false }));

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(here, "../dist");
  // The single-file offline copy is for opening from your own disk, so always download it.
  app.get("/fm-standards-checker-offline.html", (_req, res) => res.download(path.join(dist, "fm-standards-checker-offline.html")));
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

setInterval(() => accounts.sweep().catch(() => {}), 6 * 3_600_000).unref();

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`FM standards checker listening on http://localhost:${port}`));
