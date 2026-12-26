import { describe, expect, it } from "vitest";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { AccountStore, RegisterSchema } from "../server/accounts";

describe("accounts", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "acct-"));
  const store = new AccountStore(dir);

  it("registers, signs in and out, storing only hashes", async () => {
    const { user, token } = await store.register(RegisterSchema.parse({ username: "Ann.Lee", password: "correct horse battery", displayName: "Ann Lee" }));
    expect(user).toEqual({ username: "ann.lee", displayName: "Ann Lee" });
    const raw = readFileSync(path.join(dir, "users", "ann.lee.json"), "utf8");
    expect(raw).not.toContain("correct horse");
    expect(readdirSync(path.join(dir, "sessions")).join()).not.toContain(token);
    expect(await store.session(token)).toEqual(user);
    await store.logout(token);
    expect(await store.session(token)).toBeNull();
    const again = await store.login({ username: "ann.lee", password: "correct horse battery" });
    expect(await store.session(again.token)).toEqual(user);
  });

  it("rejects wrong passwords, duplicates and bad usernames", async () => {
    await expect(store.login({ username: "ann.lee", password: "nope nope nope" })).rejects.toMatchObject({ status: 401 });
    await expect(store.login({ username: "nobody", password: "whatever12" })).rejects.toMatchObject({ status: 401 });
    await expect(store.register(RegisterSchema.parse({ username: "ann.lee", password: "another long one" }))).rejects.toMatchObject({ status: 409 });
    expect(RegisterSchema.safeParse({ username: "a", password: "long enough pw" }).success).toBe(false);
    expect(RegisterSchema.safeParse({ username: "../etc", password: "long enough pw" }).success).toBe(false);
    expect(RegisterSchema.safeParse({ username: "okname", password: "short" }).success).toBe(false);
    expect(await store.session("garbage")).toBeNull();
    expect(await store.exists("ann.lee")).toBe(true);
  });
});
