import { describe, expect, it } from "vitest";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SharedStore, StoreError } from "../server/shared-store";

const v = (id: string, at: string) => ({ id, at, label: id, source: "test", model: { name: "B" } });

describe("shared project store", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "shared-"));
  const store = new SharedStore(dir);

  it("creates, reads and adds versions with the edit key", async () => {
    const { project, editKey } = await store.create({ name: "B", versions: [v("a", "2026-01-01")] });
    expect(project.id).toMatch(/^[\w-]{12}$/);
    expect(readFileSync(path.join(dir, `${project.id}.json`), "utf8")).not.toContain(editKey);
    const after = await store.add(project.id, editKey, [v("a", "2026-01-01"), v("b", "2026-02-01")]);
    expect(after.versions.map((x) => x.id)).toEqual(["a", "b"]);
    expect((await store.get(project.id)).versions.length).toBe(2);
    expect((await store.removeVersion(project.id, editKey, "a")).versions.map((x) => x.id)).toEqual(["b"]);
  });

  it("refuses changes without the right key and unknown ids", async () => {
    const { project } = await store.create({ name: "C", versions: [] });
    await expect(store.add(project.id, "wrong", [v("x", "2026")])).rejects.toMatchObject({ status: 403 });
    await expect(store.add(project.id, undefined, [])).rejects.toBeInstanceOf(StoreError);
    await expect(store.get("../../etc/pa")).rejects.toMatchObject({ status: 404 });
    await expect(store.get("AAAAAAAAAAAA")).rejects.toMatchObject({ status: 404 });
  });

  it("leaves no temp files behind", () => {
    expect(readdirSync(dir).every((f) => f.endsWith(".json"))).toBe(true);
  });
});
