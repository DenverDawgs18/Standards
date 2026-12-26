import { useEffect, useState } from "react";
import { STANDALONE } from "../env";
import { pageRequests, setPrivate, usePrivate, useServerCalls, type PageRequest, type RequestKind } from "../privacy";

/** Download link for the single-file copy that has no server at all (built with the site). */
export const OFFLINE_COPY = "/fm-standards-checker-offline.html";

/** The lock pill in the top bar. */
export function PrivacyBadge({ onOpen }: { onOpen: () => void }) {
  const priv = usePrivate();
  const calls = useServerCalls();
  return (
    <button className={`privacy-badge ${priv ? "on" : "off"}`} onClick={onOpen} title="What this page sends, and how to check it yourself">
      <span aria-hidden>{priv ? "🔒" : "↑"}</span>
      {priv ? (
        <span>
          <strong>Private</strong>
          <span className="badge-detail"> · nothing leaves this computer</span>
        </span>
      ) : (
        <span>
          <strong>Sharing on</strong>
          <span className="badge-detail">
            {" "}
            · {calls.length} server request{calls.length === 1 ? "" : "s"}
          </span>
        </span>
      )}
    </button>
  );
}

const KIND_LABEL: Record<RequestKind, string> = {
  page: "The page itself",
  app: "App code (downloaded to you)",
  sample: "Sample file (downloaded to you)",
  media: "Demo video (downloaded to you)",
  server: "Server API call",
  other: "Other",
};

