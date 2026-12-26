import { useEffect, useMemo, useState } from "react";
import { listProjects, openShared } from "./projects";
import { STANDALONE } from "./env";
import { evaluate } from "../shared/engine";
import type { BuildingModel } from "../shared/model";
import { AccountMenu } from "./components/AccountMenu";
import { Classifier } from "./components/Classifier";
import { me, type User } from "./account";
import { Dashboard } from "./components/Dashboard";
import { FixPlan } from "./components/FixPlan";
import { Guide } from "./components/Guide";
import { PrivacyBadge, PrivacyPanel } from "./components/Privacy";
import { setPrivate, usePrivate } from "./privacy";
import { SiteBar } from "./components/SiteBar";
import { ImportPanel } from "./components/ImportPanel";
import { ModelEditor } from "./components/ModelEditor";

type View = "import" | "dashboard" | "fix" | "model" | "commodity" | "guide" | "privacy";

export interface LoadedModel {
  model: BuildingModel;
  source: string;
  notes: string[];
  /** Original IFC text, kept so an export can add to the file instead of replacing it. */
  ifcText?: string;
  /** Set when several buildings are checked together; model is members[index].model. */
  site?: SiteState;
}

export interface SiteMember {
  model: BuildingModel;
  source: string;
  ifcText?: string;
}

export interface SiteState {
  name: string;
  sharedWaterSupply: boolean;
  index: number;
  members: SiteMember[];
}

