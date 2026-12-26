import { useSyncExternalStore } from "react";
import { STANDALONE } from "./env";

/**
 * Private mode: while it is on, this browser makes no requests to the server at all.
 * Every server call goes through projects.ts api(), which refuses while it is on.
 * The building files themselves are only ever read in the browser; the server
 * sees a project only when someone shares it (which turns private mode off).
 */
const KEY = "fm-standards-checker.private";
const SHARED_KEY = "fm-standards-checker.shared";

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** On by default. A browser that was already sharing projects before private mode existed keeps sharing. */
function initial(): boolean {
  if (STANDALONE) return true;
  const s = storage();
  const v = s?.getItem(KEY);
  if (v === "on") return true;
  if (v === "off") return false;
  try {
    return Object.keys(JSON.parse(s?.getItem(SHARED_KEY) ?? "{}")).length === 0;
  } catch {
    return true;
  }
}

let on = initial();
const listeners = new Set<() => void>();

export const isPrivate = () => on;

export function setPrivate(value: boolean) {
  if (STANDALONE) value = true; // the single-file copy has no server to talk to
  on = value;
  storage()?.setItem(KEY, value ? "on" : "off");
  listeners.forEach((l) => l());
}

export function usePrivate(): boolean {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => on,
    () => on,
  );
}

export class PrivateModeError extends Error {
  constructor() {
    super("Private mode is on, so this browser isn't talking to the server. Turn on sharing on the Privacy tab to use shared projects.");
    this.name = "PrivateModeError";
  }
}

// ---- What this page has sent to the server -------------------------------------------------

export interface ApiCall {
  at: number;
  method: string;
  path: string;
  /** Size of the request body sent, in bytes. */
  bytes: number;
}
const calls: ApiCall[] = [];
const callListeners = new Set<() => void>();
let callsSnapshot: readonly ApiCall[] = [];

/** Called by api() just before every server request. Throws in private mode. */
export function beforeServerCall(method: string, path: string, body: BodyInit | null | undefined) {
  if (on) throw new PrivateModeError();
  const bytes = typeof body === "string" ? new TextEncoder().encode(body).length : 0;
  calls.push({ at: Date.now(), method, path: path.split("?")[0], bytes });
  callsSnapshot = calls.slice();
  callListeners.forEach((l) => l());
}

export function useServerCalls(): readonly ApiCall[] {
  return useSyncExternalStore(
    (l) => (callListeners.add(l), () => callListeners.delete(l)),
    () => callsSnapshot,
    () => callsSnapshot,
  );
}

// ---- Every request the page has made (browser's own record) --------------------------------

export type RequestKind = "page" | "app" | "sample" | "media" | "server" | "other";
export interface PageRequest {
  path: string;
  kind: RequestKind;
  at: number;
  /** Bytes downloaded, when the browser reports it. */
  bytes: number;
}

const SAMPLES = /\/(distribution-center\.json|office-compliant\.json|small-plant\.ifc|warehouse-plan\.pdf)$/;

export function kindOf(url: string, origin: string): RequestKind {
  let u: URL;
  try {
    u = new URL(url, origin);
  } catch {
    return "other";
  }
  if (u.protocol === "data:" || u.protocol === "blob:") return "other";
  if (u.origin !== origin) return "other";
  if (u.pathname.startsWith("/api/")) return "server";
  if (u.pathname.startsWith("/assets/")) return "app";
  if (u.pathname.startsWith("/media/")) return "media";
  if (SAMPLES.test(u.pathname)) return "sample";
  if (u.pathname === "/" || u.pathname.endsWith(".html")) return "page";
  return "other";
}

/** The browser's resource timing record: every request the page made, whoever made it. */
export function pageRequests(): PageRequest[] {
  if (typeof performance === "undefined" || typeof location === "undefined") return [];
  const origin = location.origin;
  const entries = [...performance.getEntriesByType("navigation"), ...performance.getEntriesByType("resource")] as PerformanceResourceTiming[];
  return entries
    .filter((e) => !e.name.startsWith("data:") && !e.name.startsWith("blob:"))
    .map((e) => {
      let path = e.name;
      try {
        const u = new URL(e.name, origin);
        path = u.origin === origin ? u.pathname : u.origin + u.pathname;
      } catch {
        /* keep the raw name */
      }
      return { path, kind: kindOf(e.name, origin), at: e.startTime, bytes: e.transferSize || e.encodedBodySize || 0 };
    });
}
