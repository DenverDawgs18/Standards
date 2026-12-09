# User guide

## What the site does

FM Standards Checker reads a building model and checks it against criteria from the FM Property Loss Prevention Data Sheets. It shows what passes, what fails and what information is missing, then walks you through fixes one at a time and exports the fixed model as IFC or JSON.

Everything is read and checked in your browser; files you upload are not stored on the server. On fm-standards-checker.fly.dev the site starts on the first visit after a quiet spell, so the first load can take a few seconds.

The tabs across the top follow the workflow:

1. **Import** — load a building (IFC, PDF floor plan or JSON), a sample, or a saved version.
2. **Dashboard** — the results: verdict, score, floor plan and findings.
3. **Fix plan** — proposed fixes and questions, one at a time, then export.
4. **Model** — every value the checks use, editable.

Results support, but do not replace, review by a qualified fire protection engineer or FM engineer. Sprinkler criteria come from the official tables in DS 2-0 (October 2021, interim revision July 2023), DS 3-26 (April 2019) and DS 8-9 (July 2021). Values for the other data sheets come from public summaries; each finding shows the edition its criteria were checked against.

## Importing a building

Drop one file on the Import tab, or click the drop area to choose one. The dashboard opens as soon as the file is read.

| Input | What is read | Good to know |
| --- | --- | --- |
| IFC model (.ifc, IFC2x3 or IFC4) | Spaces with outlines, areas, heights and positions; wall and door fire ratings; existing sprinklers; beams, columns, ducts, cable trays and lights; roof pitch and ratings; transformers | Best input. Hazard categories come from `Pset_SpaceFireSafetyRequirements` when present. A file exported by this site restores every value exactly. |
| PDF floor plan (vector .pdf) | Rooms from closed outlines, named from the text inside; floor area, size and position at the drawing scale | The scale is read from the title block (for example 1/8" = 1'-0" or 1:100), worked out from room area labels, or asked for. Scanned PDFs, and drawings with only wall lines, can't be read. |
| Building model JSON (.json) | Every value the checks use | The site's own format. Copy one from the Model tab to start from. Missing keys count as unknown. |

IFC and PDF files rarely carry water supply, construction or sprinkler design data. Those checks show **Needs info** until you answer them in the fix plan or on the Model tab.

**Samples** on the Import tab load ready-made buildings: a distribution center with many problems, a compliant office, a small plant in IFC (with columns, a beam, a duct and lights), and a warehouse PDF plan.

**Saved projects** appear under the samples once you have saved a version from the dashboard. **Open** loads that version.

## Reading the dashboard

The banner at the top gives the verdict: does not meet the criteria, needs more information, or meets every checked criterion. **Get fixes** (or **Fill in missing info**) opens the fix plan.

Every check gives one of four results:

| Result | Meaning |
| --- | --- |
| Fails | The model breaks a criterion. The finding shows the required and actual values and what to do. |
| Warning | Allowed, but risky or worth confirming. |
| Needs info | A value the check needs is missing. The site never guesses it. |
| Passes | The criterion is met. |

The **compliance score** is the share of checks with data that pass, weighted by severity: critical counts 8, high 4, medium 2 and low 1. Click a result count to show only those findings.

The **floor plan** draws each room coloured by its worst result. Click a room to list only its findings; click it again, or **show all**, to clear. Rooms whose position isn't in the model are drawn side by side at their size, with a dashed outline.

**By category** and **By FM data sheet** show where the problems are. Click a category bar to filter.

The **Findings** list can be filtered by result, severity and category, and searched. Open a finding to see the requirement, the actual value, the recommendation and the data sheet.

## Working through the fix plan

The fix plan shows one step at a time, worst problem first. After each answer it re-checks the building, so later steps build on earlier ones. Your progress is kept if you switch tabs.

There are three kinds of step:

- **Proposed fix** — a concrete change that makes a failing check pass, such as a 3-hr door, a Class 1-105 roof or a fire pump, with a before-and-after table.
- **Sprinkler design** — for an unsprinklered area, or a sprinklered one with no design on file: sprinkler type, system, K-factor, density and spacing, with a layout drawn on the room. For rack and solid-piled storage the design comes from the DS 8-9 ceiling tables (see below).
- **Needs info** — a question for each missing value, with a typed input.

On each step:

| Button | What it does |
| --- | --- |
| Accept change | Applies the proposed change. |
| Use my values | Applies the values you typed instead (open **Or enter the existing values instead** first). |
| Save answers | Saves your answers to a Needs info step. |
| Skip | Leaves it for now. **Review skipped** at the end brings skipped steps back. |
| Back | Undoes the last decision. |
| Finish & export | Goes to the summary and export. |

Water supply fixes come last, because the demand depends on the sprinkler designs before them.

### Sprinkler layouts

The layout drawing shows the room outline, new sprinklers (filled), existing ones (hollow), obstructions (grey), piping and the riser (black square). Hover over an item for its name or pipe size.

- **Room shape** comes from the IFC outline, else the width and length, else an assumed rectangle with proportions typical for the use (dashed). On an assumed outline you can type the real width and length and redraw.
- **Existing sprinklers** in an IFC are kept; only the gaps are filled.
- **The grid** runs parallel to the longest wall. The site picks the fewest sprinklers that keep spacing, coverage, minimum distance and distance to walls within DS 2-0 limits.
- **Obstructions** from the IFC follow DS 2-0. Sprinklers stay more than 1 ft from a beam's centreline. Under nonstorage sprinklers, objects up to 4 ft wide are not obstructions and wider ones get sprinklers underneath. Under storage sprinklers (ESFR and control-mode), objects up to 6 in wide need 6 in clearance, up to 2 ft need 1 ft, and wider ones get sprinklers underneath; spacing may run 1 ft over the maximum to clear them. Sprinklers placed underneath are outlined in amber.
- **Sloped ceilings** space sprinklers along the slope, so they sit closer together on the plan.
- **Piping**: each row becomes a branch line to a cross main and a riser, sized by flow velocity.

A sprinkler designer must still lay out and hydraulically calculate the real system.

### Storage areas

Storage is checked against three sets of rules, picked by height and area:

| Storage | Rules used |
| --- | --- |
| Incidental: up to 200 ft² of Class 1–3 (64 ft² of plastics in HC-2 or HC-3) | The room's nonstorage design (DS 3-26) |
| Low-piled: up to 10 ft (Class 1–3) or 6 ft (Class 4 and plastics) | DS 3-26 Table 3 |
| Higher, or height unknown | DS 8-9 ceiling-level tables (Tables 2–11, and 14a/14b for dry systems over 30 ft) |

Commodities follow DS 8-9: Class 1–2, Class 3, Class 4, cartoned unexpanded plastic (CUP), cartoned expanded plastic (CEP), uncartoned unexpanded (UUP) and uncartoned expanded (UEP).

For DS 8-9 storage the check lists every table option for the commodity, arrangement and ceiling height that suits the sprinkler: wet or dry, pendent or upright, quick or standard response, K-factor. An option from a taller ceiling row also counts. The design passes when the number of sprinklers and pressure on file meet one option. The fix plan picks the option with the lowest flow, sets the sprinkler, count, pressure and hose allowance, and lists the alternatives. If a dry system has no option but a wet one does, the fix switches to wet. If no ceiling-only option exists, it adds in-rack sprinklers.

To check a storage area, give the commodity, arrangement (rack or solid-piled), storage height, ceiling height and, for the sprinkler, its orientation, response and K-factor.

### Water supply

The hydraulic check estimates the flow and pressure each area needs, from its most remote sprinklers back to the riser, plus hose allowance. It compares that with the flow test (static and residual pressure at a flow) and any fire pump. Enter the flow test on the Model tab for this check to run.

The estimate assumes pipe sizes, the length of the feed main, fittings, valve losses and pipe roughness. It is shown as a range: the low and high ends come from varying each assumption within typical limits.

