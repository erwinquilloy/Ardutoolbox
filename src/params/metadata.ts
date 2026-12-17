import type { Flavor, Vehicle } from "../firmware/detect";

export interface ParamMeta {
  displayName?: string;
  description?: string;
  units?: string;
  range?: { low: number; high: number };
  values?: Record<string, string>;
  bitmask?: Record<string, string>;
  readOnly?: boolean;
}
export type MetaMap = Map<string, ParamMeta>;

const UPSTREAM_DIR: Record<Vehicle, string | undefined> = {
  Plane: "ArduPlane", Copter: "ArduCopter", Rover: "Rover", Sub: "ArduSub", Blimp: "Blimp", Unknown: undefined,
};
export const UPSTREAM_PDEF = (v: Vehicle) =>
  UPSTREAM_DIR[v] && `https://autotest.ardupilot.org/Parameters/${UPSTREAM_DIR[v]}/apm.pdef.json`;

// TODO: set once the Stratos metadata location is known (repo path or URL).
export const STRATOS_PDEF: string | undefined = undefined;

export function metadataUrl(flavor: Flavor, vehicle: Vehicle): string | undefined {
  if (flavor === "stratos" && STRATOS_PDEF) return STRATOS_PDEF;
  if (flavor !== "unknown" || vehicle !== "Unknown") return UPSTREAM_PDEF(vehicle); // Stratos falls back to upstream
  return undefined;
}

const num = (x: unknown) => (typeof x === "string" || typeof x === "number" ? Number(x) : NaN);
const looksLikeParam = (o: Record<string, unknown>) =>
  ["DisplayName", "Description", "Range", "Values", "Units", "Bitmask"].some((k) => k in o);

/**
 * Parse apm.pdef.json. The nesting depth varies between generators, so walk the tree and treat any
 * object that carries DisplayName/Description/Range/Values/... as one parameter, keyed by its name.
 */
export function parsePdef(json: unknown): MetaMap {
  const out: MetaMap = new Map();
  const walk = (node: unknown, key?: string) => {
    if (!node || typeof node !== "object") return;
    const o = node as Record<string, unknown>;
    if (key && looksLikeParam(o)) {
      const name = key.includes(":") ? key.split(":").pop()! : key;
      const r = o.Range as { low?: unknown; high?: unknown } | undefined;
      const range = r && Number.isFinite(num(r.low)) && Number.isFinite(num(r.high)) ? { low: num(r.low), high: num(r.high) } : undefined;
      out.set(name, {
        displayName: o.DisplayName as string | undefined,
        description: o.Description as string | undefined,
        units: o.Units as string | undefined,
        range,
        values: o.Values as Record<string, string> | undefined,
        bitmask: o.Bitmask as Record<string, string> | undefined,
        readOnly: o.ReadOnly === true || o.ReadOnly === "True",
      });
      return;
    }
    for (const [k, v] of Object.entries(o)) walk(v, k);
  };
  walk(json);
  return out;
}

export async function loadMetadata(url: string): Promise<MetaMap> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`metadata: HTTP ${res.status}`);
  return parsePdef(await res.json());
}
