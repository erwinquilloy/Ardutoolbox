import { describe, expect, it } from "vitest";
import { diffParams, formatParFile, parseParFile } from "./parfile";
import { metadataCandidates, parsePdef } from "./metadata";
import { MockLink } from "../link/MockLink";
import { MavSession } from "../mavlink/session";

describe("parfile", () => {
  it("parses comma, space, comments and rejects junk", () => {
    const m = parseParFile("# hi\nA,1\nB 2.5  # c\nC=3\nbad line here\n");
    expect([...m]).toEqual([["A", 1], ["B", 2.5], ["C", 3]]);
  });
  it("round-trips and trims float noise", () => {
    expect(formatParFile([{ name: "RLL2SRV_P", value: Math.fround(0.9) }, { name: "A", value: 2 }])).toBe("A,2\nRLL2SRV_P,0.9\n");
  });
  it("diffs against current values at float32 precision", () => {
    const cur = new Map([["A", { value: Math.fround(0.9) }], ["B", { value: 1 }]]);
    const d = diffParams(cur, new Map([["A", 0.9], ["B", 2], ["Z", 1]]));
    expect(d.changes).toEqual([{ name: "B", from: 1, to: 2 }]);
    expect(d.unknown).toEqual(["Z"]);
  });
});

describe("metadata", () => {
  it("finds params at any nesting depth", () => {
    const m = parsePdef({ "ARMING_": { ARMING_CHECK: { DisplayName: "Arm checks", Range: { low: "0", high: "1" }, Values: { "0": "None" } } },
      X: { Y: { "ArduPlane:LIM_ROLL_CD": { Description: "d", Units: "cdeg" } } } });
    expect(m.get("ARMING_CHECK")?.range).toEqual({ low: 0, high: 1 });
    expect(m.get("LIM_ROLL_CD")?.units).toBe("cdeg");
  });
  it("maps vehicles to upstream directories", () => {
    expect(metadataCandidates("upstream", "Rover").map((c) => c.source)).toEqual(["upstream"]);
    expect(metadataCandidates("upstream", "Rover")[0].url).toContain("/Rover/");
    expect(metadataCandidates("unknown", "Unknown")).toEqual([]);
    // Stratos tries its own file first and falls back to upstream
    const s = metadataCandidates("stratos", "Plane");
    expect(s.map((c) => c.source)).toEqual(["stratos", "upstream"]);
    expect(s[0].url).toContain("metadata/stratos/Plane.json");
  });
});

describe("params over MockLink", () => {
  const boot = async (mock: MockLink) => {
    const s = new MavSession(mock, { quietMs: 80, setTimeoutMs: 80 });
    await s.start();
    await new Promise((r) => setTimeout(r, 600)); // first heartbeat
    return s;
  };
  it("reads all params", async () => {
    const s = await boot(new MockLink());
    await s.readAllParams();
    expect(s.state.params.size).toBe(new MockLink().params.length);
    expect(s.state.params.get("LIM_ROLL_CD")?.value).toBe(4500);
    await s.stop();
  });
  it("recovers dropped params by index", async () => {
    const mock = new MockLink(); mock.dropOnList = new Set([2, 5]);
    const s = await boot(mock);
    await s.readAllParams();
    expect(s.state.params.size).toBe(mock.params.length);
    expect(s.state.params.has("FLTMODE2")).toBe(true);
    await s.stop();
  });
  it("writes and reads back; rejects unknown names", async () => {
    const s = await boot(new MockLink());
    await s.readAllParams();
    const got = await s.setParam("RLL2SRV_P", 0.5);
    expect(got.value).toBeCloseTo(0.5);
    expect(s.state.params.get("RLL2SRV_P")?.value).toBeCloseTo(0.5);
    await expect(s.setParam("NOPE", 1)).rejects.toThrow(/Unknown/);
    await s.stop();
  });
});