| Supply | Result |
| --- | --- |
| Above the top of the range | Passes |
| Within the range | Warning: too close to call; get a full calculation |
| Below the bottom of the range | Fails |

If the supply falls short, the fix sizes a fire pump to cover the top of the range.

When a sprinkler designer's calculation exists, enter its flow and pressure at the riser on the sprinkler system (`calcFlow_gpm`, `calcPressure_psi`). The check then uses those figures and shows the estimate alongside; it flags a difference of more than 25%.

## Exporting findings

Three buttons on the dashboard export the open findings (fails, warnings and needs info, worst first) for tracking:

| Button | What you get |
| --- | --- |
| Findings (Excel) | An .xlsx workbook. The Findings sheet has one row per finding, with the data sheet and edition, location, result, required and actual values, and recommendation, plus blank Owner, Due date, Tracking status and Notes columns. Filters and a frozen header are set. The Summary sheet gives the score and counts. |
| Findings (CSV) | The same columns as a .csv file. |
| Copy findings table | The same columns on the clipboard. Paste into Excel or Google Sheets. |

On the hosted copy on claude.ai only **Copy findings table** is available.

## Exporting the fixed model

**Finish & export** opens the summary: the score before and after, the changes made and the steps skipped.

- **Export IFC** — for an IFC import, your original file with the proposed sprinklers and pipes added as 3D objects in their spaces, plus `FM_Compliance` property sets. Nothing already in the file is changed. For a JSON or PDF import, a new IFC4 file with a space per room. Open it in Revit, Navisworks, Solibri or any IFC viewer.
- **Export JSON** — the updated building model.
- **Use updated model** — loads the fixed model into the dashboard to check it.

On the hosted copy on claude.ai the export buttons read **Copy IFC** and **Copy JSON**: paste the text into a file named `.ifc` or `.json`.

Both formats carry the full model, so importing an exported file restores every value. Exporting again replaces the site's earlier additions instead of adding a second set.

## Editing, saving and printing

### Model tab

The Model tab holds the whole building model as JSON: site, construction, rooms, fire walls, water supply and systems. Edit any value and press **Apply & re-check** to update the dashboard. **Copy JSON** and **Download JSON** save it for later.

### Saved versions

**Save version** on the dashboard stores the current model in this browser, under the building's name. Saved versions appear on the Import tab under **Saved projects**, with the date, score and number of failing checks.

To compare two versions, tick both. The comparison shows the score and result counts before and after, every check whose result changed, and the list of changed values.

Versions live in this browser unless you share the project. Clearing site data deletes them. Export JSON to keep a copy.

### Sharing a project

**Share** on a saved project uploads its versions to the server and gives two links:

| Link | Who can do what |
| --- | --- |
| Edit link | Open every version, save new versions and delete versions. Send it to your team. |
| View link | Open and compare versions only. |

Opening a link copies the project into that browser and loads its latest version. With the edit link, **Save version** also uploads the new version. **Sync** fetches versions others have saved and uploads any saved here that the server doesn't have.

**Stop sharing** deletes the project from the server; the links stop working, and every browser keeps its own copy. Anyone with the edit link can add and delete versions, so keep it to your team.

Sharing is on fm-standards-checker.fly.dev only, not the hosted copy on claude.ai.

### Printing a report

**Print / PDF** on the dashboard prints the results with a header naming the model, date and score. Choose Save as PDF in the print dialog for a PDF. Set the filters first to print only what you need, for example open issues in one room.

Print / PDF is on fm-standards-checker.fly.dev; the hosted copy on claude.ai doesn't have it.

## Checks included

About 39 checks across 24 data sheets. DS 2-0, 3-26 and 8-9 values were checked against the data sheets themselves (editions under **Criteria sources** at the end of the Guide tab); the rest come from public summaries. Each finding names its data sheet.

