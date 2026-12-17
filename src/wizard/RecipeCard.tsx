import { useState } from "react";
import { isArmed, type MavSession, type SessionState } from "../mavlink/session";
import { fmt } from "../params/parfile";
import { applyPlan, reboot, type WriteResult } from "./apply";
import { planRecipe, type Recipe } from "./recipes";

/** One setup button: shows what it will change, applies it, verifies, and offers a reboot if needed. */
export function RecipeCard({ recipe, session, state, onApplied }: { recipe: Recipe; session: MavSession; state: SessionState; onApplied?: () => void }) {
  const plan = planRecipe(recipe, state.params);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<WriteResult[]>();
  const [err, setErr] = useState<string>();
  const [needReboot, setNeedReboot] = useState(false);
  const armed = isArmed(state);
  const set = plan.changes.length === 0 && plan.missing.length === 0;

  async function apply() {
    setBusy(true); setErr(undefined);
    try {
      const res = await applyPlan(session, plan, setResults);
      if (res.every((r) => r.ok)) { setNeedReboot(plan.reboot); setOpen(false); onApplied?.(); }
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  }

  return (
    <div style={{ border: "1px solid #ccd", borderRadius: 8, padding: 12, margin: "8px 0" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
        <b>{recipe.title}</b>
        {set ? <span style={{ color: "green" }}>✓ Already set</span>
          : <button disabled={armed || busy} onClick={() => setOpen(!open)}>{open ? "Hide" : "Review"}</button>}
      </div>
      <small>{recipe.description}</small>
      {armed && !set && <p style={{ color: "crimson", margin: "4px 0" }}><small>Disarm the aircraft to change this.</small></p>}
      {open && (
        <div>
          <ul style={{ margin: "8px 0" }}>
            {plan.changes.map((c) => <li key={c.name}><code>{c.name}</code>: {fmt(c.from)} → <b>{fmt(c.to)}</b></li>)}
          </ul>
          {plan.missing.length > 0 && (recipe.followUp
            ? <p><small>{recipe.followUp}</small></p>
            : <p><small>Not on this firmware, skipped: {plan.missing.join(", ")}</small></p>)}
          {plan.reboot && <p><small>The flight controller needs a restart afterwards.</small></p>}
          <button disabled={busy || plan.changes.length === 0} onClick={apply}>{busy ? "Writing…" : "Apply"}</button>
        </div>
      )}
      {results && results.some((r) => !r.ok) && (
        <p role="alert" style={{ color: "crimson" }}>Stopped at <code>{results.find((r) => !r.ok)!.name}</code>: {results.find((r) => !r.ok)!.note}. Nothing after it was written.</p>
      )}
      {err && <p role="alert" style={{ color: "crimson" }}>{err}</p>}
      {needReboot && <p>Saved. <button onClick={() => reboot(session).then(() => setNeedReboot(false))}>Restart flight controller</button></p>}
    </div>
  );
}
