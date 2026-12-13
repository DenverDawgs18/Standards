import { describe, expect, it } from "vitest";
import { classifyCommodity, type ClassifyInput } from "../src/shared/classify";

const base: ClassifyInput = {
  material: "noncombustible",
  unexpandedPlastic_pct: 0,
  expandedPlastic_pct: 0,
  expandedExposed: false,
  plasticTrimOnly: false,
  emptyPlasticContainers: false,
  packaging: "none",
  pallet: "wood",
};
const c = (o: Partial<ClassifyInput>) => classifyCommodity({ ...base, ...o });

describe("DS 8-1 commodity classification", () => {
  it("2.2.2–2.2.4: noncombustible, cartons, multi-wall cartons and cellulosics", () => {
    expect(c({}).level).toBe("class-1");
    expect(c({ packaging: "single-carton" }).level).toBe("class-1");
    expect(c({ packaging: "multi-carton" }).level).toBe("class-2");
    expect(c({ material: "cellulosic", packaging: "single-carton" }).level).toBe("class-3");
    expect(c({ unexpandedPlastic_pct: 4, packaging: "single-carton" }).level).toBe("class-3");
    expect(c({ unexpandedPlastic_pct: 2, plasticTrimOnly: true, packaging: "single-carton" }).level).toBe("class-1");
  });
  it("Fig. 2.2.7: unexpanded vs expanded plastic, cartoned or not", () => {
    expect(c({ unexpandedPlastic_pct: 10, packaging: "single-carton" }).level).toBe("CUP");
    expect(c({ unexpandedPlastic_pct: 10 }).level).toBe("UUP");
    expect(c({ expandedPlastic_pct: 30, packaging: "single-carton" }).level).toBe("CUP");
    expect(c({ expandedPlastic_pct: 30, expandedExposed: true, packaging: "single-carton" }).level).toBe("CEP");
    expect(c({ expandedPlastic_pct: 45 }).level).toBe("UEP");
    expect(c({ emptyPlasticContainers: true, packaging: "single-carton" }).level).toBe("CEP");
    expect(c({ unexpandedPlastic_pct: 10, packaging: "single-carton" }).commodity).toBe("cartoned-unexpanded-plastic");
  });
  it("2.2.8: metal containers, crates and flexible IBCs lower plastic commodities", () => {
    expect(c({ unexpandedPlastic_pct: 80, packaging: "metal-open-top" }).level).toBe("class-3");
    expect(c({ expandedPlastic_pct: 80, packaging: "metal-closed" }).level).toBe("class-1");
    expect(c({ unexpandedPlastic_pct: 80, packaging: "wood-crate" }).level).toBe("class-3");
    expect(c({ unexpandedPlastic_pct: 80, packaging: "flexible-ibc" }).level).toBe("CUP");
  });
  it("Table 2.2.8.3: products in plastic containers", () => {
    const pc = (container: NonNullable<ClassifyInput["container"]>, o: Partial<ClassifyInput> = {}) => c({ packaging: "plastic-container", container, ...o }).level;
    expect(pc({ sides: "solid", contents: "solids", volume_gal: 2, wall_in: 0.1 })).toBe("UUP");
    expect(pc({ sides: "solid", contents: "solids", volume_gal: 1, wall_in: 0.1 })).toBe("CUP");
    expect(pc({ sides: "gridded", contents: "solids", volume_gal: 1, wall_in: 0.1 }, { expandedPlastic_pct: 50 })).toBe("UEP");
    expect(pc({ sides: "gridded", contents: "liquids-in-bottles", volume_gal: 10, wall_in: 0.1 })).toBe("class-1");
    expect(pc({ sides: "solid", contents: "liquids-in-bottles", volume_gal: 10, wall_in: 0.1 })).toBe("UUP");
    expect(pc({ sides: "solid", contents: "liquids", volume_gal: 5, wall_in: 0.3 })).toBe("class-1");
    expect(pc({ sides: "solid", contents: "liquids", volume_gal: 55, wall_in: 0.25 })).toBe("UUP");
    expect(pc({ sides: "solid", contents: "liquids", volume_gal: 55, wall_in: 0.2 })).toBe("class-2");
  });
  it("2.2.9: plastic pallets", () => {
    expect(c({ packaging: "single-carton", pallet: "plastic-unexpanded" }).level).toBe("class-2");
    expect(c({ material: "cellulosic", pallet: "plastic-unexpanded" }).level).toBe("CUP");
    expect(c({ unexpandedPlastic_pct: 10, pallet: "plastic-unexpanded" }).level).toBe("UUP");
    expect(c({ material: "cellulosic", packaging: "single-carton", pallet: "plastic-expanded", palletVolume_pct: 15 }).level).toBe("CEP");
    expect(c({ material: "cellulosic", pallet: "plastic-expanded" }).warnings.join(" ")).toMatch(/share/);
  });
});

describe("DS 8-1 Table 2.3 examples", () => {
  it("has all 210 items and finds them by words", async () => {
    const { COMMODITY_EXAMPLES, searchExamples, exampleCommodity } = await import("../src/shared/classify");
    expect(COMMODITY_EXAMPLES.map((e) => e.item)).toEqual(Array.from({ length: 210 }, (_, i) => i + 1));
    const pet = searchExamples("PET bottles empty");
    expect(pet.find((e) => e.item === 40)?.class).toBe("CUP");
    expect(COMMODITY_EXAMPLES[0]).toMatchObject({ category: "Batteries", class: "Class 1" });
    expect(exampleCommodity("Class 2", false)).toBe("class-1-2");
    expect(exampleCommodity("UP", true)).toBe("cartoned-unexpanded-plastic");
    expect(exampleCommodity("EP", false)).toBe("uncartoned-expanded-plastic");
    expect(exampleCommodity("See Data Sheet 7-112.", false)).toBeNull();
  });
});
