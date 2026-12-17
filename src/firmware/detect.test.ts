import { describe, expect, it } from "vitest";
import { detectFirmware } from "./detect";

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
  it("returns unknown for no banner", () => {
    expect(detectFirmware([]).flavor).toBe("unknown");
  });
});
