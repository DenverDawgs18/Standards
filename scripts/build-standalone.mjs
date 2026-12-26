// Builds the app as one self-contained HTML file (no server), for hosting as a
// static page.
// Usage: node scripts/build-standalone.mjs [output.html] [--offline]
// --offline adds a security policy that forbids every network request, for the copy people
// download and open from their own disk.
import { build } from "vite";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const offline = args.includes("--offline");
const out = path.resolve(args.find((a) => !a.startsWith("--")) ?? "dist-standalone/fm-standards-checker.html");
const tmp = mkdtempSync(path.join(tmpdir(), "fm-standalone-"));
process.env.VITE_STANDALONE = "1";
await build({ configFile: path.resolve("vite.config.ts"), base: "./", logLevel: "warn", build: { outDir: tmp, emptyOutDir: true, assetsInlineLimit: 100_000_000, rollupOptions: { output: { inlineDynamicImports: true } } } });

const assets = path.join(tmp, "assets");
const files = readdirSync(assets);
const js = files.filter((f) => f.endsWith(".js")).map((f) => readFileSync(path.join(assets, f), "utf8").replace(/<\/script/gi, "<\\/script")).join("\n");
const css = files.filter((f) => f.endsWith(".css")).map((f) => readFileSync(path.join(assets, f), "utf8")).join("\n");

// connect-src allows only data: and blob: (the built-in samples), so fetch() to any server fails.
const csp = offline
  ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src data: blob:; worker-src blob:; form-action 'none'; base-uri 'none'">\n`
  : "";
const html = `${offline ? "<!DOCTYPE html>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n" : ""}${csp}<title>FM Standards Checker${offline ? " (offline copy)" : ""}</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style>${css}</style>
<div id="root"></div>
<script type="module">${js}</script>
`;
writeFileSync(out, html);
rmSync(tmp, { recursive: true, force: true });
console.log(`Wrote ${out} (${(html.length / 1024).toFixed(0)} KB)`);