export function App() {
  const [loaded, setLoadedState] = useState<LoadedModel | null>(null);
  const [version, setVersion] = useState(0);
  const setLoaded = (l: LoadedModel) => {
    // Keep the site's copy of the current building in step with edits.
    const site = l.site && { ...l.site, members: l.site.members.map((m, i) => (i === l.site!.index ? { ...m, model: l.model, ifcText: l.ifcText } : m)) };
    setLoadedState(site ? { ...l, site } : l);
    setVersion((v) => v + 1);
  };
  const [adding, setAdding] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  // In private mode the page doesn't even ask the server who is signed in.
  const priv = usePrivate();
  useEffect(() => {
    if (STANDALONE || priv) return setUser(null);
    me().then(setUser);
  }, [priv]);
  const [view, setView] = useState<View>("import");
  const report = useMemo(() => (loaded ? evaluate(loaded.model) : null), [loaded]);

  const onLoaded = (l: LoadedModel) => {
    setLoaded(l);
    setView("dashboard");
  };

  // A shared link (?shared=ID, with #edit=KEY for the edit link) copies that project into this browser.
  const [linkError, setLinkError] = useState<string | null>(null);
  const [pendingLink, setPendingLink] = useState<{ id: string; key?: string } | null>(null);
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("shared");
    if (!id || STANDALONE) return;
    const key = new URLSearchParams(location.hash.slice(1)).get("edit") ?? undefined;
    history.replaceState(null, "", location.pathname);
    // Private mode: ask before contacting the server, even just to download.
    if (priv) setPendingLink({ id, key });
    else openLink(id, key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function openLink(id: string, key?: string) {
    openShared(id, key)
      .then(({ name, error }) => {
        const v = listProjects().find((p) => p.name === name)?.versions.at(-1);
        if (!v) return setLinkError(error ?? `“${name}” has no saved versions yet.`);
        onLoaded({
          model: v.model,
          source: `${v.label} (shared project “${name}”)`,
          notes: [`Opened from a ${key ? "shared edit" : "shared view-only"} link. All its versions are under Import › Saved projects.${error ? ` ${error}` : ""}`],
          ifcText: v.ifcText,
        });
      })
      .catch((e: Error) => setLinkError(`Couldn't open the shared link: ${e.message}`));
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden>
            ✓
          </span>
          <div>
            <h1>FM Standards Checker</h1>
            <p className="muted small">Building models vs. FM Property Loss Prevention Data Sheets</p>
          </div>
        </div>
        <nav className="tabs" role="tablist">
          <Tab id="import" view={view} setView={setView}>
            Import
          </Tab>
          <Tab id="dashboard" view={view} setView={setView} disabled={!report}>
            Dashboard
            {report && report.counts.fail > 0 && <span className="tab-badge">{report.counts.fail}</span>}
          </Tab>
          <Tab id="fix" view={view} setView={setView} disabled={!loaded}>
            Fix plan
          </Tab>
          <Tab id="model" view={view} setView={setView} disabled={!loaded}>
            Model
          </Tab>
          <Tab id="commodity" view={view} setView={setView}>
            Commodity
          </Tab>
          <Tab id="guide" view={view} setView={setView}>
            Guide
          </Tab>
          <Tab id="privacy" view={view} setView={setView}>
            Privacy
          </Tab>
        </nav>
        <div className="topbar-right">
          <PrivacyBadge onOpen={() => setView("privacy")} />
          {!STANDALONE && !priv && <AccountMenu user={user} onChange={setUser} />}
        </div>
      </header>

      <main>
        {pendingLink && view === "import" && (
          <div className="card shared-prompt" role="alert">
            <h3>Open this shared project?</h3>
            <p>
              Someone sent you a link to a project stored on the server. You're in private mode, so this page hasn't contacted the server. Opening it
              downloads that project into this browser; nothing of yours is uploaded. It also turns on sharing for this browser.
            </p>
            <div className="row">
              <button
                className="btn primary"
                onClick={() => {
                  setPrivate(false);
                  openLink(pendingLink.id, pendingLink.key);
                  setPendingLink(null);
                }}
              >
                Turn on sharing and open it
              </button>
              <button className="btn ghost" onClick={() => setPendingLink(null)}>
                Stay private
              </button>
            </div>
          </div>
        )}
        {linkError && view === "import" && (
          <p className="error" role="alert">
            {linkError}
          </p>
        )}
        {loaded?.site && view !== "import" && view !== "guide" && view !== "commodity" && (
          <SiteBar
            loaded={loaded}
            onChange={(l, keepPlan) => (keepPlan ? setLoadedState(l) : setLoaded(l))}
            onAdd={() => {
              setAdding(true);
              setView("import");
            }}
          />
        )}
        {view === "import" && (
          <ImportPanel
            key={adding ? "add" : "new"}
            current={loaded}
            user={user}
            addDefault={adding}
            onLoaded={(l) => {
              setAdding(false);
              onLoaded(l);
            }}
          />
        )}
        {view === "dashboard" && report && loaded && (
          <Dashboard report={report} loaded={loaded} user={user} onEditModel={() => setView("model")} onFixPlan={() => setView("fix")} />
        )}
        {loaded && (
          // Stays mounted while other tabs are open so progress is kept; a new model starts a new plan.
          <FixPlan
            key={version}
            hidden={view !== "fix"}
            loaded={loaded}
            onUseModel={(model) => {
              setLoaded({ ...loaded, model, notes: [...loaded.notes.filter((n) => !n.startsWith("Fix plan:")), "Fix plan: proposed changes applied."] });
              setView("dashboard");
            }}
          />
        )}
        {view === "commodity" && (
          <Classifier
            model={loaded?.model ?? null}
            onApply={(model) => loaded && setLoaded({ ...loaded, model })}
          />
        )}
        {view === "guide" && <Guide />}
        {view === "privacy" && <PrivacyPanel />}
        {view === "model" && loaded && (
          <ModelEditor
            model={loaded.model}
            onApply={(model) => {
              setLoaded({ ...loaded, model });
              setView("dashboard");
            }}
          />
        )}
      </main>

      <footer className="footer muted small">
        Your files are checked in this browser and never uploaded unless you share them. This tool supports — it does not replace — review by a
        qualified fire protection engineer or FM engineer.
      </footer>
    </div>
  );
}

function Tab(props: { id: View; view: View; setView: (v: View) => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      role="tab"
      aria-selected={props.view === props.id}
      className={`tab ${props.view === props.id ? "active" : ""}`}
      disabled={props.disabled}
      onClick={() => props.setView(props.id)}
    >
      {props.children}
    </button>
  );
}
