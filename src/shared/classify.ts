/**
 * DS 8-1 (April 2014, interim revision October 2025) commodity classification, following the
 * data sheet's three steps: (1) the material and internal packaging (2.2.1–2.2.7, Fig. 2.2.7),
 * (2) the external packaging (2.2.8, Table 2.2.8.3), and (3) the pallet (2.2.9).
 */
import examples from "./data/ds8-1-examples.json";
import type { Storage } from "./model";

type Commodity = NonNullable<Storage["commodity"]>;

export type Level = "noncombustible" | "class-1" | "class-2" | "class-3" | "CUP" | "CEP" | "UUP" | "UEP";

export interface ClassifyInput {
  /** What the non-plastic part of the material is. */
  material: "noncombustible" | "cellulosic";
  /** Unexpanded plastic, % of the material and internal packing by weight or volume. */
  unexpandedPlastic_pct: number;
  /** Expanded (foam) plastic, % of the material and internal packing by volume. */
  expandedPlastic_pct: number;
  /** The expanded plastic is exposed or wraps the material (Fig. 2.2.5.1). */
  expandedExposed: boolean;
  /** The only plastic is negligible trim such as knobs or handles (2.2.2.1). */
  plasticTrimOnly: boolean;
  /** Empty plastic containers over 32 oz (1 L), not nested (2.2.6.1 C). */
  emptyPlasticContainers: boolean;
  packaging:
    | "none"
    | "single-carton"
    | "multi-carton"
    | "wood-box"
    | "metal-open-top"
    | "metal-closed"
    | "wood-crate"
    | "plastic-container"
    | "flexible-ibc";
  /** For plastic containers (Table 2.2.8.3). */
  container?: {
    sides: "solid" | "gridded";
    contents: "solids" | "liquids-in-bottles" | "liquids";
    volume_gal: number;
    wall_in: number;
  };
  pallet: "wood" | "fm-approved" | "plastic-unexpanded" | "plastic-expanded";
  /** Expanded plastic pallet's share of the pallet load by volume (2.2.9.3). */
  palletVolume_pct?: number;
  /** Lithium-ion batteries are classified under DS 8-1's li-ion guidance, not this flow. */
  lithiumIon?: boolean;
}

export interface Classification {
  level: Level;
  /** Value for the model's storage.commodity, or null when noncombustible. */
  commodity: Commodity | null;
  label: string;
  steps: { step: string; result: Level; basis: string; resultLabel?: string }[];
  warnings: string[];
}

export const LEVEL_LABEL: Record<Level, string> = {
  noncombustible: "Noncombustible",
  "class-1": "Class 1",
  "class-2": "Class 2",
  "class-3": "Class 3",
  CUP: "Class 4 / cartoned unexpanded plastic (CUP)",
  CEP: "Cartoned expanded plastic (CEP)",
  UUP: "Uncartoned unexpanded plastic (UUP)",
  UEP: "Uncartoned expanded plastic (UEP)",
};

const COMMODITY: Record<Level, Commodity | null> = {
  noncombustible: null,
  "class-1": "class-1-2",
  "class-2": "class-1-2",
  "class-3": "class-3",
  CUP: "cartoned-unexpanded-plastic",
  CEP: "cartoned-expanded-plastic",
  UUP: "uncartoned-unexpanded-plastic",
  UEP: "uncartoned-expanded-plastic",
};

