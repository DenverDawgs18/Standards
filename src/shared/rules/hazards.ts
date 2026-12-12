import { inRackMaxIncrement, LITHIUM_ION } from "../criteria";
import type { Rule } from "../types";
import { fmt, needs, type Result } from "./helpers";

/** Rules added for in-rack sprinklers, draft curtains, roof-mounted solar and lithium-ion batteries. */
export const hazardRules: Rule[] = [
  {
    id: "in-rack-vertical-spacing",
    title: "In-rack sprinkler levels close enough together",
    dataSheet: "8-9",
    category: "Storage",
    severity: "high",
    run(m) {
      return m.areas
        .filter((a) => a.storage?.arrangement === "rack" && a.storage.inRackSprinklers)
        .map((a): Result => {
          const st = a.storage!;
          const n = needs({ "storage.inRackVerticalSpacing_ft": st.inRackVerticalSpacing_ft }, a.name);
          if (n) return n;
          const max = inRackMaxIncrement(st.commodity);
          const required = `≤ ${max} ft between in-rack levels (DS 8-9 Fig. 15${st.commodity ? "" : ", commodity unknown"})`;
          const actual = `${st.inRackVerticalSpacing_ft} ft`;
          if (st.inRackVerticalSpacing_ft! <= max) return { status: "pass", location: a.name, message: "In-rack levels are close enough together.", required, actual };
          const levels = st.height_ft ? Math.ceil(st.height_ft / max) - 1 : null;
          return {
            status: "fail",
            location: a.name,
            message: `In-rack sprinkler levels are ${st.inRackVerticalSpacing_ft} ft apart.`,
            required,
            actual,
            recommendation: `Add in-rack levels so no tier of storage is more than ${max} ft from one${levels ? ` (about ${levels} levels for ${st.height_ft} ft of storage)` : ""}.`,
          };
        });
    },
  },
  {
    id: "draft-curtains",
    title: "Draft curtains only where sprinkler types meet",
    dataSheet: "2-0",
    category: "Sprinkler protection",
    severity: "medium",
    run(m) {
      const sprinklered = m.areas.filter((a) => a.sprinklered && a.sprinkler?.sprinklerType);
      const esfr = sprinklered.filter((a) => a.sprinkler!.sprinklerType === "esfr");
      if (!esfr.length) return [];
      const other = sprinklered.filter((a) => a.sprinkler!.sprinklerType !== "esfr");
      const curtains = m.systems.draftCurtains;
      if (other.length) {
        const n = needs({ "systems.draftCurtains": curtains });
        if (n) return [n];
        return [
          curtains
            ? { status: "pass", message: "Draft curtains are provided between the ESFR area and areas with other sprinklers." }
            : {
                status: "fail",
                message: `ESFR sprinklers in ${esfr.map((a) => a.name).join(", ")} adjoin areas with other sprinkler types (${other.map((a) => a.name).join(", ")}) without a draft curtain.`,
                required: "A draft curtain (or fire wall) where ESFR meets other sprinkler types",
                actual: "None",
                recommendation: "Install a noncombustible draft curtain at the boundary, or extend the same sprinkler type across both areas.",
              },
        ];
      }
      if (curtains)
        return [
          {
            status: "warning",
            message: "Draft curtains in an all-ESFR building can delay sprinkler operation and spread the fire's heat to more heads.",
            recommendation: "Remove draft curtains within the ESFR area; keep them only where ESFR meets another sprinkler type.",
          },
        ];
      return [];
    },
  },
  {
    id: "roof-solar",
    title: "Roof-mounted solar panels FM Approved for the roof",
    dataSheet: "1-15",
    category: "Construction",
    severity: "high",
    run(m) {
      const r = m.construction.roof;
      if (!r.solarPanels) return [];
      const n = needs({ "construction.roof.solarFmApproved": r.solarFmApproved, "construction.roof.fmApprovedAssembly": r.fmApprovedAssembly });
      if (n) return [n];
      const problems: string[] = [];
      if (!r.solarFmApproved) problems.push("the PV modules and mounting are not FM Approved");
      if (!r.fmApprovedAssembly) problems.push("the roof is not an FM Approved Class 1 assembly");
      if (!problems.length) return [{ status: "pass", message: "Roof-mounted PV and roof assembly are FM Approved." }];
      return [
        {
          status: "fail",
          message: `Roof-mounted solar: ${problems.join(" and ")}.`,
          required: "FM Approved PV modules and mounting on an FM Approved Class 1 roof",
          actual: problems.join("; "),
          recommendation: "Use FM Approved PV modules and racking rated for this roof, and an FM Approved Class 1 roof cover under the array.",
        },
      ];
    },
  },
  {
    id: "lithium-ion",
    title: "Lithium-ion batteries separated and sprinklered",
    dataSheet: "5-33",
    category: "Special hazards",
    severity: "high",
    run(m) {
      return m.areas
        .filter((a) => a.lithiumIon && a.lithiumIon !== "none")
        .map((a): Result => {
          if (a.lithiumIon === "energy-storage-system") {
            const n = needs({ sprinklered: a.sprinklered, lithiumIonCutoffRating_hr: a.lithiumIonCutoffRating_hr, smokeDetection: a.smokeDetection }, a.name);
            if (n) return n;
            const L = LITHIUM_ION;
            const s = a.sprinkler;
            const problems: string[] = [];
            if (!a.sprinklered) problems.push("not sprinklered");
            if (a.lithiumIonCutoffRating_hr! < L.essCutoff_hr) problems.push(`enclosed by a ${a.lithiumIonCutoffRating_hr} hr cutoff (2.3.4.2)`);
            if (!a.smokeDetection) problems.push("no smoke detection (2.4.3)");
            if (a.sprinklered && s?.designDensity_gpm_ft2 != null && s.designDensity_gpm_ft2 < L.essDensity_gpm_ft2 - 1e-9)
              problems.push(`designed for ${s.designDensity_gpm_ft2} gpm/ft² rather than ${L.essDensity_gpm_ft2} (2.4.1)`);
            if (a.sprinklered && s?.designArea_ft2 != null && a.floorArea_ft2 != null && s.designArea_ft2 < a.floorArea_ft2 - 1e-6)
              problems.push(`design area ${fmt(s.designArea_ft2)} ft² is less than the room (${fmt(a.floorArea_ft2)} ft²; 2.4.1)`);
            const required = `${L.essCutoff_hr} hr cutoff room, smoke detection, sprinklers at ${L.essDensity_gpm_ft2} gpm/ft² over the whole room plus ${L.essHose_gpm} gpm hose`;
            const actual = `${a.sprinklered ? "Sprinklered" : "Unsprinklered"}${s?.designDensity_gpm_ft2 != null ? ` at ${s.designDensity_gpm_ft2} gpm/ft² over ${fmt(s.designArea_ft2 ?? 0)} ft²` : ""}, ${a.lithiumIonCutoffRating_hr} hr, ${a.smokeDetection ? "smoke detection" : "no smoke detection"}`;
            if (!problems.length) return { status: "pass", location: a.name, message: "Battery energy storage room is cut off, detected and sprinklered.", required, actual };
            return {
              status: "fail",
              location: a.name,
              message: `Lithium-ion energy storage system: ${problems.join("; ")}.`,
              required,
              actual,
              recommendation: `Put the ESS in a ${LITHIUM_ION.essCutoff_hr} hr room with smoke detection and sprinklers at ${LITHIUM_ION.essDensity_gpm_ft2} gpm/ft² over the room; allow ${LITHIUM_ION.minutesPerRack} min of water per adjacent rack (DS 5-33 2.4.2).`,
            };
          }
          if (!a.sprinklered)
            return {
              status: "fail",
              location: a.name,
              message: `Lithium-ion ${a.lithiumIon === "charging" ? "charging" : "battery storage"} in an unsprinklered area.`,
              recommendation: "Sprinkler the area; lithium-ion batteries can reignite and need sustained water.",
            };
          return {
            status: "warning",
            location: a.name,
            message:
              a.lithiumIon === "storage"
                ? "Lithium-ion batteries are a high-hazard commodity; general storage sprinkler designs may not control a battery fire."
                : "Lithium-ion charging area: keep chargers away from combustible storage.",
            recommendation:
              a.lithiumIon === "storage"
                ? "Confirm the protection with DS 8-1 / 8-9 for lithium-ion storage, or segregate the batteries in a cut-off room."
                : "Keep charging stations at least 5 ft from combustibles, or in a cut-off room.",
          };
        });
    },
  },
];
