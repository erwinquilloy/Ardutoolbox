import { describe, expect, it } from "vitest";
import { FRAMES, MODE_RECIPES, SAFETY_RECIPES, detectFrame, planRecipe, threePosition } from "./recipes";
import { CALIBRATIONS, applyPlan, runCalibration } from "./apply";
import { MockLink } from "../link/MockLink";
import { MavSession } from "../mavlink/session";

const P = (o: Record<string, number>) => new Map(Object.entries(o).map(([k, v]) => [k, { value: v }]));

describe("recipes", () => {
  it("are well-formed: finite values, no duplicate writes", () => {
    for (const r of [...FRAMES.map((f) => f.recipe), ...MODE_RECIPES, ...SAFETY_RECIPES]) {
      const names = r.writes.map((x) => x.name);
      expect(new Set(names).size, r.id).toBe(names.length);
      r.writes.forEach((x) => expect(Number.isFinite(x.value), `${r.id} ${x.name}`).toBe(true));
    }
  });
  it("three-position switch maps to FLTMODE 1,4,6 and fills the gaps", () => {
    expect(threePosition(0, 5, 11).map((x) => x.value)).toEqual([0, 0, 0, 5, 5, 11]);
  });
  it("plans only real differences and reports missing params", () => {
    const wing = FRAMES.find((f) => f.id === "wing")!.recipe;
    const plan = planRecipe(wing, P({ SERVO1_FUNCTION: 77, SERVO2_FUNCTION: 19 }));
    expect(plan.changes).toEqual([{ name: "SERVO2_FUNCTION", from: 19, to: 78 }]);
    expect(plan.missing).toEqual(["SERVO3_FUNCTION"]);
    expect(plan.reboot).toBe(false);
  });
  it("copter frame changes need a reboot", () => {
    const quad = FRAMES.find((f) => f.id === "quad-x")!.recipe;
    expect(planRecipe(quad, P({ FRAME_CLASS: 2, FRAME_TYPE: 1 })).reboot).toBe(true);
    expect(planRecipe(quad, P({ FRAME_CLASS: 1, FRAME_TYPE: 1 })).reboot).toBe(false);
  });
});

describe("detectFrame", () => {
  it("copter by class and type", () => {
    expect(detectFrame(P({ FRAME_CLASS: 2, FRAME_TYPE: 1 }), "Copter")?.id).toBe("hex-x");
    expect(detectFrame(P({ FRAME_CLASS: 1, FRAME_TYPE: 0 }), "Copter")?.id).toBe("quad-plus");
  });
  it("plane by servo functions", () => {
    expect(detectFrame(P({ SERVO1_FUNCTION: 77, SERVO2_FUNCTION: 78 }), "Plane")?.id).toBe("wing");
    expect(detectFrame(P({ SERVO1_FUNCTION: 77, SERVO2_FUNCTION: 78, SERVO4_FUNCTION: 77, SERVO5_FUNCTION: 78 }), "Plane")?.id).toBe("wing-split");
    expect(detectFrame(P({ Q_ENABLE: 1, Q_FRAME_CLASS: 7, Q_TILT_ENABLE: 1, SERVO1_FUNCTION: 4 }), "Plane")?.id).toBe("tilt-tri");
    expect(detectFrame(P({ Q_ENABLE: 1, Q_FRAME_CLASS: 1, SERVO1_FUNCTION: 4 }), "Plane")?.id).toBe("plane");
    expect(detectFrame(P({ SERVO1_FUNCTION: 4, SERVO2_FUNCTION: 79, SERVO4_FUNCTION: 80 }), "Plane")?.id).toBe("vtail");
    expect(detectFrame(P({ SERVO1_FUNCTION: 4, SERVO2_FUNCTION: 19 }), "Plane")?.id).toBe("plane");
    expect(detectFrame(P({}), "Plane")).toBeUndefined();
  });
});

describe("applying over MockLink", () => {
  const boot = async (mock: MockLink) => {
    const s = new MavSession(mock, { quietMs: 80, setTimeoutMs: 80 });
    await s.start(); await new Promise((r) => setTimeout(r, 600)); await s.readAllParams();
    return s;
  };
  it("applies a frame recipe and the FC reads back the new values", async () => {
    const s = await boot(new MockLink());
    const wing = FRAMES.find((f) => f.id === "wing")!.recipe;
    const res = await applyPlan(s, planRecipe(wing, s.state.params));
    expect(res.every((r) => r.ok)).toBe(true);
    expect(planRecipe(wing, s.state.params).changes).toEqual([]);
    expect(detectFrame(s.state.params, "Plane")?.id).toBe("wing");
    await s.stop();
  });
  it("tilt-rotor tricopter: first pass writes Q_ENABLE only, the rest wait for restarts", async () => {
    const s = await boot(new MockLink());
    const tri = FRAMES.find((f) => f.id === "tilt-tri")!.recipe;
    const plan = planRecipe(tri, s.state.params);
    expect(plan.changes.map((c) => c.name)).toEqual(["Q_ENABLE"]);
    expect(plan.missing).toEqual(["Q_FRAME_CLASS", "Q_TILT_ENABLE", "Q_TILT_MASK"]);
    expect(plan.reboot).toBe(true);
    expect((await applyPlan(s, plan)).every((r) => r.ok)).toBe(true);
    await s.stop();
  });
  it("tilt-rotor tricopter tilts motors 1 and 2 only (mask bits 0 and 1)", () => {
    const mask = FRAMES.find((f) => f.id === "tilt-tri")!.recipe.writes.find((x) => x.name === "Q_TILT_MASK")!.value;
    expect(mask).toBe(0b0011);
    expect(mask & (1 << 3)).toBe(0); // motor 4, the fixed rear motor
  });
  it("split elevons: servos 1 and 4 left, 2 and 5 right, throttle on 3", async () => {
    const s = await boot(new MockLink());
    const r = FRAMES.find((f) => f.id === "wing-split")!.recipe;
    expect((await applyPlan(s, planRecipe(r, s.state.params))).every((x) => x.ok)).toBe(true);
    expect(detectFrame(s.state.params, "Plane")?.id).toBe("wing-split");
    await s.stop();
  });
  it("refuses to write or calibrate while armed", async () => {
    const mock = new MockLink(); mock.armed = true;
    const s = await boot(mock);
    const recipe = SAFETY_RECIPES[0];
    await expect(applyPlan(s, planRecipe(recipe, s.state.params))).rejects.toThrow(/armed/);
    await expect(runCalibration(s, CALIBRATIONS[0].params)).rejects.toThrow(/armed/);
    expect(mock.commands).not.toContain(241);
    await s.stop();
  });
  it("runs a calibration and gets the ack", async () => {
    const mock = new MockLink(); const s = await boot(mock);
    expect(await runCalibration(s, CALIBRATIONS[0].params)).toBe("done");
    expect(mock.commands).toContain(241);
    await s.stop();
  });
});
