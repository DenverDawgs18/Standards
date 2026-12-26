# FM Standards Checker

A web app that checks a building against criteria from the **FM Property Loss Prevention Data Sheets** and shows a dashboard of what passes, what fails, and what information is still missing.

## Privacy: client data never leaves the computer

- **Files are never uploaded.** IFC, PDF and JSON are parsed and checked in the browser. The server never receives a model, a building name or a result unless the user shares that project.
- **Private mode is on by default.** All server calls go through `api()` in `src/web/projects.ts`, which calls `beforeServerCall()` in `src/web/privacy.ts`. That function throws while private mode is on, before any `fetch`. Even the sign-in check (`/api/auth/me`) isn't made. Sharing, accounts and comments come back only after the user confirms on the **Privacy** tab, and **Share** confirms again for each project.
- **Content-Security-Policy.** The server sends `connect-src 'self'`, `script-src 'self'`, `frame-ancestors 'none'`, plus `Referrer-Policy: no-referrer` and `nosniff`. The page can't load from or send to any other origin.
- **Verifiable.** The Privacy tab shows bytes and requests sent to the server and to other sites, and lists every request from the browser's resource timing. `tests/privacy.test.ts` checks that no `fetch` happens in private mode.
- **Offline copy.** `npm run build` also writes `dist/fm-standards-checker-offline.html`, a single file with no server and a meta CSP of `default-src 'none'; connect-src data: blob:`. It's served as a download at `/fm-standards-checker-offline.html`.

You can give it:

| Input | How it's read |
|---|---|
| **BIM model** (IFC 2x3 / IFC4 `.ifc`) | Parsed in the browser: spaces, floor areas, heights, `Pset_SpaceFireSafetyRequirements`, wall and door `FireRating`, sprinkler terminals, roof ratings, transformers. |
| **PDF floor plan** (vector `.pdf`) | Rooms from closed outlines (room boundaries, area plans, colour fills), named from the text inside, sized at the drawing scale read from the title block (or worked out from room area labels, or chosen on import). Scanned PDFs have no vectors and can't be read. |
| **Building model JSON** | The app's own format (`src/shared/model.ts`). Missing keys are treated as unknown. |

The full user guide is in [docs/user-guide.md](docs/user-guide.md) and on the site's **Guide** tab.

Every check returns **Passes**, **Fails**, **Warning**, or **Needs info**. A missing value never gets guessed: the check asks for it.

## Fix plan

From the dashboard, **Get fixes** opens a step-by-step plan, one item at a time, worst first:

- **Proposed fix** — for each failing check, the concrete change that makes it pass (a 3-hr door, a Class 1-105 roof, a fire pump, moving a transformer…) with a before/after table. Accept or skip.
- **Sprinkler design** — for unsprinklered areas, or sprinklered areas with no design on file, a full design (type, system, K-factor, density/area, spacing) and a **sprinkler layout** drawn on the room. How the layout is placed:
  - **Room shape**: the space outline from the IFC geometry (extruded rectangle or polyline profiles, footprint curves, rotated placements); else width × length; else a rectangle of the floor area with proportions typical for the occupancy (2:1 warehouse, 1.6:1 plant, 1.5:1 office…). You can type the real width and length in the step.
  - **Existing sprinklers**: terminals in the IFC are located in their spaces and kept; only the gaps are filled.
  - **Grid**: turned to run parallel to the longest wall. Uniform grids of several sizes are compared with grids whose lines fall on the room's corners (even spacing within each part of an L- or T-shaped room). The fewest sprinklers that keep spacing, coverage per sprinkler, minimum distance and half-spacing-to-walls within the DS 2-0 limits wins. A sprinkler pushed off the grid by an odd wall counts as two, because it breaks the branch-line pattern.
  - **Obstructions**: beams, columns, ducts, cable trays and lights in the IFC are projected into each space. Clearances follow DS 2-0: more than 1 ft from beam centrelines; for nonstorage heads, objects up to 4 ft wide are ignored and wider ones get heads underneath; for storage heads, Table 2.5.4.5.4.1 (≤ 6 in → 6 in, ≤ 2 ft → 1 ft, wider → heads underneath). Heads are nudged within the spacing slack and grids with fewer conflicts win.
  - **Sloped ceilings**: spacing along the slope is measured on the ceiling, so the grid is closer together in plan. Roof pitch is read from `Pset_RoofCommon`.
  - **Piping**: each row becomes a branch line to a cross main, with a riser, sized by velocity.
  - Or enter the existing design instead.
