import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { evaluate } from "../src/shared/engine";
import { findingsBcf, ifcGlobalIds, stableGuid } from "../src/shared/exporters/bcf";
import { parseIfc } from "../src/shared/importers/ifc";
import { normalizeModel } from "../src/shared/model";

/** Read a stored (uncompressed) zip into name → text. */
function unzip(bytes: Uint8Array): Map<string, string> {
  const out = new Map<string, string>();
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let o = 0; dv.getUint32(o, true) === 0x04034b50; ) {
    const size = dv.getUint32(o + 18, true);
    const nlen = dv.getUint16(o + 26, true);
    const name = new TextDecoder().decode(bytes.subarray(o + 30, o + 30 + nlen));
    out.set(name, new TextDecoder().decode(bytes.subarray(o + 30 + nlen, o + 30 + nlen + size)));
    o += 30 + nlen + size;
  }
  return out;
}

describe("BCF 2.1 export", () => {
  it("makes stable RFC 4122-shaped GUIDs", () => {
    expect(stableGuid("a")).toBe(stableGuid("a"));
    expect(stableGuid("a")).not.toBe(stableGuid("b"));
    expect(stableGuid("a")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("writes a topic per open finding with version and project files", () => {
    const m = normalizeModel(JSON.parse(readFileSync(new URL("../samples/distribution-center.json", import.meta.url), "utf8"))).model;
    const r = evaluate(m);
    const files = unzip(findingsBcf(r, m, { date: "2026-12-12T00:00:00Z" }));
    expect(files.get("bcf.version")).toContain('VersionId="2.1"');
    expect(files.has("project.bcfp")).toBe(true);
    const markups = [...files.keys()].filter((k) => k.endsWith("/markup.bcf"));
    const open = r.findings.filter((f) => f.status !== "pass").length;
    expect(markups.length).toBe(open);
    const one = files.get(markups[0])!;
    expect(one).toMatch(/<Topic Guid="[0-9a-f-]{36}" TopicType="Issue" TopicStatus="Open">/);
    expect(one).toContain("<Labels>DS ");
    const noUnknown = [...unzip(findingsBcf(r, m, { includeUnknown: false })).keys()].filter((k) => k.endsWith("/markup.bcf"));
    expect(noUnknown.length).toBe(r.findings.filter((f) => f.status === "fail" || f.status === "warning").length);
  });

  it("selects the IfcSpace of a finding when the model came from IFC", () => {
    const ifc = readFileSync(new URL("../samples/small-plant.ifc", import.meta.url), "utf8");
    const { model } = parseIfc(ifc);
    const ids = ifcGlobalIds(ifc);
    expect(ids.project).toHaveLength(22);
    expect(ids.spaces.size).toBeGreaterThan(0);
    const files = unzip(findingsBcf(evaluate(model), model, { ifcText: ifc, ifcFilename: "small-plant.ifc" }));
    const vps = [...files.entries()].filter(([k]) => k.endsWith(".bcfv")).map(([, v]) => v);
    expect(vps.some((v) => /<Component IfcGuid="[^"]{22}"\/>/.test(v))).toBe(true);
    const markup = [...files.entries()].find(([k]) => k.endsWith("markup.bcf"))![1];
    expect(markup).toContain(`IfcProject="${ids.project}"`);
    expect(markup).toContain("<Filename>small-plant.ifc</Filename>");
  });
});
