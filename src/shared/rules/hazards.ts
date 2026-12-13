import { fluesAdequate, IN_RACK_DESIGN, inRackDemand, inRackMaxIncrement, LITHIUM_ION, OPEN_FRAME, rackTypeFromDepth } from "../criteria";
import { storageCategory } from "../storage-tables";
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
    id: "rack-flue-spaces",
    title: "Racks qualify as open-frame (shelving and flue spaces)",
    dataSheet: "8-9",
    category: "Storage",
    severity: "high",
    run(m) {
      return m.areas
        .filter((a) => a.storage?.arrangement === "rack" && storageCategory(a) === "ds8-9")
        .map((a): Result => {
          const st = a.storage!;
          const rackType = st.rackType ?? (st.rackDepth_ft != null ? rackTypeFromDepth(st.rackDepth_ft) : null);
          const n = needs({ "storage.rackType": rackType, "storage.shelving": st.shelving }, a.name);
          if (n) return n;
          const solid = st.shelving === "solid";
          if (solid) {
            const n2 = needs({ "storage.solidShelfArea_ft2": st.solidShelfArea_ft2 }, a.name);
            if (n2) return n2;
          }
          const n3 = needs(
            {
              "storage.transverseFlue_in": st.transverseFlue_in,
              "storage.transverseFlueSpacing_ft": st.transverseFlueSpacing_ft,
              "storage.fluesAligned": st.fluesAligned,
              ...(rackType !== "single-row" ? { "storage.longitudinalFlue_in": st.longitudinalFlue_in } : {}),
            },
            a.name,
          );
          if (n3) return n3;
          const clause = fluesAdequate(rackType!, { transverse_in: st.transverseFlue_in!, spacing_ft: st.transverseFlueSpacing_ft!, longitudinal_in: st.longitudinalFlue_in, aligned: st.fluesAligned!, depth_ft: st.rackDepth_ft });
          const bigShelf = solid && st.solidShelfArea_ft2! > OPEN_FRAME.maxSolidShelf_ft2;
          const actual = `${rackType}; ${st.transverseFlue_in} in transverse flues every ${st.transverseFlueSpacing_ft} ft${st.fluesAligned ? ", aligned" : ", misaligned"}${rackType !== "single-row" ? `; ${st.longitudinalFlue_in} in longitudinal` : ""}${solid ? `; ${st.solidShelfArea_ft2} ft² solid shelves` : ""}`;
          const required = `Flue spaces per DS 8-9 ${rackType === "single-row" ? "2.2.3.2.2.2" : rackType === "double-row" ? "2.2.3.2.3.2" : "2.2.3.2.4.2"}; solid shelves ≤ ${OPEN_FRAME.maxSolidShelf_ft2} ft² (2.2.3.2.1.6); mesh or slatted shelves ≥ ${OPEN_FRAME.minShelfOpen_pct}% open`;
          if (clause && !bigShelf) return { status: "pass", location: a.name, message: `Rack is open-frame (${clause}).`, required, actual };
          const problems = [!clause && "flue spaces are too narrow or too far apart", bigShelf && `solid shelves are ${st.solidShelfArea_ft2} ft²`].filter(Boolean).join(" and ");
          if (st.inRackSprinklers && bigShelf && clause && st.solidShelfArea_ft2! <= OPEN_FRAME.inRackSolidShelf_ft2)
            return { status: "pass", location: a.name, message: `Solid shelves up to ${OPEN_FRAME.inRackSolidShelf_ft2} ft² are protected by in-rack sprinklers (DS 8-9 2.2.4.3.1.2); use the IRAS(E) arrangement.`, required, actual };
          return {
            status: "fail",
            location: a.name,
            message: `The rack is not open-frame: ${problems}. The ceiling-only designs in DS 8-9 Tables 7–11 assume open-frame racks.`,
            required,
            actual,
            recommendation: st.inRackSprinklers
              ? "Restore the flue spaces, or put in-rack sprinklers under every solid shelf (DS 8-9 2.3.4.6.8)."
              : "Keep transverse flues of at least 6 in vertically aligned (3 in at uprights) and longitudinal flues of 3 in (double-row) or 6 in (multiple-row), or treat the rack as solid-shelf and add in-rack sprinklers (DS 8-9 2.2.4.3).",
          };
        });
    },
  },
  {
    id: "in-rack-design",
    title: "In-rack sprinkler hydraulic design",
    dataSheet: "8-9",
    category: "Storage",
    severity: "high",
    run(m) {
      return m.areas
        .filter((a) => a.storage?.arrangement === "rack" && a.storage.inRackSprinklers)
        .map((a): Result => {
          const st = a.storage!;
          const n = needs({ "storage.commodity": st.commodity, "storage.inRackLevels": st.inRackLevels, "storage.storageAboveTopInRack_ft": st.storageAboveTopInRack_ft }, a.name);
          if (n) return n;
          if (st.storageAboveTopInRack_ft! > IN_RACK_DESIGN.maxStorageAboveTop_ft)
            return { status: "fail", location: a.name, message: `${st.storageAboveTopInRack_ft} ft of storage sits above the top in-rack level; DS 8-9 Table 12 covers at most 10 ft.`, required: "≤ 10 ft above the top in-rack level", actual: `${st.storageAboveTopInRack_ft} ft`, recommendation: "Add an in-rack level higher in the rack." };
          const d = inRackDemand(st.commodity!, st.inRackLevels!);
          const required = `${d.sprinklers} sprinklers${d.perLevel ? ` (${d.perLevel} on each of the 2 top levels)` : ""} at ≥ ${d.flow_gpm} gpm and ≥ ${d.minPressure_psi} psi each (DS 8-9 Table 12, 2.3.4.8.1.3)`;
          const n2 = needs({ "storage.inRackDesignSprinklers": st.inRackDesignSprinklers, "storage.inRackFlowPerSprinkler_gpm": st.inRackFlowPerSprinkler_gpm }, a.name);
          if (n2) return { ...n2, message: `${n2.message} Required: ${required}.` };
          const psi = st.inRackPressure_psi ?? (st.inRackKFactor ? (st.inRackFlowPerSprinkler_gpm! / st.inRackKFactor) ** 2 : null);
          const problems: string[] = [];
          if (st.inRackDesignSprinklers! < d.sprinklers) problems.push(`${st.inRackDesignSprinklers} sprinklers in the design (needs ${d.sprinklers})`);
          if (st.inRackFlowPerSprinkler_gpm! < d.flow_gpm - 1e-9) problems.push(`${st.inRackFlowPerSprinkler_gpm} gpm per sprinkler (needs ${d.flow_gpm})`);
          if (psi !== null && psi < d.minPressure_psi - 1e-9) problems.push(`${fmt(psi, 1)} psi at the remote sprinkler (needs ${d.minPressure_psi})`);
          if (st.inRackKFactor != null && st.inRackFlowPerSprinkler_gpm! > 30 && st.inRackKFactor < IN_RACK_DESIGN.minK_above30gpm) problems.push(`K${st.inRackKFactor} for more than 30 gpm (needs K8.0 or larger, 2.3.4.3.3)`);
          const actual = `${st.inRackDesignSprinklers} × ${st.inRackFlowPerSprinkler_gpm} gpm${psi !== null ? ` @ ${fmt(psi, 1)} psi` : ""}`;
          if (!problems.length) return { status: "pass", location: a.name, message: `In-rack design meets DS 8-9 Table 12 (${fmt(st.inRackDesignSprinklers! * st.inRackFlowPerSprinkler_gpm!)} gpm, balanced with the ceiling demand).`, required, actual };
          return { status: "fail", location: a.name, message: `In-rack design: ${problems.join("; ")}.`, required, actual, recommendation: `Design the in-rack system for ${required.replace(/ \(DS.*$/, "")}.` };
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
