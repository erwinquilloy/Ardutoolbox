import { describe, expect, it } from "vitest";
import { MockLink } from "../link/MockLink";
import { MavSession } from "./session";

describe("MavSession with MockLink", () => {
  it("sees the heartbeat, requests the banner and detects Stratos", async () => {
    const s = new MavSession(new MockLink());
    await s.start();
    await new Promise((r) => setTimeout(r, 600));
    expect(s.state.heartbeat?.autopilot).toBe(3);
    await s.requestBanner();
    expect(s.state.firmware).toMatchObject({ flavor: "stratos", vehicle: "Plane", version: "4.5.7" });
    await s.stop();
  });
});
