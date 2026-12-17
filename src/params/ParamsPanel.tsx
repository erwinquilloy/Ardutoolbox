import { useEffect, useMemo, useState } from "react";
import type { MavSession, Param, SessionState } from "../mavlink/session";
import { loadFirstMetadata, metadataCandidates, parsePdef, type MetaMap } from "./metadata";
import { diffParams, fmt, formatParFile, parseParFile, type Change } from "./parfile";

const SHOW = 300;

function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = name; a.click(); URL.revokeObjectURL(a.href);
}

export function ParamsPanel({ session, state }: { session: MavSession; state: SessionState }) {
  const { firmware: fw, params, paramCount, paramsLoading, paramsRev } = state;
  const [meta, setMeta] = useState<MetaMap>(new Map());
  const [metaNote, setMetaNote] = useState<string>();
  const [metaSource, setMetaSource] = useState<"stratos" | "upstream">();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<{ changes: Change[]; unknown: string[] }>();
  const [err, setErr] = useState<string>();

  const candidates = metadataCandidates(fw.flavor, fw.vehicle);
  const key = candidates.map((c) => c.url).join("|");
  useEffect(() => {
    if (!key) return;
    setMetaNote("Loading parameter descriptions…");
    loadFirstMetadata(candidates)
      .then(({ map, source, fellBack }) => {
        setMeta(map);
        // Say plainly which list is in use; a Stratos build on the upstream list lacks descriptions for the Stratos-only parameters.
        setMetaNote(fellBack ? "Stratos descriptions not available yet: showing the upstream ArduPilot list (Stratos-only parameters have no description)."
          : source === "stratos" ? undefined : undefined);
        setMetaSource(source);
      })
      .catch((e) => setMetaNote(`No descriptions (${e instanceof Error ? e.message : e}). You can load a metadata file below.`));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = [...params.values()].sort((a, b) => a.name.localeCompare(b.name));
    return q ? all.filter((p) => p.name.toLowerCase().includes(q) || meta.get(p.name)?.description?.toLowerCase().includes(q)) : all;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramsRev, query, meta]);

  async function write(name: string, value: number) {
    setStatus((s) => ({ ...s, [name]: "writing…" }));
    try {
      const got = await session.setParam(name, value);
      const ok = Math.fround(got.value) === Math.fround(value);
      setStatus((s) => ({ ...s, [name]: ok ? "saved ✓" : `FC kept ${fmt(got.value)}` }));
    } catch (e) { setStatus((s) => ({ ...s, [name]: e instanceof Error ? e.message : "failed" })); }
  }

  async function onImport(f: File) {
    setPending(diffParams(params, parseParFile(await f.text())));
  }
  async function applyPending() {
    const list = pending?.changes ?? []; setPending(undefined);
    for (const c of list) await write(c.name, c.to);
  }

  return (
    <section>
      <h3>Parameters {paramCount > 0 && `(${params.size}/${paramCount})`}{metaSource && <small> · {metaSource === "stratos" ? "Stratos" : "Upstream"} descriptions</small>}</h3>
      <p>
        <button disabled={paramsLoading} onClick={() => { setErr(undefined); session.readAllParams().catch((e) => setErr(String(e.message ?? e))); }}>
          {paramsLoading ? "Reading…" : params.size ? "Re-read" : "Read parameters"}
        </button>{" "}
        {params.size > 0 && <>
          <button onClick={() => download("params.param", formatParFile(params.values()))}>Export .param</button>{" "}
          <label><button onClick={(e) => e.currentTarget.nextElementSibling instanceof HTMLInputElement && e.currentTarget.nextElementSibling.click()}>Import .param…</button>
            <input type="file" accept=".param,.parm,.txt" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void onImport(f); e.target.value = ""; }} />
          </label>
        </>}
      </p>
      {err && <p role="alert" style={{ color: "crimson" }}>{err}</p>}
      {metaNote && <p><small>{metaNote} <label><u>Load metadata file…</u>
        <input type="file" accept=".json" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setMeta(parsePdef(JSON.parse(await f.text()))); setMetaNote(undefined); } }} /></label></small></p>}
      {pending && (
        <div style={{ border: "1px solid #888", padding: 8, margin: "8px 0" }}>
          <b>{pending.changes.length} change(s)</b>{pending.unknown.length > 0 && <>, {pending.unknown.length} not on this FC (skipped)</>}
          <ul style={{ maxHeight: 160, overflow: "auto" }}>
            {pending.changes.map((c) => <li key={c.name}>{c.name}: {fmt(c.from)} → {fmt(c.to)}</li>)}
          </ul>
          <button disabled={!pending.changes.length} onClick={applyPending}>Write to aircraft</button>{" "}
          <button onClick={() => setPending(undefined)}>Cancel</button>
        </div>
      )}
      {params.size > 0 && <>
        <input placeholder="Search name or description" value={query} onChange={(e) => setQuery(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} />
        <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 8 }}>
          <tbody>
            {rows.slice(0, SHOW).map((p) => <Row key={p.name} p={p} m={meta.get(p.name)} note={status[p.name]} onWrite={write} />)}
          </tbody>
        </table>
        {rows.length > SHOW && <p><small>Showing {SHOW} of {rows.length}. Narrow the search.</small></p>}
      </>}
    </section>
  );
}

function Row({ p, m, note, onWrite }: { p: Param; m?: ReturnType<MetaMap["get"]>; note?: string; onWrite: (n: string, v: number) => void }) {
  const [draft, setDraft] = useState<string>();
  const shown = draft ?? fmt(p.value);
  const n = Number(shown);
  const out = m?.range && Number.isFinite(n) && (n < m.range.low || n > m.range.high);
  const commit = () => { if (draft !== undefined && Number.isFinite(n) && Math.fround(n) !== Math.fround(p.value)) onWrite(p.name, n); setDraft(undefined); };
  return (
    <tr style={{ borderTop: "1px solid #ddd", verticalAlign: "top" }} title={m?.description}>
      <td style={{ fontFamily: "monospace" }}>{p.name}</td>
      <td>
        {m?.values && !m.readOnly ? (
          <select value={String(p.value)} onChange={(e) => onWrite(p.name, Number(e.target.value))}>
            {!(String(p.value) in m.values) && <option value={String(p.value)}>{fmt(p.value)}</option>}
            {Object.entries(m.values).map(([k, v]) => <option key={k} value={k}>{k}: {v}</option>)}
          </select>
        ) : (
          <input value={shown} disabled={m?.readOnly} size={10} style={out ? { outline: "2px solid orange" } : undefined}
            onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setDraft(undefined); }} />
        )}
        {m?.units && <small> {m.units}</small>}
      </td>
      <td><small>{note ?? (out ? `outside ${m!.range!.low}–${m!.range!.high}` : m?.displayName)}</small></td>
    </tr>
  );
}
