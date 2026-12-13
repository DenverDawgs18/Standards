import { REVIEW_AFTER_MONTHS, sourceStatus } from "../../shared/criteria";
import { CRITERIA_LOG, CRITERIA_VERSION, sourceList } from "../../shared/criteria-log";

const fmtDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

/** One-line edition note for a data sheet, used on findings and in the report. */
export function editionNote(id: string): string | null {
  const s = sourceList().find((x) => x.id === id);
  if (!s?.confirmed) return null;
  const st = sourceStatus(id);
  return `${s.edition}${s.checked ? `, checked ${fmtDate(s.checked)}` : ""}${st === "review-due" ? " — check for a newer edition" : ""}`;
}

const STATUS_LABEL = {
  current: { text: "Checked against the data sheet", cls: "src-current" },
  "review-due": { text: "Check for a newer edition", cls: "src-due" },
  summary: { text: "From public summaries", cls: "src-summary" },
} as const;

/** Criteria sources and change log (shown at the end of the Guide). */
export function Sources() {
  const list = sourceList();
  return (
    <>
      <h2 id="criteria-sources">Criteria sources</h2>
      <p>
        Criteria version <code>{CRITERIA_VERSION}</code>. A data sheet checked against its published edition is re-flagged for a newer-edition check after{" "}
        {REVIEW_AFTER_MONTHS} months. Saved project versions record the criteria version they were saved under.
      </p>
      <div className="guide-table">
        <table>
          <thead>
            <tr>
              <th>Data sheet</th>
              <th>Edition</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {list.map((s) => {
              const st = STATUS_LABEL[sourceStatus(s.id)];
              return (
                <tr key={s.id}>
                  <td>
                    <strong>DS {s.id}</strong> {s.title}
                    {s.note && <div className="small muted">{s.note}</div>}
                  </td>
                  <td>{s.confirmed ? s.edition : "—"}</td>
                  <td>
                    <span className={`src-status ${st.cls}`}>{st.text}</span>
                    {s.checked && <div className="small muted">{fmtDate(s.checked)}</div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <h3>Criteria changes</h3>
      {CRITERIA_LOG.map((c, i) => (
        <div key={i} className="change">
          <p>
            <strong>{fmtDate(c.date)}</strong> · DS {c.dataSheets.join(", ")} — {c.summary}
          </p>
          <ul>
            {c.details.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}
