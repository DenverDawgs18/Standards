import { Fragment, type ReactNode } from "react";
import guide from "../../../docs/user-guide.md?raw";
import { Sources } from "./Sources";

type Block =
  | { kind: "h"; level: number; text: string }
  | { kind: "p"; text: string }
  | { kind: "ul" | "ol"; items: string[] }
  | { kind: "table"; head: string[]; rows: string[][] };

/** Just enough Markdown for docs/user-guide.md: headings, paragraphs, lists, tables, bold and code. */
export function parse(md: string): Block[] {
  const blocks: Block[] = [];
  const lines = md.split("\n");
  const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  for (let i = 0; i < lines.length; ) {
    const l = lines[i];
    const h = /^(#{1,4})\s+(.*)$/.exec(l);
    if (!l.trim()) i++;
    else if (h) {
      blocks.push({ kind: "h", level: h[1].length, text: h[2] });
      i++;
    } else if (l.startsWith("|")) {
      const head = cells(l);
      const rows: string[][] = [];
      for (i += 2; i < lines.length && lines[i].startsWith("|"); i++) rows.push(cells(lines[i]));
      blocks.push({ kind: "table", head, rows });
    } else if (/^(- |\d+\. )/.test(l)) {
      const kind = l.startsWith("- ") ? "ul" : "ol";
      const items: string[] = [];
      for (; i < lines.length && /^(- |\d+\. )/.test(lines[i]); i++) items.push(lines[i].replace(/^(- |\d+\. )/, ""));
      blocks.push({ kind, items });
    } else {
      // Always take the first line, so a line no other branch accepts can't stall the loop.
      const para: string[] = [l];
      for (i++; i < lines.length && lines[i].trim() && !/^(#|\||- |\d+\. )/.test(lines[i]); i++) para.push(lines[i]);
      blocks.push({ kind: "p", text: para.join(" ") });
    }
  }
  return blocks;
}

function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) =>
    part.startsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part.startsWith("`") ? <code key={i}>{part.slice(1, -1)}</code> : <Fragment key={i}>{part}</Fragment>,
  );
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const BLOCKS = parse(guide);

export function Guide() {
  const sections = BLOCKS.filter((b): b is Extract<Block, { kind: "h" }> => b.kind === "h" && b.level === 2);
  return (
    <section className="guide">
      <nav className="guide-toc" aria-label="Guide contents">
        <p className="small muted">Contents</p>
        <ul>
          {sections.map((s) => (
            <li key={s.text}>
              <a href={`#${slug(s.text)}`}>{s.text}</a>
            </li>
          ))}
          <li>
            <a href="#criteria-sources">Criteria sources</a>
          </li>
        </ul>
      </nav>
      <article className="guide-body card">
        {BLOCKS.map((b, i) => {
          if (b.kind === "h") {
            const Tag = `h${b.level + 1}` as "h2" | "h3" | "h4" | "h5";
            return (
              <Tag key={i} id={b.level === 2 ? slug(b.text) : undefined}>
                {b.text}
              </Tag>
            );
          }
          if (b.kind === "p") return <p key={i}>{inline(b.text)}</p>;
          if (b.kind === "table")
            return (
              <div key={i} className="guide-table">
                <table>
                  <thead>
                    <tr>
                      {b.head.map((c, j) => (
                        <th key={j}>{inline(c)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j}>
                        {r.map((c, k) => (
                          <td key={k}>{inline(c)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          const List = b.kind;
          return (
            <List key={i}>
              {b.items.map((it, j) => (
                <li key={j}>{inline(it)}</li>
              ))}
            </List>
          );
        })}
        <Sources />
      </article>
    </section>
  );
}
