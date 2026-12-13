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
    const after = await store.add(project.id, { key: editKey }, [v("a", "2026-01-01"), v("b", "2026-02-01")]);
    expect(after.versions.map((x) => x.id)).toEqual(["a", "b"]);
    expect((await store.get(project.id)).versions.length).toBe(2);
    expect((await store.removeVersion(project.id, { key: editKey }, "a")).versions.map((x) => x.id)).toEqual(["b"]);
  });

  it("refuses changes without the right key and unknown ids", async () => {
    const { project } = await store.create({ name: "C", versions: [] });
    await expect(store.add(project.id, { key: "wrong" }, [v("x", "2026")])).rejects.toMatchObject({ status: 403 });
    await expect(store.add(project.id, {}, [])).rejects.toBeInstanceOf(StoreError);
    await expect(store.get("../../etc/pa")).rejects.toMatchObject({ status: 404 });
    await expect(store.get("AAAAAAAAAAAA")).rejects.toMatchObject({ status: 404 });
  });

  const ann = { username: "ann", displayName: "Ann" };
  const bob = { username: "bob", displayName: "Bob" };
  const exists = async (u: string) => ["ann", "bob", "cy"].includes(u);

  it("gives the signed-in creator ownership and lets them add members", async () => {
    const { project, editKey } = await store.create({ name: "D", versions: [] }, ann);
    expect(project.role).toBe("owner");
    expect((await store.get(project.id, { key: editKey })).role).toBe("editor");
    expect((await store.get(project.id)).role).toBe("viewer");
    await expect(store.remove(project.id, { key: editKey })).rejects.toMatchObject({ status: 403 });
    await expect(store.setMember(project.id, { user: ann }, { username: "zed", role: "viewer" }, exists)).rejects.toMatchObject({ status: 404 });
    const withBob = await store.setMember(project.id, { user: ann }, { username: "bob", role: "viewer" }, exists);
    expect(withBob.members).toEqual([{ username: "bob", role: "viewer" }]);
    await expect(store.setMember(project.id, { user: bob }, { username: "cy", role: "editor" }, exists)).rejects.toMatchObject({ status: 403 });
    expect((await store.get(project.id, { user: bob })).members).toBeUndefined();
  });

  it("members-only projects refuse link holders and strangers", async () => {
    const { project, editKey } = await store.create({ name: "E", versions: [] }, ann);
    await store.setMember(project.id, { user: ann }, { username: "bob", role: "editor" }, exists);
    await store.settings(project.id, { user: ann }, { linkAccess: "members" });
    await expect(store.get(project.id)).rejects.toMatchObject({ status: 401 });
    await expect(store.get(project.id, { key: editKey })).rejects.toMatchObject({ status: 401 });
    await expect(store.get(project.id, { user: { username: "cy", displayName: "Cy" } })).rejects.toMatchObject({ status: 403 });
    expect((await store.add(project.id, { user: bob }, [v("x", "2026")])).versions).toHaveLength(1);
    expect((await store.listFor("bob")).map((p) => [p.name, p.role])).toContainEqual(["E", "editor"]);
    expect(await store.removeMember(project.id, { user: bob }, "bob")).toBeNull();
  });

  it("lets an edit-link holder claim an ownerless project", async () => {
    const { project, editKey } = await store.create({ name: "F", versions: [] });
    expect((await store.get(project.id, { key: editKey })).role).toBe("owner");
    await expect(store.claim(project.id, { user: bob })).rejects.toMatchObject({ status: 403 });
    expect((await store.claim(project.id, { key: editKey, user: bob })).owner).toBe("bob");
    await expect(store.claim(project.id, { key: editKey, user: ann })).rejects.toMatchObject({ status: 409 });
  });

  it("keeps comments and assignments per finding", async () => {
    const { project, editKey } = await store.create({ name: "G", versions: [] }, ann);
    await store.setMember(project.id, { user: ann }, { username: "bob", role: "viewer" }, exists);
    const k = "esfr-limits|Warehouse";
    await expect(store.addComment(project.id, {}, { findingKey: k, text: "hi" })).rejects.toMatchObject({ status: 403 });
    let p = await store.addComment(project.id, { user: bob }, { findingKey: k, text: "Clearance is 2 ft on site." });
    p = await store.addComment(project.id, { key: editKey }, { findingKey: k, text: "Lowering racks.", author: "Site lead" });
    expect(p.comments.map((c) => c.author)).toEqual(["Bob", "Site lead"]);
    await expect(store.setTask(project.id, { user: bob }, k, { assignee: "Bob", status: "open" })).rejects.toMatchObject({ status: 403 });
    p = await store.setTask(project.id, { key: editKey }, k, { assignee: "Bob", due: "2027-01-31", status: "in-progress" });
    expect(p.tasks[k]).toMatchObject({ assignee: "Bob", due: "2027-01-31", status: "in-progress" });
    const bobs = p.comments[0].id;
    p = await store.updateComment(project.id, { user: bob }, bobs, { resolved: true });
    expect(p.comments[0].resolved).toBe(true);
    await expect(store.updateComment(project.id, { key: editKey }, bobs, { delete: true })).rejects.toMatchObject({ status: 403 });
    p = await store.updateComment(project.id, { user: ann }, bobs, { delete: true });
    expect(p.comments).toHaveLength(1);
    p = await store.setTask(project.id, { user: ann }, k, null);
    expect(p.tasks[k]).toBeUndefined();
  });

  it("leaves no temp files behind", () => {
    expect(readdirSync(dir).every((f) => f.endsWith(".json"))).toBe(true);
  });
});
