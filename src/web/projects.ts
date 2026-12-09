import { CRITERIA_VERSION } from "../shared/criteria-log";
import { normalizeModel, type BuildingModel } from "../shared/model";

/** Saved versions of building models, kept in this browser only. */
export interface Version {
  id: string;
  at: string;
  label: string;
  source: string;
  model: BuildingModel;
  /** Original IFC, when small enough to keep, so exports can still add to it. */
  ifcText?: string;
  /** Criteria version (criteria-log.ts) in force when saved. */
  criteria?: string;
}
export interface Project {
  name: string;
  versions: Version[];
}

const KEY = "fm-standards-checker.projects";
const MAX_IFC_CHARS = 1_500_000;

export function listProjects(): Project[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as Project[];
    return raw.map((p) => ({ ...p, versions: p.versions.map((v) => ({ ...v, model: normalizeModel(v.model).model })) }));
  } catch {
    return [];
  }
}

function write(projects: Project[]): string | null {
  try {
    localStorage.setItem(KEY, JSON.stringify(projects));
    return null;
  } catch (e) {
    return (e as Error).name === "QuotaExceededError" ? "Browser storage is full — delete an old version first." : "This browser won't let the page save data.";
  }
}

/** Add a version under the model's name. Returns an error message, or null when saved. */
export function saveVersion(model: BuildingModel, source: string, label: string, ifcText?: string): string | null {
  const projects = listProjects();
  let p = projects.find((x) => x.name === model.name);
  if (!p) projects.unshift((p = { name: model.name, versions: [] }));
  p.versions.push({
    id: Math.random().toString(36).slice(2, 10),
    at: new Date().toISOString(),
    label: label || `Version ${p.versions.length + 1}`,
    source,
    model,
    ifcText: ifcText && ifcText.length <= MAX_IFC_CHARS ? ifcText : undefined,
    criteria: CRITERIA_VERSION,
  });
  return write(projects);
}

export function deleteVersion(project: string, id: string): string | null {
  const projects = listProjects()
    .map((p) => (p.name === project ? { ...p, versions: p.versions.filter((v) => v.id !== id) } : p))
    .filter((p) => p.versions.length);
  return write(projects);
}
