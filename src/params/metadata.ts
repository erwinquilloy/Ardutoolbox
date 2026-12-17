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

/**
 * Stratos parameter metadata is bundled with the app (generated from the Stratos source with param_parse),
 * one file per vehicle: public/metadata/stratos/<Vehicle>.json. If the file for a vehicle is missing the editor
 * says so and falls back to the upstream metadata, which describes every stock parameter.
 */
export const STRATOS_PDEF = (v: Vehicle) =>
  UPSTREAM_DIR[v] ? `${import.meta.env.BASE_URL}metadata/stratos/${v}.json` : undefined;

export type MetaSource = "stratos" | "upstream";
export interface MetaCandidate { source: MetaSource; url: string }

/** Where to look for descriptions, best first: Stratos builds try their own file, then upstream. */
export function metadataCandidates(flavor: Flavor, vehicle: Vehicle): MetaCandidate[] {
  const out: MetaCandidate[] = [];
  if (flavor === "stratos") { const u = STRATOS_PDEF(vehicle); if (u) out.push({ source: "stratos", url: u }); }
  if (flavor !== "unknown" || vehicle !== "Unknown") { const u = UPSTREAM_PDEF(vehicle); if (u) out.push({ source: "upstream", url: u }); }
  return out;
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

/** Load the first candidate that works. `source` says which one it was, so the UI can tell the user. */
export async function loadFirstMetadata(c: MetaCandidate[]): Promise<{ map: MetaMap; source: MetaSource; fellBack: boolean }> {
  let last: unknown;
  for (let i = 0; i < c.length; i++) {
    try { return { map: await loadMetadata(c[i].url), source: c[i].source, fellBack: i > 0 }; } catch (e) { last = e; }
  }
  throw last ?? new Error("no metadata source for this firmware");
}

export async function loadMetadata(url: string): Promise<MetaMap> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`metadata: HTTP ${res.status}`);
  return parsePdef(await res.json());
}
