# User guide

## Your client's data stays on your computer

**Files you import are never uploaded.** IFC models, PDF plans and JSON files are opened and checked inside your browser tab. The server never sees the file, the building's name or the results.

**Private mode is on from the start.** While it's on, the page makes no request to the server at all, not even to check whether you're signed in. The lock badge at the top of every page says **Private · nothing leaves this computer**.

**Sharing is opt-in.** A project goes to the server only if you turn on sharing and then press **Share** on that project. Both steps ask first and list what is uploaded.

**You can check this yourself.** The **Privacy** tab lists every request the page has made, from the browser's own record, along with three counts: bytes sent to the server, server requests, and requests to other sites. In private mode all three are 0. You can also turn off Wi-Fi after the page loads, or download the offline copy, a single file with no server behind it. Steps are under **Privacy and verification** below.

## What the site does

FM Standards Checker reads a building model and checks it against criteria from the FM Property Loss Prevention Data Sheets. It shows what passes, what fails and what information is missing, then walks you through fixes one at a time and exports the fixed model as IFC or JSON.

Everything is read and checked in your browser; nothing you import is sent to the server unless you turn on sharing and share that project. On fm-standards-checker.fly.dev the site starts on the first visit after a quiet spell, so the first load can take a few seconds.

The tabs across the top follow the workflow:

1. **Import** — load a building (IFC, PDF floor plan or JSON), a sample, or a saved version.
2. **Dashboard** — the results: verdict, score, floor plan and findings.
3. **Fix plan** — proposed fixes and questions, one at a time, then export.
4. **Model** — every value the checks use, editable.
5. **Commodity** — classify a stored commodity under DS 8-1 and apply it to a storage area.
6. **Guide** — this guide.
7. **Privacy** — what has been sent (nothing, unless you share), every request the page made, and how to check it.

Results support, but do not replace, review by a qualified fire protection engineer or FM engineer. Criteria were checked against the data sheets themselves, at the editions listed under **Criteria sources** at the end of the Guide tab: for example DS 2-0 (interim revision April 2025), DS 3-26 (April 2025) and DS 8-9 (July 2025). DS 1-23, 2-81 and 3-7 still come from public summaries. Each finding shows the edition its criteria were checked against.

## Importing a building

Drop one file on the Import tab, or click the drop area to choose one. The dashboard opens as soon as the file is read.

| Input | What is read | Good to know |
| --- | --- | --- |
| IFC model (.ifc, IFC2x3 or IFC4) | Spaces with outlines, areas, heights and positions; wall and door fire ratings; existing sprinklers; beams, columns, ducts, cable trays and lights; roof pitch and ratings; transformers | Best input. Hazard categories come from `Pset_SpaceFireSafetyRequirements` when present. A file exported by this site restores every value exactly. |
| PDF floor plan (vector .pdf) | Rooms from closed outlines, named from the text inside; floor area, size and position at the drawing scale | The scale is read from the title block (for example 1/8" = 1'-0" or 1:100), worked out from room area labels, or asked for. Scanned PDFs, and drawings with only wall lines, can't be read. |
| Building model JSON (.json) | Every value the checks use | The site's own format. Copy one from the Model tab to start from. Missing keys count as unknown. A site JSON (several buildings) opens as a site. |

IFC and PDF files rarely carry water supply, construction or sprinkler design data. Those checks show **Needs info** until you answer them in the fix plan or on the Model tab.

New to the site? The Import tab has a demo video, under a minute long, that walks through the distribution center sample.

**Samples** on the Import tab load ready-made buildings: a distribution center with many problems, a compliant office, a small plant in IFC (with columns, a beam, a duct and lights), and a warehouse PDF plan.

### Sites with several buildings

An IFC file with more than one building opens as a site, with each building checked on its own. To build a site from separate files, load the first building, then tick **Add as another building** on the Import tab before dropping the next file.

