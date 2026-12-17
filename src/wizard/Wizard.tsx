import { useEffect, useState } from "react";
import { Aircraft3D } from "../model3d/Aircraft3D";
import { isArmed, type MavSession, type SessionState } from "../mavlink/session";
import { ParamsPanel } from "../params/ParamsPanel";
import { CALIBRATIONS, runCalibration } from "./apply";
import { RecipeCard } from "./RecipeCard";
import { FRAMES, MODE_RECIPES, SAFETY_RECIPES, detectFrame, frameOptionsFor, planRecipe, type FrameOption } from "./recipes";

const STEPS = ["Aircraft", "Calibrate", "Flight modes", "Safety", "Advanced"] as const;

export function Wizard({ session, state }: { session: MavSession; state: SessionState }) {
  const vehicle = state.firmware.vehicle;
  const [step, setStep] = useState(0);
  const [frameId, setFrameId] = useState<string>();
  const [calibrated, setCalibrated] = useState<Set<string>>(new Set());

  const options = frameOptionsFor(vehicle);
  const detected = detectFrame(state.params, vehicle);
  useEffect(() => { if (!frameId && detected) setFrameId(detected.id); }, [detected, frameId]);
  const frame: FrameOption | undefined = FRAMES.find((f) => f.id === frameId) ?? detected ?? options[0];

  const loaded = state.params.size > 0 && !state.paramsLoading;
  const frameDone = !!frame && (() => { const p = planRecipe(frame.recipe, state.params); return p.changes.length === 0 && p.missing.length === 0; })();
  const modes = MODE_RECIPES.filter((r) => r.vehicles.includes(vehicle));
  const modesDone = modes.some((r) => planRecipe(r, state.params).changes.length === 0);
  const safety = SAFETY_RECIPES.filter((r) => r.vehicles.includes(vehicle));
  const safetyDone = safety.length > 0 && safety.every((r) => planRecipe(r, state.params).changes.length === 0);
  const done = [frameDone, calibrated.size === CALIBRATIONS.length, modesDone, safetyDone, false];

  if (vehicle !== "Plane" && vehicle !== "Copter")
    return <p>This vehicle type isn't supported by the setup wizard yet. You can still use the parameters below.</p>;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "200px 1fr", gap: 16, marginTop: 16 }}>
      <nav aria-label="Setup steps">
        {STEPS.map((s, i) => (
          <button key={s} onClick={() => setStep(i)} aria-current={i === step}
            style={{ display: "block", width: "100%", textAlign: "left", margin: "4px 0", padding: "8px 10px", fontWeight: i === step ? 700 : 400 }}>
            {done[i] ? "✓" : i + 1}. {s}
          </button>
        ))}
        {isArmed(state) && <p role="alert" style={{ color: "crimson" }}><small>Aircraft is ARMED. Changes are locked.</small></p>}
      </nav>
      <div>
        <Aircraft3D model={frame!.model} attitude={state.attitude} />
        {!loaded ? <p>Reading the aircraft's settings… {state.params.size}/{state.paramCount || "?"}</p> : (
          <>
            {step === 0 && (
              <section>
                <h3>What kind of aircraft is this?</h3>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {options.map((f) => (
                    <button key={f.id} onClick={() => setFrameId(f.id)} aria-pressed={f.id === frame!.id}
                      style={{ padding: "8px 12px", fontWeight: f.id === frame!.id ? 700 : 400 }}>
                      {f.label}{detected?.id === f.id ? " (current)" : ""}
                    </button>
                  ))}
                </div>
                <RecipeCard key={frame!.id} recipe={frame!.recipe} session={session} state={state} />
              </section>
            )}
            {step === 1 && <Calibrate session={session} state={state} done={calibrated} onDone={(id) => setCalibrated(new Set(calibrated).add(id))} />}
            {step === 2 && (
              <section>
                <h3>Flight modes on your switch</h3>
                <p><small>Pick one layout. It sets a 3-position switch on channel 5.</small></p>
                {modes.map((r) => <RecipeCard key={r.id} recipe={r} session={session} state={state} />)}
              </section>
            )}
            {step === 3 && (
              <section>
                <h3>Safety</h3>
                {safety.map((r) => <RecipeCard key={r.id} recipe={r} session={session} state={state} />)}
                <p><small>Battery failsafe and geofence depend on your pack and field, so set those under Advanced for now.</small></p>
              </section>
            )}
            {step === 4 && <ParamsPanel session={session} state={state} />}
          </>
        )}
      </div>
    </div>
  );
}

function Calibrate({ session, state, done, onDone }: { session: MavSession; state: SessionState; done: Set<string>; onDone: (id: string) => void }) {
  const [busy, setBusy] = useState<string>();
  const [msg, setMsg] = useState<Record<string, string>>({});
  const armed = isArmed(state);
  async function run(id: string, params: readonly number[]) {
    setBusy(id); setMsg((m) => ({ ...m, [id]: "Working…" }));
    try {
      const r = await runCalibration(session, params);
      setMsg((m) => ({ ...m, [id]: r === "done" ? "Done ✓" : r }));
      if (r === "done") onDone(id);
    } catch (e) { setMsg((m) => ({ ...m, [id]: e instanceof Error ? e.message : "failed" })); }
    setBusy(undefined);
  }
  return (
    <section>
      <h3>Calibrate sensors</h3>
      {CALIBRATIONS.map((c) => (
        <div key={c.id} style={{ border: "1px solid #ccd", borderRadius: 8, padding: 12, margin: "8px 0" }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <b>{c.title}</b>
            <button disabled={armed || !!busy} onClick={() => run(c.id, c.params)}>Start</button>
          </div>
          <small>{c.hint}</small>
          {msg[c.id] && <div role="status">{msg[c.id]}</div>}
        </div>
      ))}
      <p><small>The 6-position accelerometer and compass calibrations are coming next.</small></p>
      <small>{state.banner.slice(-2).join(" · ")}</small>
    </section>
  );
}
