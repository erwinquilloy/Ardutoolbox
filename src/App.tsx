import { useRef, useState } from "react";
import { availableLinks, type Link } from "./link/Link";
import { MockLink } from "./link/MockLink";
import { WebSerialLink } from "./link/WebSerialLink";
import { MavSession, type SessionState } from "./mavlink/session";
import { ParamsPanel } from "./params/ParamsPanel";

const flavorLabel = { stratos: "Stratos firmware", upstream: "Upstream ArduPilot", unknown: "Unknown firmware" };

export function App() {
  const session = useRef<MavSession>();
  const [state, setState] = useState<SessionState>();
  const [error, setError] = useState<string>();
  const kinds = availableLinks(false);

  async function connect(link: Link) {
    setError(undefined);
    try {
      const s = new MavSession(link);
      s.subscribe(setState);
      await s.start();
      session.current = s;
      // Give the heartbeat a moment, then replay the boot banner to identify the firmware.
      setTimeout(() => s.requestBanner().catch((e) => setError(String(e))), 1500);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }
  async function disconnect() { await session.current?.stop(); session.current = undefined; setState(undefined); }

  const connected = !!state?.heartbeat;
  const fw = state?.firmware;
  return (
    <main style={{ fontFamily: "system-ui", maxWidth: 640, margin: "2rem auto", padding: "0 1rem" }}>
      <h1>Ardutoolbox</h1>
      {!session.current ? (
        <p>
          {kinds.includes("serial") && <button onClick={() => connect(new WebSerialLink())}>Connect USB</button>}{" "}
          <button onClick={() => connect(new MockLink())}>Demo aircraft</button>
          {!kinds.includes("serial") && <small> USB needs Chrome or Edge.</small>}
        </p>
      ) : (
        <p><button onClick={disconnect}>Disconnect</button></p>
      )}
      {error && <p role="alert" style={{ color: "crimson" }}>{error}</p>}
      {session.current && !connected && <p>Waiting for the flight controller…</p>}
      {connected && fw && (
        <section>
          <h2>{flavorLabel[fw.flavor]}</h2>
          <p>{fw.vehicle} {fw.version ?? ""} {fw.githash ? `(${fw.githash})` : ""} {fw.board ? `on ${fw.board}` : ""}</p>
          {state?.attitude && (
            <p>Roll {(state.attitude.roll * 57.3).toFixed(0)}° Pitch {(state.attitude.pitch * 57.3).toFixed(0)}°</p>
          )}
          <details><summary>Messages</summary><pre>{state?.banner.join("\n")}</pre></details>
          {session.current && state && <ParamsPanel session={session.current} state={state} />}
        </section>
      )}
    </main>
  );
}