| Data sheet | What is checked |
| --- | --- |
| DS 1-2, 2-8 | Sprinkler sway bracing and flexible couplings in FM earthquake zones |
| DS 1-10 | Automatic smoke and heat vents operate after sprinklers |
| DS 1-12 | Combustible concealed spaces are sprinklered |
| DS 1-15 | Roof-mounted solar is FM Approved, on a Class 1 roof |
| DS 1-23 | Fire wall door and penetration ratings match the wall |
| DS 1-28, 1-29 | Roof wind uplift class covers the design uplift |
| DS 1-34 | Roof cover hail rating suits the hail zone |
| DS 1-40 | Critical equipment sits above the design flood elevation |
| DS 1-54 | Roof designed for the snow load |
| DS 1-57 | Combustible wall and roof insulation is in FM Approved assemblies |
| DS 2-0 | Sprinkler spacing and coverage; distance to walls and corners (at least 4 in; at most half the spacing, ¾ in corners); ESFR on wet systems only; temperature rating; draft curtains only where ESFR meets other sprinklers |
| DS 2-81 | Control valves supervised |
| DS 3-2 | Tank holds the demand for the required duration |
| DS 3-7 | Fire pump FM Approved and covering the demand within 150% of rated flow |
| DS 3-26 | Sprinklers throughout; design density and area by hazard category, ceiling height and wet/dry system (Table 2), with the extended-coverage reduction; sprinkler type suits the hazard; sprinkler temperature rating; hazard category suits the occupancy; low-piled storage (Table 3); dry system water delivery time; water supply flow, pressure and duration; hydraulic demand against the supply |
| DS 4-5 | Extinguisher travel distance |
| DS 5-4 | Outdoor transformer separation from buildings |
| DS 5-32 | Data centers have sprinklers and smoke detection |
| DS 5-33, 8-1 | Lithium-ion energy storage cut off (2 hr) and sprinklered; battery storage and charging flagged |
| DS 5-40 | Waterflow alarm monitored off site |
| DS 7-29 | Ignitable liquids cut off, contained, and at least HC-3 protection |
| DS 8-9 | Ceiling sprinkler design from Tables 2–11 and 14a/14b by commodity, arrangement, ceiling height and sprinkler; in-rack sprinklers where no ceiling-only option exists, levels within the Fig. 15 increment for the commodity; hose allowance and duration (Table 14 or the table's green cells); dry system water delivery time; ESFR slope (at most 2 in 12) and 3 ft clearance to storage |

## Limits and troubleshooting

| Problem | What to do |
| --- | --- |
| Many checks say Needs info | Normal for IFC and PDF imports. Answer the questions in the fix plan, or fill in the Model tab. |
| A PDF imports no rooms | The PDF needs closed room outlines with names inside. Export an area plan or turn on room colour fills, or import IFC. Scanned PDFs can't be read. |
| PDF room sizes look wrong | The scale was guessed or misread. Drop the file again and pick the scale, or check the title block. |
| A layout's room outline is dashed | The room's shape wasn't in the model, so an outline was assumed. Type the real width and length in the step. |
| An obstruction is listed as a conflict | No grid kept clear of it within the spacing limits. A designer needs to resolve it, for example with an extra sprinkler. |
| The hydraulic check needs info | Enter the flow test: static pressure, residual pressure and the flow at the residual. |
| Saved versions are gone | They are stored per browser and are lost when site data is cleared. Share the project or keep exported JSON copies. |
| A shared link says the project doesn't exist | The project was unshared. Ask its owner for a new link. |
| Save version says "not uploaded" | The server couldn't be reached. The version is saved in this browser; press **Sync** later. |
| Hydraulic check says too close to call | The supply falls within the estimate's range. Get a full hydraulic calculation and enter its flow and pressure. |
| Export buttons copy instead of download | On the hosted claude.ai copy, paste the text into a .ifc or .json file. |

The site screens a design against the data sheets; it is not a substitute for the full data sheets, a hydraulic calculation by a sprinkler designer, or review by an FM engineer.
