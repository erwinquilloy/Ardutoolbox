import type { Flavor, Vehicle } from "../firmware/detect";

/** Where each flavor's parameter metadata (apm.pdef.json format) comes from. */
export const UPSTREAM_PDEF = (v: Vehicle) =>
  `https://autotest.ardupilot.org/Parameters/Ardu${v}/apm.pdef.json`;

// TODO: set once the Stratos metadata location is known (repo path or URL).
export const STRATOS_PDEF: string | undefined = undefined;

export function metadataUrl(flavor: Flavor, vehicle: Vehicle): string | undefined {
  if (flavor === "stratos") return STRATOS_PDEF ?? UPSTREAM_PDEF(vehicle); // fall back to upstream
  if (flavor === "upstream" && vehicle !== "Unknown") return UPSTREAM_PDEF(vehicle);
  return undefined;
}
