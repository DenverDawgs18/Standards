// BCF 2.1 export: one topic per open finding, so issues can be opened next to the model in
// Revit, Solibri, BIMcollab, Navisworks, BlenderBIM and other BCF tools. Where the model came
// from IFC, each topic selects the IfcSpace it is about and frames it from above.
import { SOURCES, type DataSheetId } from "../criteria";
import { CRITERIA_VERSION } from "../criteria-log";
import type { BuildingModel } from "../model";
import type { Finding, Report, Severity } from "../types";
import { zipStore } from "./findings";

export interface BcfOptions {
  /** Original IFC text, used to find the project's and spaces' GlobalIds. */
  ifcText?: string;
  ifcFilename?: string;
  /** Include "Needs info" results as Request topics (default true). */
  includeUnknown?: boolean;
  author?: string;
  /** ISO date-time for every topic (defaults to the report's). */
  date?: string;
}

const PRIORITY: Record<Severity, string> = { critical: "Critical", high: "Major", medium: "Normal", low: "Minor" };

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** Deterministic RFC 4122-shaped GUID from a string, so re-exports keep the same topic GUIDs. */
export function stableGuid(seed: string): string {
  const h = (salt: number) => {
    let x = (0x811c9dc5 ^ salt) >>> 0;
    for (let i = 0; i < seed.length; i++) x = Math.imul(x ^ seed.charCodeAt(i), 0x01000193) >>> 0;
    return x.toString(16).padStart(8, "0");
  };
  const hex = h(1) + h(2) + h(3) + h(4);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${((parseInt(hex[16], 16) & 3) | 8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** GlobalIds of IfcProject and IfcSpaces (by step id) in an IFC file. */
export function ifcGlobalIds(ifcText: string): { project: string | null; spaces: Map<string, string> } {
  const project = /=\s*IFCPROJECT\s*\(\s*'([^']{22})'/i.exec(ifcText)?.[1] ?? null;
  const spaces = new Map<string, string>();
  for (const m of ifcText.matchAll(/#(\d+)\s*=\s*IFCSPACE\s*\(\s*'([^']{22})'/gi)) spaces.set(m[1], m[2]);
  return { project, spaces };
}

function description(f: Finding): string {
  const s = SOURCES[f.dataSheet as DataSheetId];
  return [
    f.message,
    f.required && `Required: ${f.required}`,
    f.actual && `Actual: ${f.actual}`,
    f.recommendation && `Recommendation: ${f.recommendation}`,
    f.missing?.length && `Missing information: ${f.missing.join(", ")}`,
    `FM Data Sheet ${f.dataSheet}${s?.confirmed ? ` (${s.edition})` : ""}; criteria ${CRITERIA_VERSION}.`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Build the .bcfzip as bytes. */
export function findingsBcf(report: Report, model: BuildingModel, opts: BcfOptions = {}): Uint8Array {
  const enc = new TextEncoder();
  const date = opts.date ?? report.generatedAt;
  const author = opts.author ?? "FM Standards Checker";
  const ids = opts.ifcText ? ifcGlobalIds(opts.ifcText) : { project: null, spaces: new Map<string, string>() };
  const files: [string, Uint8Array][] = [];
  const put = (name: string, text: string) => files.push([name, enc.encode(text)]);

  put("bcf.version", `<?xml version="1.0" encoding="UTF-8"?>\n<Version VersionId="2.1"><DetailedVersion>2.1</DetailedVersion></Version>\n`);
  const projectId = ids.project ? stableGuid(`project:${ids.project}`) : stableGuid(`project:${model.name}`);
  put("project.bcfp", `<?xml version="1.0" encoding="UTF-8"?>\n<ProjectExtension><Project ProjectId="${projectId}"><Name>${xml(model.name)}</Name></Project><ExtensionSchema></ExtensionSchema></ProjectExtension>\n`);

  const include = (f: Finding) => f.status === "fail" || f.status === "warning" || (f.status === "unknown" && opts.includeUnknown !== false);
  const order = { fail: 0, warning: 1, unknown: 2, pass: 3 };
  const findings = report.findings.filter(include).sort((a, b) => order[a.status] - order[b.status]);
  const header = opts.ifcFilename
    ? `<Header><File${ids.project ? ` IfcProject="${ids.project}"` : ""} isExternal="true"><Filename>${xml(opts.ifcFilename)}</Filename><Date>${date}</Date></File></Header>`
    : "";

  const used = new Set<string>();
  findings.forEach((f, n) => {
    let seed = `${f.ruleId}|${f.location ?? ""}|${f.status}`;
    while (used.has(seed)) seed += "+";
    used.add(seed);
    const guid = stableGuid(seed);
    const area = f.location ? model.areas.find((a) => a.name === f.location) : undefined;
    const step = area?.id.startsWith("space-") ? area.id.slice(6) : null;
    const spaceGuid = step ? ids.spaces.get(step) : undefined;
    const vpGuid = stableGuid(`${guid}|viewpoint`);
    const labels = [`DS ${f.dataSheet}`, f.category];
    const title = `${f.title}${f.location ? ` — ${f.location}` : ""}`;
    const camera = area ? topCamera(area) : null;
    const hasViewpoint = !!(spaceGuid || camera);
    put(
      `${guid}/markup.bcf`,
      `<?xml version="1.0" encoding="UTF-8"?>
<Markup>
  ${header}
  <Topic Guid="${guid}" TopicType="${f.status === "unknown" ? "Request" : f.status === "warning" ? "Remark" : "Issue"}" TopicStatus="Open">
    <Title>${xml(title.slice(0, 255))}</Title>
    <Priority>${PRIORITY[f.severity]}</Priority>
    <Index>${n + 1}</Index>
${labels.map((l) => `    <Labels>${xml(l)}</Labels>`).join("\n")}
    <CreationDate>${date}</CreationDate>
    <CreationAuthor>${xml(author)}</CreationAuthor>
    <Description>${xml(description(f))}</Description>
  </Topic>
  <Comment Guid="${stableGuid(`${guid}|comment`)}">
    <Date>${date}</Date>
    <Author>${xml(author)}</Author>
    <Comment>${xml(f.status === "unknown" ? `Needs information: ${f.message}` : f.recommendation ?? f.message)}</Comment>${hasViewpoint ? `\n    <Viewpoint Guid="${vpGuid}"/>` : ""}
  </Comment>${hasViewpoint ? `\n  <Viewpoints Guid="${vpGuid}">\n    <Viewpoint>viewpoint.bcfv</Viewpoint>\n  </Viewpoints>` : ""}
</Markup>
`,
    );
    if (hasViewpoint)
      put(
        `${guid}/viewpoint.bcfv`,
        `<?xml version="1.0" encoding="UTF-8"?>
<VisualizationInfo Guid="${vpGuid}">
  <Components>${spaceGuid ? `\n    <Selection>\n      <Component IfcGuid="${spaceGuid}"/>\n    </Selection>` : ""}
    <Visibility DefaultVisibility="true"/>
  </Components>${camera ?? ""}
</VisualizationInfo>
`,
      );
  });
  return zipStore(files);
}

/** Orthogonal top-down camera over the room, in metres, when its plan position is known. */
function topCamera(a: BuildingModel["areas"][number]): string | null {
  if (!a.plan || a.width_ft == null || a.length_ft == null) return null;
  const m = 0.3048;
  const r = (a.plan.rotation_deg * Math.PI) / 180;
  const cx = a.width_ft / 2;
  const cy = a.length_ft / 2;
  const x = (a.plan.x_ft + cx * Math.cos(r) - cy * Math.sin(r)) * m;
  const y = (a.plan.y_ft + cx * Math.sin(r) + cy * Math.cos(r)) * m;
  const z = ((a.ceilingHeight_ft ?? 10) + 30) * m;
  const scale = Math.max(a.width_ft, a.length_ft) * 1.4 * m;
  const f = (n: number) => n.toFixed(3);
  return `
  <OrthogonalCamera>
    <CameraViewPoint><X>${f(x)}</X><Y>${f(y)}</Y><Z>${f(z)}</Z></CameraViewPoint>
    <CameraDirection><X>0</X><Y>0</Y><Z>-1</Z></CameraDirection>
    <CameraUpVector><X>0</X><Y>1</Y><Z>0</Z></CameraUpVector>
    <ViewToWorldScale>${f(scale)}</ViewToWorldScale>
  </OrthogonalCamera>`;
}