The site bar above the dashboard lists every building with its verdict, score and failures; click one to open it. The site's verdict is the worst of its buildings and its score is the lowest. With **Shared water supply** ticked, the bar names the largest single demand across the site: FM plans for one fire at a time, so each building is checked against the whole supply. **Add building**, **Remove building** and **Download site JSON** manage the site. The fix plan and exports work on the selected building.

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
| Higher, or height unknown | DS 8-9 ceiling-level tables (Tables 2–11, and 14a/14b for dry systems over 30 ft), or Tables 12 and 13 with in-rack sprinklers |

Commodities follow DS 8-9: Class 1–2, Class 3, Class 4, cartoned unexpanded plastic (CUP), cartoned expanded plastic (CEP), uncartoned unexpanded (UUP) and uncartoned expanded (UEP). If you don't know the class, work it out on the **Commodity** tab (below).

For DS 8-9 storage the check lists every table option for the commodity, arrangement and ceiling height that suits the sprinkler: wet or dry, pendent or upright, quick or standard response, K-factor. An option from a taller ceiling row also counts. The design passes when the number of sprinklers and pressure on file meet one option. The fix plan picks the option with the lowest flow, sets the sprinkler, count, pressure and hose allowance, and lists the alternatives. If a dry system has no option but a wet one does, the fix switches to wet. If no ceiling-only option exists, it adds in-rack sprinklers.

To check a storage area, give the commodity, arrangement (rack or solid-piled), storage height, ceiling height and, for the sprinkler, its orientation, response and K-factor.

#### In-rack sprinklers

Where a rack has in-rack sprinklers, three more checks run:

- **Flue spaces** (DS 8-9 2.2.3.2): rack depth sets single-, double- or multiple-row. Transverse flues of at least 3 in, and for double-row racks a longitudinal flue of at least 6 in, aligned through the rack. Solid shelves over 20 ft² (64 ft² with in-rack sprinklers under each) need sprinklers under them.
- **In-rack design** (Table 12): the number of in-rack sprinklers flowing (6 or 8 for one level, 10 or 14 for more), at least 22 or 30 gpm each depending on commodity, and at least 7 psi. K8.0 or larger is needed above 30 gpm. Levels stay within the Fig. 15 vertical increment.
- **Ceiling design with in-rack** (Table 13): the ceiling density and area for the storage height above the top in-rack level. This replaces the ceiling-only tables.

The in-rack flow is added to the water supply demand. When no ceiling-only option exists, the fix plan proposes in-rack levels, the Table 12 design and the matching Table 13 ceiling design.

#### Commodity tab

The **Commodity** tab classifies a commodity in the three DS 8-1 steps. First the material and how much unexpanded and expanded plastic it holds. Then the outer packaging: cartoned, wrapped or open. Last the pallet: wood, plastic or none. It shows each step and the resulting class, for example Class 3 or CUP. A search box looks up the 210 examples of DS 8-1 Table 2.3, such as tissue, PET bottles or mattresses.

**Use for … & re-check** writes the class onto a storage area of the loaded building. Lithium-ion batteries are not classified here; DS 8-1 sends them to their own data sheet.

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

Four buttons on the dashboard export the open findings (fails, warnings and needs info, worst first) for tracking:

| Button | What you get |
| --- | --- |
| Findings (Excel) | An .xlsx workbook. The Findings sheet has one row per finding, with the data sheet and edition, location, result, required and actual values, and recommendation, plus blank Owner, Due date, Tracking status and Notes columns. Filters and a frozen header are set. The Summary sheet gives the score and counts. |
| Findings (CSV) | The same columns as a .csv file. |
| Copy findings table | The same columns on the clipboard. Paste into Excel or Google Sheets. |
| Issues (BCF) | A BCF 2.1 .bcfzip file with one issue per finding, linked to its IFC space. Open it in Revit (BCF Manager), Navisworks, Solibri, BIMcollab or another BCF tool to see each issue on the model. |

