import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "../src/web/components/Guide";

describe("guide markdown parser", () => {
  it("parses the user guide, including level-4 headings", () => {
    const blocks = parse(readFileSync(new URL("../docs/user-guide.md", import.meta.url), "utf8"));
    expect(blocks.some((b) => b.kind === "h" && b.level === 4 && b.text === "In-rack sprinklers")).toBe(true);
  });

  it("never stalls on a line no rule recognises", () => {
    const blocks = parse("##### five\n#nospace\ntext");
    expect(blocks.length).toBeGreaterThan(0);
  });
});
