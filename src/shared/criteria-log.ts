/**
 * Change log of the criteria the checks use. Add an entry whenever a value in
 * criteria.ts, storage-tables.ts or data/ is changed, so saved results can be
 * traced to the criteria they were produced under.
 */
import { SOURCES, type CriteriaSource } from "./criteria";

export interface CriteriaChange {
  date: string;
  dataSheets: string[];
  summary: string;
  details: string[];
}

export const CRITERIA_LOG: CriteriaChange[] = [
  {
    date: "2026-12-09",
    dataSheets: ["8-9", "3-26", "2-0"],
    summary: "DS 8-9 ceiling design tables, DS 3-26 low-piled storage, and further DS 2-0 / DS 3-26 rules",
    details: [
      "DS 8-9 Tables 2–11 (802 cells) and 14a/14b: storage designs checked against the table rows at or above the ceiling height, with hose and duration from the table.",
      "Commodity classes split: Class 1–2 and Class 3; uncartoned unexpanded and expanded plastic.",
      "DS 3-26 2.3.2–2.3.4: incidental, low-piled (Table 3) and DS 8-9 storage told apart.",
      "DS 3-26 Table 2 note 2: reduced design for K11.2EC / K14.0EC upright sprinklers.",
      "Dry-pipe water delivery time (DS 3-26 2.3.1.6.2, DS 8-9 2.3.2.5, Tables 14a/14b).",
      "Sprinkler selection (DS 3-26 2.3.1.6): standard response not above 60 ft; dry systems standard coverage, quick response only for HC-1/HC-2.",
      "Sprinkler distance from walls and corners (DS 2-0 Figs. 2.5.2.3.2 / 2.5.4.3.2).",
      "Hydraulic estimate reports a range from its piping assumptions; a calculation on file takes precedence.",
    ],
  },
  {
    date: "2026-12-09",
    dataSheets: ["2-0", "3-26", "8-9"],
    summary: "Approximate values replaced with the official tables",
    details: [
      "DS 3-26 Table 2 density and area by hazard, ceiling height and wet/dry system (was a flat value with +30% area for dry systems).",
      "DS 3-26 temperature ratings: 160°F wet (212°F above 100°F ambient); 280°F dry (165°F for HC-1/HC-2).",
      "DS 2-0 spacing tables by hazard and ceiling height; minimum spacing 7 ft (8 ft storage).",
      "DS 2-0 obstruction rules (beam centreline, 4 ft nonstorage threshold, storage Table 2.5.4.5.4.1).",
      "DS 8-9 Table 14 hose and duration; Fig. 15 in-rack increments by commodity.",
    ],
  },
];

/** Short identifier of the criteria in force, stored with saved results. */
export const CRITERIA_VERSION = `${CRITERIA_LOG[0].date}.${CRITERIA_LOG.length}`;

/** Data sheets and their edition status, for the Sources page and reports. */
export function sourceList(): (CriteriaSource & { id: string })[] {
  return Object.entries(SOURCES as Record<string, CriteriaSource>)
    .map(([id, s]) => ({ ...s, id }))
    .sort((a, b) => Number(b.confirmed) - Number(a.confirmed) || a.id.localeCompare(b.id, undefined, { numeric: true }));
}
