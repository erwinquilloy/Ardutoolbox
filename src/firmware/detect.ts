/**
 * Identify the firmware on a connected FC from its boot banner.
 * The banner is the STATUSTEXT lines the FC sends at boot; connecting later,
 * we replay it with MAV_CMD_DO_SEND_BANNER, as Mission Planner does.
 */
/** ArduPilot-dialect command (ardupilotmega.xml), NOT in common.xml. */
export const MAV_CMD_DO_SEND_BANNER = 42428;

export type Flavor = "stratos" | "upstream" | "unknown";
export type Vehicle = "Plane" | "Copter" | "Rover" | "Sub" | "Blimp" | "Unknown";

export interface FirmwareInfo {
  flavor: Flavor;
  vehicle: Vehicle;
  version?: string;
  githash?: string;
  board?: string;
}

const BANNER = /^(Ardu(Plane|Copter|Rover|Sub)|Blimp|Stratos\w*)\s+V?(\d+\.\d+\.\d+\S*)(?:\s+\(([0-9a-f]{6,})\))?/i;

/**
 * A Stratos build keeps the stock banner ("ArduPlane V4.7.3"), so the banner alone can't tell it from
 * upstream. These parameters exist only in the Stratos fork (adaptive pitch trim, FBWB handover,
 * 32 RC channels ...), never in upstream ArduPilot: seeing any of them in the parameter list marks the build as Stratos.
 */
export const STRATOS_FINGERPRINT = ["PTCH_TRIM_SPD1", "PTCH_TRIM_SPD2", "PTCH_TRIM_OFS1", "RC_32CH_ENABLE"] as const;
const FINGERPRINT = new Set<string>(STRATOS_FINGERPRINT);
export const isStratosParam = (name: string) => FINGERPRINT.has(name);

/** Banner result plus the parameter fingerprint: Stratos if either says so, never downgraded by a later banner line. */
export function refineFlavor(info: FirmwareInfo, paramNames: Iterable<string>): FirmwareInfo {
  if (info.flavor === "stratos") return info;
  for (const n of paramNames) if (FINGERPRINT.has(n)) return { ...info, flavor: "stratos" };
  return info;
}

export function detectFirmware(lines: string[]): FirmwareInfo {
  const info: FirmwareInfo = { flavor: "unknown", vehicle: "Unknown" };
  for (const raw of lines) {
    const line = raw.trim();
    const m = BANNER.exec(line);
    if (m) {
      const name = m[1];
      info.version = m[3];
      info.githash = m[4];
      if (/^stratos/i.test(name)) info.flavor = "stratos";
      else if (info.flavor === "unknown") info.flavor = "upstream";
      const v = /plane/i.test(name) ? "Plane" : /copter/i.test(name) ? "Copter"
        : /rover/i.test(name) ? "Rover" : /sub/i.test(name) ? "Sub" : /blimp/i.test(name) ? "Blimp" : undefined;
      if (v) info.vehicle = v;
      // A Stratos build may keep the upstream banner and tag itself on another line.
    }
    if (/stratos/i.test(line)) info.flavor = "stratos";
    const b = /^(?:Board|HW):\s*(.+)$/i.exec(line);
    if (b) info.board = b[1];
  }
  return info;
}
