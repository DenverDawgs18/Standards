import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AddSchema, CreateSchema, LIMITS, SharedStore, StoreError } from "./shared-store";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();

const store = new SharedStore(process.env.DATA_DIR ?? path.resolve(here, "../data"));
const json = express.json({ limit: LIMITS.bodyBytes });

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, sharing: true });
});

// Simple per-address limit on creating shared projects.
const created = new Map<string, number[]>();
function allowCreate(ip: string): boolean {
  const now = Date.now();
  const recent = (created.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= 30) return false;
  created.set(ip, [...recent, now]);
  return true;
}

type Handler = (req: express.Request, res: express.Response) => Promise<unknown>;
const wrap = (h: Handler) => (req: express.Request, res: express.Response) =>
  h(req, res).catch((e: unknown) => {
    if (e instanceof StoreError) return res.status(e.status).json({ error: e.message });
    if (e && typeof e === "object" && "issues" in e) return res.status(400).json({ error: "That project data isn't in the expected format." });
    console.error(e);
    res.status(500).json({ error: "The server couldn't save that. Try again." });
  });
const editKey = (req: express.Request) => req.get("x-edit-key") ?? undefined;

app.post(
  "/api/shared",
  json,
  wrap(async (req, res) => {
    const ip = req.get("fly-client-ip") ?? req.ip ?? "?";
    if (!allowCreate(ip)) return res.status(429).json({ error: "Too many shared projects from this address in the last hour." });
    const { project, editKey } = await store.create(CreateSchema.parse(req.body));
    res.status(201).json({ ...project, editKey });
  }),
);
app.get(
  "/api/shared/:id",
  wrap(async (req, res) => res.json(await store.get(String(req.params.id)))),
);
app.post(
  "/api/shared/:id/versions",
  json,
  wrap(async (req, res) => res.json(await store.add(String(req.params.id), editKey(req), AddSchema.parse(req.body).versions))),
);
app.delete(
  "/api/shared/:id/versions/:vid",
  wrap(async (req, res) => res.json(await store.removeVersion(String(req.params.id), editKey(req), String(req.params.vid)))),
);
app.delete(
  "/api/shared/:id",
  wrap(async (req, res) => {
    await store.remove(String(req.params.id), editKey(req));
    res.status(204).end();
  }),
);

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(here, "../dist");
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`FM standards checker listening on http://localhost:${port}`));