- **Needs info** — questions for anything a check can't run without, as typed inputs.

The plan is rebuilt after every answer, so later steps follow from earlier ones. At the end, export:

- **JSON** — the updated building model.
- **IFC** — for an IFC import, the original file with proposed `IfcFireSuppressionTerminal`s (or `IfcFlowTerminal` in IFC2x3) and `IfcPipeSegment`s (`IfcFlowSegment`) with 3D bodies placed in their spaces and `FM_Compliance` property sets added; nothing existing is changed. For a JSON import, a new IFC4 file with a space per area. Both carry the full model in `FM_Compliance.ModelJSON` on the building, so re-importing restores every value; re-exporting replaces the earlier additions instead of duplicating them.

Exports pass IfcOpenShell schema and rule validation. A sprinkler designer must still lay out and hydraulically calculate the real system.

## Dashboard

- **Floor plan**: rooms on the building plan, coloured by their worst finding; click one to filter the findings.
- **Hydraulic estimate**: Hazen-Williams from the remote design area back to the riser, compared with the water supply curve (plus any fire pump). It's an estimate for screening, not a substitute for a full calculation.
- **Hydraulic estimate** is shown as a range from varying the piping assumptions (pipe sizes, feed main, fittings, valves, C-factor); a supply inside the range is "too close to call". A designer's calc (`calcFlow_gpm`, `calcPressure_psi`) overrides the estimate.
- **Findings export**: Excel (.xlsx, written without a library), CSV, or a table on the clipboard, with Owner / Due date / Tracking status / Notes columns.
- **Print / PDF**: a printable report (save as PDF from the print dialog). The footer names the criteria version and data sheet editions.
- **Saved versions**: save the model in the browser and compare any two versions — score, which checks changed, and which values changed.
- **Shared projects** (opt-in; off in private mode): upload a project's versions to the server for an edit link (add/delete versions) and a view link. Stored as one JSON file per project in `DATA_DIR`; the edit key is kept only as a SHA-256 hash and travels in the URL fragment.
- **Accounts and members**: username/password accounts (scrypt, 30-day `HttpOnly` session cookie, no email), owner/editor/viewer roles per project, and a members-only mode that turns the links off. State-changing API calls need an `x-requested-with: fm-checker` header (CSRF).
- **Comments and assignments**: per-finding comments and an assignee/due date/status on shared projects, keyed by check and location so they follow the finding across versions, and filled into the findings export.
- **BCF**: findings as a BCF 2.1 `.bcfzip` (one topic per finding, viewpoint selecting the `IfcSpace`), validated against the buildingSMART XSDs.
- **Sites**: several buildings checked together (multi-building IFC, site JSON, or added one by one), with the worst verdict, lowest score and the governing demand on a shared water supply.

## Running it

```bash
npm install
```

```bash
npm run dev          # API on :8787 and Vite on :5173
```

```bash
npm run build && npm start   # production: one server on :8787 (PORT to change)
```

```bash
npm test             # rules engine, fix plan, IFC import/export tests
```

## Deploying (Fly.io)

`fly.toml` runs one `shared-cpu-1x` machine that scales to zero: Fly stops it when idle and starts it on the next request, so the first request after a quiet spell takes a few seconds.

Shared projects need a volume, mounted at `/data` (see `[mounts]` in `fly.toml`). Create it once:

```bash
fly volumes create fm_data --size 1 --region iad
```

```bash
fly deploy --ha=false
```

## What it checks