/** Step 1 (Fig. 2.2.7): what the material and internal packing are. */
function materialStep(i: ClassifyInput, ep: number): { kind: "noncombustible" | "ordinary" | "UP" | "EP"; basis: string } {
  if (i.emptyPlasticContainers) return { kind: "EP", basis: "Empty plastic containers over 32 oz, not nested (2.2.6.1 C)" };
  const plastic = i.unexpandedPlastic_pct + ep;
  if (plastic > 5) {
    if (ep > 40) return { kind: "EP", basis: `More than 40% expanded plastic by volume (${ep}%, 2.2.6.1 A)` };
    if (ep > 20 && i.expandedExposed) return { kind: "EP", basis: `More than 20% expanded plastic, exposed or enveloping (${ep}%, 2.2.6.1 B)` };
    return { kind: "UP", basis: `More than 5% plastic (${plastic}%) without enough expanded plastic to be EP (2.2.5.1, Fig. 2.2.7)` };
  }
  if (i.material === "noncombustible" && (plastic === 0 || i.plasticTrimOnly))
    return { kind: "noncombustible", basis: plastic ? "Noncombustible with negligible plastic trim (2.2.2.1)" : "Noncombustible material (2.2.1.1)" };
  return {
    kind: "ordinary",
    basis: i.material === "cellulosic" ? "Cellulosic material such as wood, paper or natural textiles (2.2.4.1 A)" : `No more than 5% plastic (${plastic}%) (2.2.4.1 B)`,
  };
}

/** Table 2.2.8.3: products stored in plastic containers. */
function plasticContainer(i: ClassifyInput, material: Level): { level: Level; basis: string } | null {
  const c = i.container;
  if (!c) return null;
  if (c.contents === "solids") {
    if (material === "UEP" || material === "CEP") return { level: "UEP", basis: "UEP commodities in plastic containers (Table 2.2.8.3)" };
    if (material === "noncombustible" || material === "class-1")
      return c.volume_gal > 1
        ? { level: "UUP", basis: "Noncombustible solids in plastic containers over 1 gal (Table 2.2.8.3)" }
        : { level: "CUP", basis: "Noncombustible solids in plastic containers of 1 gal or less (Table 2.2.8.3)" };
    return { level: "UUP", basis: "Combustible UUP or lesser-hazard solids in plastic containers (Table 2.2.8.3)" };
  }
  if (c.contents === "liquids-in-bottles")
    return c.sides === "gridded"
      ? { level: "class-1", basis: "Bottles or jars of nonignitable liquids in gridded plastic containers (Table 2.2.8.3)" }
      : { level: "UUP", basis: "Bottles or jars of nonignitable liquids in solid plastic containers (Table 2.2.8.3)" };
  if (c.volume_gal <= 5) return { level: "class-1", basis: "Nonignitable liquids in plastic containers of 5 gal or less (Table 2.2.8.3)" };
  return c.wall_in >= 0.25
    ? { level: "UUP", basis: "Nonignitable liquids in plastic containers over 5 gal with walls ¼ in or thicker (Table 2.2.8.3)" }
    : { level: "class-2", basis: "Nonignitable liquids in plastic containers over 5 gal with walls thinner than ¼ in (Table 2.2.8.3)" };
}

/** 2.2.9.2. Noncombustible goods on a pallet start as Class 1 (2.2.2.1 A), so they go to Class 2. */
const UP_ONE: Partial<Record<Level, Level>> = { noncombustible: "class-2", "class-1": "class-2", "class-2": "class-3", "class-3": "CUP" };
const isPlastic = (l: Level) => l === "CUP" || l === "CEP" || l === "UUP" || l === "UEP";
const isEP = (l: Level) => l === "CEP" || l === "UEP";