On a shared project, the Owner, Due date, Tracking status and Notes columns are filled from the assignments and comments.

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

Sharing is off in private mode, which is the default. To share, open the **Privacy** tab and choose **Turn on sharing**. The confirmation lists what the server can then receive. Turning sharing on uploads nothing by itself. Projects you don't share stay on your computer, and the badge turns amber with a count of server requests.

Don't share a client's model unless your agreement with them allows it.

**Share** on a saved project asks once more, then uploads that project's name and saved versions (the building model) and gives two links:

| Link | Who can do what |
| --- | --- |
| Edit link | Open every version, save new versions, delete versions, comment and assign findings. |
| View link | Open and compare versions only. |

Opening a link copies the project into that browser and loads its latest version. With the edit link, **Save version** also uploads the new version. **Sync** fetches versions others have saved and uploads any saved here that the server doesn't have.

**Stop sharing** deletes the project from the server; the links stop working, and every browser keeps its own copy.

Sharing is on fm-standards-checker.fly.dev only, not the hosted copy on claude.ai or the offline copy.

Opening a link someone sent you downloads their project; nothing of yours is uploaded. If private mode is on, the page asks before contacting the server.

### Accounts and members

Links suit a trusted team. For anything wider, give each person access by name.

1. **Sign in** (top right) and choose **Create account**: a username and a password of at least 10 characters. No email is asked for.
2. On the shared project, open **People and access**. If you shared the project before signing in, **Take ownership** makes you the owner.
3. **Add member** by username, as Editor or Viewer.
4. Tick **Members only** to turn the view and edit links off. Only signed-in members can open the project.

| Role | Can |
| --- | --- |
| Owner | Everything, including members, links and stopping sharing. |
| Editor | Save and delete versions, comment, assign findings, resolve comments. |
| Viewer | Open and compare versions, and comment. |

Signed-in, **Your shared projects** on the Import tab lists every project you belong to. Sign-in lasts 30 days on that browser.

### Comments and assignments

On a shared project, open a finding on the dashboard to discuss it:

- **Assign** (editors): a person, a due date and a status (Open, In progress, Done). The assignment shows as a chip on the finding.
- **Comment**: anyone signed in on the project, or with the edit link, can comment. Without an account you give a name, which this browser remembers. The 💬 count shows on the finding.
- **Resolve** hides a comment from the count (editors and the author); the owner or the author can delete it.

Comments and assignments follow the finding across versions as long as the check and location stay the same.

### Printing a report

**Print / PDF** on the dashboard prints the results with a header naming the model, date and score. Choose Save as PDF in the print dialog for a PDF. Set the filters first to print only what you need, for example open issues in one room.

Print / PDF is on fm-standards-checker.fly.dev; the hosted copy on claude.ai doesn't have it.

## Checks included

About 41 checks across 24 data sheets. All values were checked against the data sheets themselves (editions under **Criteria sources** at the end of the Guide tab), except DS 1-23, 2-81 and 3-7, which come from public summaries. Each finding names its data sheet.

