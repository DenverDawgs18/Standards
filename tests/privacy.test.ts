import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../src/web/projects";
import { isPrivate, kindOf, PrivateModeError, setPrivate } from "../src/web/privacy";

describe("private mode", () => {
  afterEach(() => {
    setPrivate(true);
    vi.unstubAllGlobals();
  });

  it("is on by default", () => {
    expect(isPrivate()).toBe(true);
  });

  it("refuses every server call before anything is sent", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    for (const [url, method] of [["/api/auth/me", "GET"], ["/api/shared", "POST"], ["/api/shared/abc/comments", "POST"]] as const)
      await expect(api(url, { method, body: method === "POST" ? JSON.stringify({ name: "Client site" }) : undefined })).rejects.toBeInstanceOf(PrivateModeError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("lets calls through only once sharing is turned on", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    setPrivate(false);
    await expect(api("/api/health")).resolves.toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("classifies the page's requests", () => {
    const o = "https://fm.example";
    expect(kindOf(`${o}/api/shared/x`, o)).toBe("server");
    expect(kindOf(`${o}/assets/index-abc.js`, o)).toBe("app");
    expect(kindOf(`${o}/media/demo.mp4`, o)).toBe("media");
    expect(kindOf(`${o}/warehouse-plan.pdf`, o)).toBe("sample");
    expect(kindOf("https://elsewhere.example/x.js", o)).toBe("other");
  });
});