/** Plain statement of where data goes, a live list of every request, and how to verify it. */
export function PrivacyPanel() {
  const priv = usePrivate();
  const calls = useServerCalls();
  const [requests, setRequests] = useState<PageRequest[]>(pageRequests);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setRequests(pageRequests()), 1000);
    return () => clearInterval(t);
  }, []);
  const uploaded = calls.reduce((n, c) => n + c.bytes, 0);
  const server = requests.filter((r) => r.kind === "server");
  const thirdParty = requests.filter((r) => /^[a-z]+:\/\//i.test(r.path));
  const groups = (Object.keys(KIND_LABEL) as RequestKind[])
    .map((k) => ({ kind: k, items: requests.filter((r) => r.kind === k) }))
    .filter((g) => g.items.length);

  return (
    <section className="privacy">
      <div className={`privacy-hero ${priv ? "on" : "off"}`}>
        <div className="privacy-lock" aria-hidden>
          {priv ? "🔒" : "↑"}
        </div>
        <div>
          <h2>{priv ? "Your client's files never leave this computer." : "Sharing is on for this browser."}</h2>
          <p>
            {priv ? (
              <>
                Models, plans and PDFs are opened and checked <strong>inside this browser tab</strong>. Nothing you import is uploaded — not the file, not the
                building name, not the results. Private mode also stops this page from making <strong>any</strong> request to the server, so there is
                nothing to send it.
              </>
            ) : (
              <>
                Checking still happens in this browser. The server receives a project <strong>only</strong> when you press Share or Sync on it, sign in,
                or add a comment or assignment to a shared project. Projects you haven't shared stay on this computer.
              </>
            )}
          </p>
        </div>
      </div>

      <div className="privacy-stats">
        <Stat value={uploaded === 0 ? "0 bytes" : formatBytes(uploaded)} label="sent to the server this session" good={uploaded === 0} />
        <Stat value={String(server.length)} label="server API requests this session" good={server.length === 0} />
        <Stat value={String(thirdParty.length)} label="requests to any other website" good={thirdParty.length === 0} />
      </div>

      <div className="privacy-cols">
        <div className="card">
          <h3>Stays on this computer, always</h3>
          <ul className="privacy-list yes">
            <li>The IFC, JSON or PDF you import, and anything read from it</li>
            <li>Every check, finding, score and fix plan</li>
            <li>Edits on the Model tab and Commodity tab answers</li>
            <li>Saved projects and versions (this browser's storage)</li>
            <li>Exports: IFC, JSON, BCF, Excel, CSV and print are made here and saved straight to your downloads</li>
          </ul>
        </div>
        <div className="card">
          <h3>Sent to the server only if you share</h3>
          <ul className="privacy-list maybe">
            <li>A project you press <strong>Share</strong> or <strong>Sync</strong> on: its name and saved versions (the building model)</li>
            <li>Comments and assignments you add to a shared project</li>
            <li>Your username, display name and password if you create an account (the password is stored hashed)</li>
            <li>Opening someone's shared link downloads that project from the server</li>
          </ul>
          <p className="muted small">No analytics, ads, trackers, fonts or other sites. Nothing is logged about files you check.</p>
        </div>
      </div>

      {!STANDALONE && (
        <div className="card privacy-switch">
          <div>
            <h3>{priv ? "Private mode is on" : "Private mode is off"}</h3>
            <p className="muted small">
              {priv
                ? "Share links, accounts, comments and assignments are switched off. Every request to the server is refused inside the browser before it is sent."
                : "Only projects you share are uploaded. Turn private mode back on to stop all server requests from this browser."}
            </p>
          </div>
          {priv ? (
            <button className="btn" onClick={() => setConfirming(true)}>
              Turn on sharing…
            </button>
          ) : (
            <button className="btn primary" onClick={() => setPrivate(true)}>
              Turn private mode back on
            </button>
          )}
        </div>
      )}
      {confirming && (
        <div className="card privacy-confirm" role="dialog" aria-label="Turn on sharing">
          <h3>Turn on sharing?</h3>
          <p>This lets the page talk to the server again. Nothing is uploaded yet. After this, the server only receives:</p>
          <ul className="privacy-list maybe">
            <li>projects you press Share or Sync on (their name and building model versions)</li>
            <li>comments and assignments you add to shared projects</li>
            <li>your account details, if you sign in or create an account</li>
          </ul>
          <p className="muted small">Don't share a client's model unless your agreement with them allows it. You can stop sharing a project at any time, which deletes it from the server.</p>
          <div className="row">
            <button
              className="btn primary"
              onClick={() => {
                setPrivate(false);
                setConfirming(false);
              }}
            >
              Turn on sharing
            </button>
            <button className="btn ghost" onClick={() => setConfirming(false)}>
              Keep private
            </button>
          </div>
        </div>
      )}

      <div className="card">
        <h3>Every request this page has made</h3>
        <p className="muted small">
          From the browser's own record of network activity, updated every second. Downloads to you (the app and samples) are listed so you can see
          there is nothing else.
        </p>
        <div className="privacy-log">
          {groups.map((g) => (
            <div key={g.kind} className={`log-group k-${g.kind}`}>
              <div className="log-head">
                <strong>{KIND_LABEL[g.kind]}</strong>
                <span className="muted small">
                  {g.items.length} request{g.items.length === 1 ? "" : "s"}
                </span>
              </div>
              <ul>
                {g.items.slice(-8).map((r, i) => (
                  <li key={i}>
                    <code>{r.path}</code>
                    {r.bytes > 0 && <span className="muted small"> · {formatBytes(r.bytes)} received</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {server.length === 0 && (
            <p className="log-zero">
              <strong>Server API requests: 0.</strong> Nothing about your files has been sent.
            </p>
          )}
        </div>
        {calls.length > 0 && (
          <>
            <h4>What was sent</h4>
            <ul className="privacy-sent small">
              {calls.slice(-20).map((c, i) => (
                <li key={i}>
                  <code>
                    {c.method} {c.path}
                  </code>{" "}
                  · {c.bytes ? `${formatBytes(c.bytes)} sent` : "no body"} · {new Date(c.at).toLocaleTimeString()}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <div className="card">
        <h3>Don't take our word for it — check</h3>
        <ol className="privacy-steps">
          <li>
            <strong>Watch the network.</strong> Open your browser's developer tools (F12, or ⌥⌘I on a Mac), go to the Network tab, then import a model.
            You'll see no upload: the file is read from your disk by the page.
          </li>
          <li>
            <strong>Pull the plug.</strong> Load this page, then turn off Wi-Fi or unplug the network. Import, check, export and save all still work.
          </li>
          <li>
            <strong>Run it with no server at all.</strong>{" "}
            {STANDALONE ? (
              "This copy is already a single file with no server behind it."
            ) : (
              <>
                <a href={OFFLINE_COPY} download="fm-standards-checker-offline.html">
                  Download the offline copy
                </a>{" "}
                — one HTML file you open from your own disk. Its built-in security policy blocks every network request, so it can't send anything
                anywhere even if it tried.
              </>
            )}
          </li>
        </ol>
      </div>
    </section>
  );
}

function Stat({ value, label, good }: { value: string; label: string; good: boolean }) {
  return (
    <div className={`privacy-stat ${good ? "good" : ""}`}>
      <div className="privacy-stat-value">{value}</div>
      <div className="small muted">{label}</div>
    </div>
  );
}

function formatBytes(n: number) {
  if (n < 1024) return `${n} bytes`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