| Data sheet | What is checked |
| --- | --- |
| DS 1-2, 2-8 | Sprinkler sway bracing and flexible couplings in FM earthquake zones |
| DS 1-10, 2-0 | Automatic smoke and heat vents operate after sprinklers: thermal elements of at least 360 °F (and above the sprinkler rating) or manual operation |
| DS 1-12 | Combustible concealed spaces are sprinklered |
| DS 1-15 | Roof-mounted solar is FM Approved, on a Class 1 roof |
| DS 1-23 | Fire wall door and penetration ratings match the wall |
| DS 1-28, 1-29 | Roof wind uplift class covers the design uplift |
| DS 1-34 | Roof cover hail rating suits the hail zone (very-severe-hail rating in the VSH zone) |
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
| DS 5-32 | Data centers have sprinklers and very early warning smoke detection |
| DS 5-33, 8-1 | Lithium-ion energy storage cut off (2 hr) and sprinklered; battery storage and charging flagged |
| DS 5-40 | Waterflow alarm monitored off site |
| DS 7-29 | Ignitable liquids cut off, contained, and at least HC-3 protection |
| DS 8-9 | Ceiling sprinkler design from Tables 2–11 and 14a/14b by commodity, arrangement, ceiling height and sprinkler; in-rack sprinklers where no ceiling-only option exists, levels within the Fig. 15 increment for the commodity; in-rack design (Table 12) and the ceiling design with in-rack (Table 13); rack flue spaces and open-frame shelving; hose allowance and duration (Table 14 or the table's green cells); dry system water delivery time; ESFR slope (at most 2 in 12) and 3 ft clearance to storage |

## Privacy and verification

### What goes where

| Data | Where it goes |
| --- | --- |
| Imported files (IFC, PDF, JSON) and anything read from them | Stays in your browser. Never uploaded. |
| Findings, scores, fix plans, Model and Commodity tab edits | Stays in your browser. |
| Exports: IFC, JSON, BCF, Excel, CSV, print | Made in your browser and saved to your downloads. |
| Saved versions | This browser's storage only, until you share the project. |
| A project you **Share** or **Sync** | Its name and saved versions go to the server. |
| Comments and assignments on a shared project | The server. |
| An account (username, display name, password) | The server. The password is stored hashed and no email is asked for. |

There are no analytics, ads, trackers or web fonts, and no requests to any other website. Nothing is ever recorded about a file you check, because the server never receives it.

### How it is enforced

- **One door to the server.** Every server request goes through a single function. In private mode it refuses before anything is sent, so there is no stray call to leak through.
- **The browser locks out other sites.** The site sends a Content-Security-Policy that lets the page load code only from itself and send requests only to itself. Another website can't receive data from it even through a bug or a bad dependency, and the page can't be framed by another site.
- **No cookie until you sign in.** The session cookie is created only when you sign in or create an account.

### Check it yourself

1. **Watch the network.** Open the browser's developer tools (F12, or ⌥⌘I on a Mac), choose the **Network** tab, then import a model. The list shows no upload. The page reads the file from your disk.
2. **Read the Privacy tab.** It shows **0 bytes** sent, **0** server requests and **0** requests to other sites, plus every file the page downloaded to you: the page, its code, samples and the demo video poster.
3. **Pull the plug.** Load the site, wait a couple of seconds, then turn off Wi-Fi. Import, check, fix, export and save all keep working.
4. **Use the offline copy.** **Download the offline copy** on the Privacy tab: one HTML file you open from your own disk. Its built-in security policy forbids every network request, so it couldn't send anything even if it tried. It has everything except sharing.

### Turning sharing back off

On the Privacy tab, choose **Turn private mode back on**. This stops all server requests from this browser. Projects already shared stay on the server until the owner chooses **Stop sharing**, which deletes them.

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
| A link says the project is open to its members only | The owner turned links off. Sign in with an account the owner has added. |
| A BCF issue opens without a view of its room | The model wasn't imported from IFC, so issues have no space to point at. Import the IFC and export the BCF again. |
| Save version says "not uploaded" | The server couldn't be reached. The version is saved in this browser; press **Sync** later. |
| Share, Sign in or comments are missing | Private mode is on. Turn on sharing on the Privacy tab if you want them. |
| A shared link asks before opening | Private mode is on, so the page hadn't contacted the server. Opening the link downloads the project and turns on sharing. |
| Hydraulic check says too close to call | The supply falls within the estimate's range. Get a full hydraulic calculation and enter its flow and pressure. |
| Export buttons copy instead of download | On the hosted claude.ai copy, paste the text into a .ifc or .json file. |

The site screens a design against the data sheets; it is not a substitute for the full data sheets, a hydraulic calculation by a sprinkler designer, or review by an FM engineer.
