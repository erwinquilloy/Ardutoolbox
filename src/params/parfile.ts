/** .param files as written by Mission Planner / MAVProxy: "NAME,value" or "NAME value", '#' comments. */
export function parseParFile(text: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    const m = /^([A-Za-z0-9_]+)\s*[, \t=]\s*(-?[0-9.]+(?:[eE][-+]?\d+)?|-?nan|-?inf)$/.exec(line);
    if (m) out.set(m[1], Number(m[2]));
  }
  return out;
}

/** Float32 values print noisily (0.8999999762); trim to a readable 7 significant digits. */
export const fmt = (v: number) => String(parseFloat(v.toPrecision(7)));

export function formatParFile(params: Iterable<{ name: string; value: number }>): string {
  return [...params].sort((a, b) => a.name.localeCompare(b.name)).map((p) => `${p.name},${fmt(p.value)}`).join("\n") + "\n";
}

export interface Change { name: string; from: number; to: number }
/** What loading a file would change, plus names the FC doesn't have. */
export function diffParams(current: Map<string, { value: number }>, file: Map<string, number>) {
  const changes: Change[] = []; const unknown: string[] = [];
  for (const [name, to] of file) {
    const cur = current.get(name);
    if (!cur) unknown.push(name);
    else if (Math.fround(to) !== Math.fround(cur.value)) changes.push({ name, from: cur.value, to });
  }
  return { changes, unknown };
}
