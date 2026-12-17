import { describe, expect, it } from "vitest";
import { detectFirmware, refineFlavor } from "./detect";

describe("detectFirmware", () => {
  it("recognises upstream ArduPlane", () => {
    const i = detectFirmware(["ArduPlane V4.5.7 (a1b2c3d4)", "ChibiOS: 1234abcd"]);
    expect(i).toMatchObject({ flavor: "upstream", vehicle: "Plane", version: "4.5.7", githash: "a1b2c3d4" });
  });
  it("recognises a Stratos banner", () => {
    expect(detectFirmware(["Stratos V1.2.0 (deadbeef)"]).flavor).toBe("stratos");
  });
  it("recognises Stratos tagged on a later line", () => {
    const i = detectFirmware(["ArduPlane V4.5.7 (a1b2c3d4)", "Stratos build 12"]);
    expect(i.flavor).toBe("stratos");
    expect(i.vehicle).toBe("Plane");
  });
  it("a Stratos build with the stock banner is told apart by a Stratos-only parameter", () => {
    const banner = detectFirmware(["ArduPlane V4.7.3 (a1b2c3d4)"]);
    expect(banner.flavor).toBe("upstream");
    expect(refineFlavor(banner, ["SERVO1_FUNCTION", "PTCH_TRIM_SPD1"]).flavor).toBe("stratos");
    expect(refineFlavor(banner, ["SERVO1_FUNCTION", "ARSPD_TYPE"]).flavor).toBe("upstream");
  });
  it("returns unknown for no banner", () => {
    expect(detectFirmware([]).flavor).toBe("unknown");
  });
});
