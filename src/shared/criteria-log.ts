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
    date: "2026-12-12",
    dataSheets: ["2-0", "3-26", "8-9", "5-4", "7-29", "5-33", "1-28", "1-54", "1-40", "1-34", "1-10", "5-32"],
    summary: "Criteria checked against the current data sheets (2025 and 2026 revisions)",
    details: [
      "DS 3-26 (April 2025): low-piled storage table renumbered to 2.3.3.1, with new K25.2EC options; DS 8-9 solid-pile designs allowed below 30 ft; K14.0 or larger above 60 ft; 7 psi minimum at the remote sprinkler.",
      "DS 5-4 Table 2.3.1.1.1-1: less-flammable fluid distances by volume and FM Approved transformers (3 ft).",
      "DS 7-29 Table 2.2.1.1.B: cutoff rating from container type, size, flash point and water miscibility.",
      "DS 5-33: energy storage rooms need smoke detection and 0.30 gpm/ft² over the whole room.",
      "DS 1-28: roof uplift by zone (field, perimeter, corner) with the 1.15 importance factor.",
      "DS 1-54: flat-roof snow load with the 20 psf minimum. DS 1-40: 500-year flood elevation plus freeboard.",
      "DS 1-34: very-severe hail zones need VSH roof covers. DS 2-0: automatic roof vents need 360°F thermal elements.",
      "DS 5-32 (January 2026): very early warning smoke detection.",
      "DS 8-1 commodity classifier: the three-step method and the Table 2.3 examples.",
      "DS 8-9 in-rack sprinklers: Table 12 in-rack design, Table 13 ceiling design with in-rack sprinklers, open-frame flue spaces (2.2.3.2), and the in-rack flow added to the water demand.",
      "Editions recorded for every data sheet in the uploaded set; DS 1-23, 2-81 and 3-7 were not in it and remain unconfirmed.",
    ],
  },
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
