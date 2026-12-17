import { useState } from "react";
import { availableLinks } from "./link/Link";
import { detectFirmware, type FirmwareInfo } from "./firmware/detect";

const DEMO_BANNER = ["ArduPlane V4.5.7 (a1b2c3d4)", "Stratos build 12", "Board: MatekH743"];

export function App() {
  const [info, setInfo] = useState<FirmwareInfo>();
  return (
    <main style={{ fontFamily: "system-ui", maxWidth: 640, margin: "2rem auto" }}>
      <h1>Ardutoolbox</h1>
      <p>Links available: {availableLinks(false).join(", ")}</p>
      <button onClick={() => setInfo(detectFirmware(DEMO_BANNER))}>Connect (mock)</button>
      {info && <pre>{JSON.stringify(info, null, 2)}</pre>}
    </main>
  );
}
