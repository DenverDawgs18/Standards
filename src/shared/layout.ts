import { SPACING } from "./criteria";
import type { Area, HazardCategory, Sprinkler } from "./model";

export interface SprinklerLayout {
  width_ft: number;
  length_ft: number;
  /** True when the room size was not known and a square of the floor area was assumed. */
  assumedSquare: boolean;
  columns: number;
  rows: number;
  spacingX_ft: number;
  spacingY_ft: number;
  coverage_ft2: number;
  positions: { x_ft: number; y_ft: number }[];
  limits: { minSpacing_ft: number; maxSpacing_ft: number; maxCoverage_ft2: number };
}

/** DS 2-0 spacing limits for a sprinkler type, hazard and ceiling height. */
export function spacingLimits(type: NonNullable<Sprinkler["sprinklerType"]>, hazard: HazardCategory, ceiling_ft: number | null) {
  const lim = SPACING[type];
  let maxSpacing: number = lim.maxSpacing_ft;
  if ("highCeiling_ft" in lim && (ceiling_ft ?? 0) > lim.highCeiling_ft) maxSpacing = lim.maxSpacingHighCeiling_ft;
  return { minSpacing_ft: lim.minSpacing_ft as number, maxSpacing_ft: maxSpacing, maxCoverage_ft2: lim.maxCoverage_ft2[hazard] as number };
}

/**
 * Rectangular grid that keeps every sprinkler within the spacing and coverage
 * limits, with half a spacing between the outer rows and the walls.
 */
export function layoutSprinklers(area: Area, limits: SprinklerLayout["limits"]): SprinklerLayout | null {
  let w = area.width_ft;
  let l = area.length_ft;
  let assumedSquare = false;
  if (!(w && l)) {
    if (!area.floorArea_ft2) return null;
    w = l = Math.sqrt(area.floorArea_ft2);
    assumedSquare = true;
  }
  const target = Math.min(limits.maxSpacing_ft, Math.sqrt(limits.maxCoverage_ft2));
  let columns = Math.max(1, Math.ceil(w / target - 1e-9));
  let rows = Math.max(1, Math.ceil(l / target - 1e-9));
  // Coverage can still exceed the limit when one side is short; add lines until it fits.
  while ((w / columns) * (l / rows) > limits.maxCoverage_ft2 + 1e-9) {
    if (w / columns >= l / rows) columns++;
    else rows++;
  }
  const spacingX = w / columns;
  const spacingY = l / rows;
  const positions: SprinklerLayout["positions"] = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) positions.push({ x_ft: round(spacingX * (i + 0.5)), y_ft: round(spacingY * (j + 0.5)) });
  return {
    width_ft: round(w),
    length_ft: round(l),
    assumedSquare,
    columns,
    rows,
    spacingX_ft: round(spacingX),
    spacingY_ft: round(spacingY),
    coverage_ft2: round(spacingX * spacingY),
    positions,
    limits,
  };
}

const round = (n: number) => Math.round(n * 10) / 10;