export function classifyCommodity(i: ClassifyInput): Classification {
  const steps: Classification["steps"] = [];
  const warnings: string[] = [];
  if (i.lithiumIon) warnings.push("Lithium-ion batteries are not classified by this flow; use the lithium-ion guidance in DS 8-1 and DS 8-9 (the wood-crate reduction of 2.2.8.4 does not apply).");
  if (i.unexpandedPlastic_pct < 0 || i.expandedPlastic_pct < 0 || i.unexpandedPlastic_pct + i.expandedPlastic_pct > 100) warnings.push("Plastic percentages should be between 0 and 100 in total.");

  let ep = i.expandedPlastic_pct;
  // 2.2.9.3: a non-approved expanded plastic pallet counts towards the load's expanded plastic.
  const epPallet = i.pallet === "plastic-expanded" ? i.palletVolume_pct ?? null : null;
  if (i.pallet === "plastic-expanded" && epPallet === null) warnings.push("Enter the expanded plastic pallet's share of the pallet load by volume (2.2.9.3).");

  // Step 1
  const m = materialStep(i, ep);
  const cartoned = i.packaging === "single-carton" || i.packaging === "multi-carton";
  let level: Level =
    m.kind === "EP" ? (cartoned ? "CEP" : "UEP") : m.kind === "UP" ? (cartoned ? "CUP" : "UUP") : m.kind === "noncombustible" ? "noncombustible" : "class-3";
  steps.push({ step: "1. Material and internal packing", result: m.kind === "EP" ? "UEP" : m.kind === "UP" ? "UUP" : level, basis: m.basis, resultLabel: m.kind === "EP" ? "Expanded plastic (EP)" : m.kind === "UP" ? "Unexpanded plastic (UP)" : m.kind === "noncombustible" ? "Noncombustible" : "Class 3" });

  // Step 2: external packaging
  const plastic = m.kind === "EP" || m.kind === "UP";
  let pkgBasis = "";
  switch (i.packaging) {
    case "none":
      if (m.kind === "noncombustible") pkgBasis = "No packaging";
      else pkgBasis = plastic ? "No carton: uncartoned plastic (2.2.5.2 / 2.2.6.2)" : "No packaging: no change";
      break;
    case "single-carton":
      if (m.kind === "noncombustible") (level = "class-1"), (pkgBasis = "Noncombustible in single-layer corrugated cartons or paper wrapping (2.2.2.1 B)");
      else pkgBasis = plastic ? "Plastic in corrugated cartons: cartoned plastic (2.2.8.1)" : "Cartons do not change a Class 3 material";
      break;
    case "multi-carton":
    case "wood-box":
      if (m.kind === "noncombustible") (level = "class-2"), (pkgBasis = "Multiple-thickness cartons or wooden containers (2.2.3.1)");
      else pkgBasis = plastic ? "Plastic in corrugated cartons: cartoned plastic (2.2.8.1)" : "No change for a Class 3 material";
      if (i.packaging === "wood-box" && plastic) pkgBasis = "Not in corrugated cartons: uncartoned plastic (2.2.5.2 / 2.2.6.2); a closed solid crate at least ¼ in thick lowers it to Class 3 (2.2.8.4)";
      break;
    case "metal-open-top":
      if (plastic) (level = "class-3"), (pkgBasis = "Plastic in a five-sided open-top solid metal container (2.2.8.2)");
      else pkgBasis = "Solid metal containers do not raise the class (2.2.8.2)";
      break;
    case "metal-closed":
      if (plastic) (level = "class-1"), (pkgBasis = "Plastic in a closed solid metal container (2.2.8.2)");
      else pkgBasis = "Solid metal containers do not raise the class (2.2.8.2)";
      break;
    case "wood-crate":
      if (plastic && !i.lithiumIon) (level = "class-3"), (pkgBasis = "Plastic in a closed solid wooden crate at least ¼ in thick (2.2.8.4)");
      else if (m.kind === "noncombustible") (level = "class-2"), (pkgBasis = "Solid wooden box (2.2.3.1)");
      else pkgBasis = "No change";
      break;
    case "flexible-ibc":
      if (m.kind === "noncombustible") (level = "class-1"), (pkgBasis = "Combustible flexible IBC holding inert free-flowing material (2.2.8.6)");
      else if (m.kind === "UP") (level = "CUP"), (pkgBasis = "Combustible flexible IBC holding free-flowing unexpanded plastic (2.2.8.6)");
      else pkgBasis = "Flexible IBC: classify by the contents";
      break;
    case "plastic-container": {
      const pc = plasticContainer(i, m.kind === "EP" ? "UEP" : m.kind === "UP" ? "UUP" : level);
      if (pc) (level = pc.level), (pkgBasis = pc.basis);
      else warnings.push("Describe the plastic container (sides, contents, volume, wall thickness) to apply Table 2.2.8.3.");
      break;
    }
  }
  steps.push({ step: "2. External packaging", result: level, basis: pkgBasis });

  // Step 3: pallet
  let palletBasis: string;
  if (i.pallet === "wood" || i.pallet === "fm-approved") {
    if (level === "noncombustible") (level = "class-1"), (palletBasis = "Noncombustible material on wood or FM Approved pallets is Class 1 (2.2.2.1 A, 2.2.9.1)");
    else palletBasis = "Wood or FM Approved pallet: no increase (2.2.9.1)";
  } else if (i.pallet === "plastic-unexpanded") {
    if (isPlastic(level)) palletBasis = "Plastic commodity on an unexpanded plastic pallet: no increase (2.2.9.2)";
    else {
      const from = level;
      level = UP_ONE[level] ?? level;
      palletBasis = `Non-FM Approved plastic pallet raises the class one level: ${LEVEL_LABEL[from]} → ${LEVEL_LABEL[level]} (2.2.9.2)`;
    }
  } else {
    if (isEP(level)) palletBasis = "Expanded plastic commodity on an expanded plastic pallet: no increase (2.2.9.3)";
    else if (epPallet !== null) {
      // Following the 2.2.9.3 example, a pallet of 15% of the load by volume makes the commodity EP.
      ep = i.expandedPlastic_pct + epPallet;
      if (epPallet >= 15 || ep > 40) {
        level = cartoned ? "CEP" : "UEP";
        palletBasis = `Expanded plastic pallet is ${epPallet}% of the load by volume: treated as expanded plastic (2.2.9.3)`;
      } else {
        const again = materialStep({ ...i, expandedExposed: true }, ep);
        if (again.kind === "UP" && !isPlastic(level)) level = cartoned ? "CUP" : "UUP";
        palletBasis = `Expanded plastic pallet adds ${epPallet}% expanded plastic by volume (2.2.9.3): ${again.basis}`;
      }
    } else palletBasis = "Expanded plastic pallet: its volume share is needed (2.2.9.3)";
  }
  steps.push({ step: "3. Pallet", result: level, basis: palletBasis });

  return { level, commodity: COMMODITY[level], label: LEVEL_LABEL[level], steps, warnings };
}

