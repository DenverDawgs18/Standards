import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseIfc } from "../src/shared/importers/ifc";
import { evaluateSite, normalizeSite, splitModel, uniqueNames } from "../src/shared/site";

const sample = (f: string) => readFileSync(new URL(`../samples/${f}`, import.meta.url), "utf8");

/** The sample plant with the paint store moved into a second IfcBuilding. */
function twoBuildings() {
  return sample("small-plant.ifc")
    .replace("#60=IFCRELAGGREGATES('2mQfNleNjknin0DI2JXJq4',$,$,$,#11,(#20,#21,#22));", () => "#60=IFCRELAGGREGATES('2mQfNleNjknin0DI2JXJq4',$,$,$,#11,(#20,#21));")
    .replace("#340=IFCRELAGGREGATES('30WY3M0iqd8uokkhsTEXp$',$,$,$,#1,(#10));", () => "#340=IFCRELAGGREGATES('30WY3M0iqd8uokkhsTEXp$',$,$,$,#1,(#10,#900));")
    .replace(
      /ENDSEC;\s*END-ISO-10303-21;/,
      () => `#900=IFCBUILDING('2FCZDorxHDT8NI01kdXi9Q',$,'Paint Store Building',$,$,$,$,$,.ELEMENT.,$,$,$);
#901=IFCBUILDINGSTOREY('0KTJ6h0zH3HfK8Y1kW8P7A',$,'Ground',$,$,$,$,$,.ELEMENT.,0.);
#902=IFCRELAGGREGATES('0DFreHwWypbUT3JL$Hcu01',$,$,$,#900,(#901));
#903=IFCRELAGGREGATES('0DFreHwWypbUT3JL$Hcu02',$,$,$,#901,(#22));
ENDSEC;
END-ISO-10303-21;`,
    );
}

describe("multi-building sites", () => {
  it("groups IFC spaces by IfcBuilding and splits them into buildings", () => {
    const r = parseIfc(twoBuildings());
    expect(r.buildings?.map((b) => b.name)).toEqual(["Lakeside Components Plant", "Paint Store Building"]);
    expect([...r.buildings![1].ids]).toEqual(["space-22"]);
    const [a, b] = splitModel(r.model, r.buildings!);
    expect(a.areas.map((x) => x.id)).toEqual(["space-20", "space-21"]);
    expect(b.areas.map((x) => x.id)).toEqual(["space-22"]);
    expect(b.waterSupply).toEqual(a.waterSupply);
    expect(parseIfc(sample("small-plant.ifc")).buildings).toBeUndefined();
  });

  it("reads a site file and rolls up the buildings", () => {
    const dc = JSON.parse(sample("distribution-center.json"));
    const office = JSON.parse(sample("office-compliant.json"));
    const res = normalizeSite({ name: "Campus", buildings: [dc, office] })!;
    expect(res.issues).toEqual([]);
    const rep = evaluateSite(res.site);
    expect(rep.buildings).toHaveLength(2);
    expect(rep.verdict).toBe("non-compliant");
    expect(rep.score).toBe(Math.min(...rep.buildings.map((b) => b.report.score)));
    expect(rep.counts.fail).toBe(rep.buildings.reduce((t, b) => t + b.report.counts.fail, 0));
    expect(rep.governing?.building).toBe(dc.name);
    expect(normalizeSite(dc)).toBeNull();
  });

  it("keeps building names unique", () => {
    const dc = normalizeSite({ buildings: [JSON.parse(sample("distribution-center.json"))] })!.site.buildings[0];
    expect(uniqueNames([dc, dc]).map((b) => b.name)).toEqual([dc.name, `${dc.name} (2)`]);
  });
});
