// Writes samples/warehouse-plan.pdf: a small vector floor plan at 1/16" = 1'-0",
// drawn the way CAD exports usually are (closed room outlines, wall lines,
// door swings, dimension text), for testing the PDF floor plan import.
import { writeFileSync } from "node:fs";

const FT = 72 / 16; // points per foot at 1/16" = 1'-0"
const p = (ft) => (ft * FT).toFixed(2);
const rect = (x, y, w, h) => `${p(x)} ${p(y)} ${p(w)} ${p(h)} re S`;
const poly = (pts) => pts.map(([x, y], i) => `${p(x)} ${p(y)} ${i ? "l" : "m"}`).join(" ") + " h S";
const text = (x, y, s, size = 9) => `BT /F1 ${size} Tf ${p(x)} ${p(y)} Td (${s}) Tj ET`;
const centred = (x, y, s, size = 9) => text(x - (s.length * size * 0.27) / FT, y, s, size);

const ops = [
  "q 1 0 0 1 72 90 cm", // drawing offset from the sheet corner
  "1.6 w",
  rect(0, 0, 240, 140), // exterior wall
  "0.5 w",
  poly([[0, 0], [160, 0], [160, 140], [0, 140]]),
  poly([[160, 80], [240, 80], [240, 140], [160, 140]]),
  poly([[160, 0], [200, 0], [200, 40], [160, 40]]),
  poly([[160, 40], [200, 40], [200, 80], [160, 80]]),
  poly([[200, 0], [240, 0], [240, 80], [200, 80]]),
  // door swings (curves) and a dimension line, which aren't rooms
  `${p(160)} ${p(100)} m ${p(163)} ${p(100)} ${p(166)} ${p(103)} ${p(166)} ${p(106)} c S`,
  `${p(0)} ${p(-8)} m ${p(240)} ${p(-8)} l S`,
  centred(80, 70, "STORAGE"),
  centred(200, 110, "OFFICE"),
  centred(180, 20, "ELECTRICAL", 7),
  centred(180, 60, "LAB"),
  centred(220, 40, "SHIPPING", 7),
  centred(120, -14, "240'-0\""),
  "Q",
  text(36 / FT, 40 / FT, "FIRST FLOOR PLAN   SCALE: 1/16\" = 1'-0\"", 10),
];
const content = ops.join("\n").replace(/"/g, '"');
const objs = [
  "<< /Type /Catalog /Pages 2 0 R >>",
  "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1224 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
  `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
  "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
];
let pdf = "%PDF-1.4\n";
const offsets = objs.map((o, i) => {
  const at = Buffer.byteLength(pdf);
  pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  return at;
});
const xref = Buffer.byteLength(pdf);
pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
writeFileSync(new URL("../samples/warehouse-plan.pdf", import.meta.url), pdf);
console.log("wrote samples/warehouse-plan.pdf", pdf.length, "bytes");