| Data sheet | Check |
|---|---|
| DS 2-0 | Sprinkler spacing and coverage per sprinkler; distance to walls and corners; ESFR on wet systems only; temperature rating |
| DS 2-8 / 1-2 | Sway bracing and flexible couplings in FM earthquake zones |
| DS 2-81 | Control valve supervision |
| DS 3-26 | Sprinklers throughout; design density and area by hazard category, ceiling height and wet/dry system (Table 2) with the extended-coverage reduction; sprinkler type vs. hazard; temperature rating; low-piled storage (Table 3); dry system water delivery time; water supply flow, pressure and duration; hazard category vs. occupancy |
| DS 3-7 | Fire pump FM Approved and covering the demand within 150% of rated flow |
| DS 3-2 | Tank holds the demand for the required duration |
| DS 1-15 | Roof-mounted solar FM Approved on a Class 1 roof |
| DS 5-33 / 8-1 | Lithium-ion energy storage cut off (2 hr) and sprinklered; battery storage and charging flagged |
| DS 8-1 | Commodity classifier (**Commodity** tab): the three-step classification (Figs. 2.2.7–2.2.9, Table 2.2.8.3) and the 210 examples of Table 2.3 (`src/shared/data/ds8-1-examples.json`) |
| DS 8-9 | Ceiling-level design from Tables 2–11 and 14a/14b (`src/shared/data/ds8-9-tables.json`, extracted by `scripts/extract-ds8-9.py`) by commodity (Class 1–2, 3, 4, CUP, CEP, UUP, UEP), arrangement, ceiling height and sprinkler; in-rack sprinklers where no ceiling-only option exists; in-rack levels within Fig. 15; in-rack design (Table 12) and ceiling design with in-rack (Table 13); rack flue spaces and open-frame shelving (2.2.3.2); hose and duration (Table 14); dry delivery time; ESFR slope and deflector clearance |
| DS 2-0 | Draft curtains only where ESFR meets other sprinkler types |
| DS 1-12 | Combustible concealed spaces sprinklered |
| DS 1-23 | Fire wall door/penetration ratings vs. wall rating |
| DS 1-28 / 1-29 | Roof FM Approval wind class vs. design uplift × 2 |
| DS 1-34 | Roof cover hail rating vs. hail zone |
| DS 1-40 | Critical equipment above design flood elevation |
| DS 1-54 | Roof snow design load |
| DS 1-57 | Combustible wall/roof insulation in FM Approved assemblies |
| DS 1-10 / 2-0 | Automatic smoke/heat vents operating after sprinklers (thermal elements ≥ 360 °F, Fig. 2.5.2.1.3.2) |
| DS 4-5 | Extinguisher travel distance |
| DS 5-4 | Outdoor transformer separation by fluid, volume and wall construction |
| DS 5-32 | Data centers: sprinklers plus smoke detection |
| DS 5-40 | Waterflow alarm monitored off site |
| DS 7-29 | Ignitable liquids cut off, contained, and HC-3 or better |

## About the results

Criteria were checked against the uploaded data sheets (editions and notes in `SOURCES`, `src/shared/criteria.ts`); DS 1-23, 2-81 and 3-7 still come from public summaries.

This tool supports, but does not replace, review by a qualified fire protection engineer or FM engineer.

## Layout

```
src/shared/model.ts          building model schema (zod)
src/shared/criteria.ts       numeric criteria per data sheet + source/edition status
src/shared/criteria-log.ts   criteria change log and version
src/shared/storage-tables.ts DS 8-9 / DS 3-26 Table 3 storage design lookups
src/shared/data/             DS 8-9 tables extracted from the data sheet
src/shared/rules/*.ts        the checks
src/shared/engine.ts         runs checks, scores, verdict
src/shared/importers/ifc.ts  IFC STEP reader
src/shared/importers/pdf-*.ts  PDF floor plan reader
src/shared/hydraulics.ts     hydraulic estimate
src/shared/remediation.ts    fix plan: fixes, design suggestions, questions
src/shared/layout.ts         sprinkler placement
src/shared/geometry.ts       polygon helpers
src/shared/exporters/ifc.ts  IFC writer (augment original or generate IFC4)
src/shared/exporters/findings.ts  findings as XLSX / CSV / TSV
src/shared/exporters/bcf.ts  findings as BCF 2.1
src/shared/classify.ts       DS 8-1 commodity classification
src/shared/site.ts           multi-building sites
server/                      Express server (built app, shared projects, accounts)
scripts/                     data sheet table extraction, standalone build
src/web/                     React dashboard
samples/                     example JSON and IFC models
tests/                       vitest
```

Adding a check: write a `Rule` in `src/shared/rules/`, add it to `RULES` in `engine.ts`, add any numbers to `criteria.ts`, and add a test.