export interface CommodityExample {
  item: number;
  category: string;
  material: string;
  class: string;
}

/** DS 8-1 Table 2.3: examples of material classification. */
export const COMMODITY_EXAMPLES: CommodityExample[] = examples.rows;

/** Map a Table 2.3 class to the model's commodity, where it maps to one. "UP"/"EP" depend on cartons. */
export function exampleCommodity(cls: string, cartoned: boolean): Commodity | null {
  const m = /^(Class [1-4]|Noncombustible|UUP|UEP|CUP|CEP|UP|EP)\b/.exec(cls);
  if (!m) return null;
  const level: Record<string, Level> = {
    "Class 1": "class-1",
    "Class 2": "class-2",
    "Class 3": "class-3",
    "Class 4": "CUP",
    Noncombustible: "noncombustible",
    UUP: "UUP",
    UEP: "UEP",
    CUP: "CUP",
    CEP: "CEP",
    UP: cartoned ? "CUP" : "UUP",
    EP: cartoned ? "CEP" : "UEP",
  };
  return COMMODITY[level[m[1]]];
}

/** Search Table 2.3 by words (all must appear in the material or category). */
export function searchExamples(query: string, limit = 12): CommodityExample[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return COMMODITY_EXAMPLES.filter((e) => {
    const t = `${e.material} ${e.category}`.toLowerCase();
    return words.every((w) => t.includes(w));
  }).slice(0, limit);
}
