import { describe, expect, it } from "vitest";
import { MockLink } from "../link/MockLink";
import { MavSession } from "./session";

describe("MavSession with MockLink", () => {
  it("sees the heartbeat, requests the banner and detects stock upstream", async () => {
    const s = new MavSession(new MockLink());
    await s.start();
    await new Promise((r) => setTimeout(r, 600));
    expect(s.state.heartbeat?.autopilot).toBe(3);
    await s.requestBanner();
    expect(s.state.firmware).toMatchObject({ flavor: "upstream", vehicle: "Plane", version: "4.7.3" });
    await s.readAllParams();
    expect(s.state.firmware.flavor).toBe("upstream"); // no Stratos-only parameter in the list
    await s.stop();
  });

  it("a Stratos build with the stock banner is detected from its parameters, and stays Stratos", async () => {
    const s = new MavSession(new MockLink(undefined, { stratos: true }));
    await s.start();
    await new Promise((r) => setTimeout(r, 600));
    await s.requestBanner();
    expect(s.state.firmware.flavor).toBe("upstream"); // the banner alone can't tell
    await s.readAllParams();
    expect(s.state.firmware).toMatchObject({ flavor: "stratos", vehicle: "Plane", version: "4.7.3" });
    await s.requestBanner(); // a new banner must not undo it
    expect(s.state.firmware.flavor).toBe("stratos");
    await s.stop();
  });
});
