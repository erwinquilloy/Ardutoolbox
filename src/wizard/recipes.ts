import type { Vehicle } from "../firmware/detect";

/**
 * Every setup button is data: a list of parameter writes. The UI previews the exact diff before
 * anything is sent. Parameter names and numbers were checked against the ArduPilot source (209b64a); behaviour on a real
 * FC is still untested, so the preview + read-back remains the safety net.
 */
export interface Write { name: string; value: number }
export interface Recipe {
  id: string;
  title: string;
  description: string;
  vehicles: Vehicle[];
  writes: Write[];
  /** The FC must reboot before the change takes effect. */
  reboot?: boolean;
  /** Shown while some of the params don't exist yet (they appear only after the first step and a restart). */
  followUp?: string;
}

/** `gltf` is a path under the app's base URL; without one (or if it fails to load) the built-in simple model is drawn. */
export type ModelKind = (
  | { type: "plane" | "wing" | "wingsplit" | "vtail" | "tilttri" }
  | { type: "multi"; arms: number; plus: boolean }
) & { gltf?: string };

export interface FrameOption { id: string; label: string; vehicle: Vehicle; model: ModelKind; recipe: Recipe }

const w = (name: string, value: number): Write => ({ name, value });

// Values checked against the ArduPilot source (commit 209b64a) for names and numbers, not yet on hardware.
// ArduPilot SERVOn_FUNCTION: 4 aileron, 19 elevator, 21 rudder, 70 throttle,
// 77/78 elevon left/right, 79/80 v-tail left/right.
const planeFrame = (id: string, label: string, type: "plane" | "wing" | "wingsplit" | "vtail", servos: number[], blurb: string): FrameOption => ({
  id, label, vehicle: "Plane", model: { type },
  recipe: {
    id: `frame-${id}`, title: label, vehicles: ["Plane"],
    description: `${blurb} Uses the standard output order: servo 1 to 4 as shown in the preview.`,
    writes: servos.map((f, i) => w(`SERVO${i + 1}_FUNCTION`, f)),
  },
});

// Copter FRAME_CLASS: 1 quad, 2 hexa, 3 octa. FRAME_TYPE: 0 plus, 1 X.
const copterFrame = (id: string, label: string, cls: number, type: number, arms: number): FrameOption => ({
  id, label, vehicle: "Copter", model: { type: "multi", arms, plus: type === 0 },
  recipe: {
    id: `frame-${id}`, title: label, vehicles: ["Copter"], reboot: true,
    description: "Sets the motor layout. The flight controller must restart afterwards.",
    writes: [w("FRAME_CLASS", cls), w("FRAME_TYPE", type)],
  },
});

const FRAMES_RAW: FrameOption[] = [
  planeFrame("plane", "Conventional plane", "plane", [4, 19, 70, 21], "Ailerons, elevator, rudder and throttle."),
  planeFrame("wing", "Flying wing", "wing", [77, 78, 70], "Two elevons and throttle, no tail."),
  planeFrame("wing-split", "Flying wing, split elevons", "wingsplit", [77, 78, 70, 77, 78],
    "Inner and outer elevons on each side: servos 1 and 4 left, 2 and 5 right, throttle on 3."),
  planeFrame("vtail", "V-tail plane", "vtail", [4, 79, 70, 80], "Ailerons, two V-tail surfaces and throttle."),
  {
    // ArduPilot 209b64a: AP_MotorsTri drives motor 1 (front right), 2 (front left) and 4 (rear). Q_TILT_MASK bit n = motor n+1,
    // so 3 makes the front pair tilt and leaves the rear motor fixed. Q_FRAME_CLASS 7 = tricopter. Q_ params only appear after
    // Q_ENABLE (and the Q_TILT_ ones after Q_TILT_ENABLE) is set and the FC has restarted, hence three passes.
    id: "tilt-tri", label: "Tilt-rotor tricopter", vehicle: "Plane", model: { type: "tilttri" },
    recipe: {
      id: "frame-tilt-tri", title: "Tilt-rotor tricopter", vehicles: ["Plane"], reboot: true,
      description: "VTOL tricopter: the two front motors tilt between lift and forward flight, the rear motor stays fixed.",
      followUp: "This takes three rounds, because ArduPilot only reveals the next settings after a restart. " +
        "Apply, restart the flight controller, reconnect, press Review again, and repeat until it says Already set. " +
        "The motor and tilt servo outputs (motors 1, 2, 4 and the tilt function) still need assigning under Advanced.",
      writes: [w("Q_ENABLE", 1), w("Q_FRAME_CLASS", 7), w("Q_TILT_ENABLE", 1), w("Q_TILT_MASK", 3)],
    },
  },
  copterFrame("quad-x", "Quad X", 1, 1, 4),
  copterFrame("quad-plus", "Quad +", 1, 0, 4),
  copterFrame("hex-x", "Hex X", 2, 1, 6),
  copterFrame("octa-x", "Octo X", 3, 1, 8),
];

/** Bundled glTF model per frame (public/models, see ATTRIBUTION.md). Frames without one use the built-in simple model. */
const GLTF: Record<string, string> = {
  plane: "bixler", wing: "flying_wing", vtail: "vtail_plane",
  "quad-x": "quad_x", "quad-plus": "quad_plus", "hex-x": "hex_x", "octa-x": "octo_x8",
};
export const FRAMES: FrameOption[] = FRAMES_RAW.map((f) =>
  GLTF[f.id] ? { ...f, model: { ...f.model, gltf: `models/${GLTF[f.id]}.gltf` } } : f);

/** Flight-mode numbers. */
export const MODES = {
  Plane: { MANUAL: 0, STABILIZE: 2, FBWA: 5, AUTO: 10, RTL: 11, LOITER: 12 },
  Copter: { STABILIZE: 0, ALT_HOLD: 2, AUTO: 3, LOITER: 5, RTL: 6, LAND: 9 },
} as const;

/**
 * A 3-position switch gives roughly 1000 / 1500 / 2000 µs, which ArduPilot maps to FLTMODE1 / 4 / 6.
 * Fill the neighbours so a slightly-off switch still lands on the right mode.
 */
export const threePosition = (low: number, mid: number, high: number): Write[] =>
  [low, low, low, mid, mid, high].map((m, i) => w(`FLTMODE${i + 1}`, m));

const modeRecipe = (id: string, vehicle: Vehicle, title: string, description: string, m: [number, number, number]): Recipe => ({
  id, title, description, vehicles: [vehicle], writes: [w("FLTMODE_CH", 5), ...threePosition(...m)],
});

export const MODE_RECIPES: Recipe[] = [
  modeRecipe("modes-plane-manual", "Plane", "Manual · Stabilized · Return home",
    "Switch on channel 5. Down: manual, middle: stabilized (FBWA), up: return to launch.",
    [MODES.Plane.MANUAL, MODES.Plane.FBWA, MODES.Plane.RTL]),
  modeRecipe("modes-plane-auto", "Plane", "Stabilized · Mission · Return home",
    "Switch on channel 5. Down: stabilized (FBWA), middle: fly the mission, up: return to launch.",
    [MODES.Plane.FBWA, MODES.Plane.AUTO, MODES.Plane.RTL]),
  modeRecipe("modes-copter-basic", "Copter", "Stabilize · Loiter · Return home",
    "Switch on channel 5. Down: stabilize, middle: loiter (GPS hold), up: return to launch.",
    [MODES.Copter.STABILIZE, MODES.Copter.LOITER, MODES.Copter.RTL]),
  modeRecipe("modes-copter-althold", "Copter", "Alt hold · Loiter · Return home",
    "Switch on channel 5. Down: altitude hold, middle: loiter (GPS hold), up: return to launch.",
    [MODES.Copter.ALT_HOLD, MODES.Copter.LOITER, MODES.Copter.RTL]),
];

export const SAFETY_RECIPES: Recipe[] = [
  {
    id: "fs-plane-rc", title: "If the radio link is lost: return home", vehicles: ["Plane"],
    description: "Detects loss of the transmitter signal, circles first, then flies home after a while.",
    writes: [w("THR_FAILSAFE", 1), w("THR_FS_VALUE", 950), w("FS_SHORT_ACTN", 0), w("FS_LONG_ACTN", 1)],
  },
  {
    id: "fs-copter-rc", title: "If the radio link is lost: return home", vehicles: ["Copter"],
    description: "Detects loss of the transmitter signal and flies home.",
    writes: [w("FS_THR_ENABLE", 1), w("FS_THR_VALUE", 975)],
  },
];

export interface PlanChange { name: string; from: number; to: number }
export interface Plan { changes: PlanChange[]; missing: string[]; reboot: boolean }

/** What applying a recipe would do right now. `missing` are params this firmware doesn't have (skipped). */
export function planRecipe(recipe: Recipe, params: Map<string, { value: number }>): Plan {
  const changes: PlanChange[] = []; const missing: string[] = [];
  for (const wr of recipe.writes) {
    const cur = params.get(wr.name);
    if (!cur) missing.push(wr.name);
    else if (Math.fround(cur.value) !== Math.fround(wr.value)) changes.push({ name: wr.name, from: cur.value, to: wr.value });
  }
  return { changes, missing, reboot: !!recipe.reboot && changes.length > 0 };
}

export const frameOptionsFor = (vehicle: Vehicle) => FRAMES.filter((f) => f.vehicle === vehicle);

/** Work out which frame the FC is already set up as, so the wizard opens on the right model. */
export function detectFrame(params: Map<string, { value: number }>, vehicle: Vehicle): FrameOption | undefined {
  if (vehicle === "Copter") {
    const cls = params.get("FRAME_CLASS")?.value, type = params.get("FRAME_TYPE")?.value;
    const list = frameOptionsFor("Copter");
    const wr = (f: FrameOption, n: string) => f.recipe.writes.find((x) => x.name === n)!.value;
    return list.find((f) => wr(f, "FRAME_CLASS") === cls && wr(f, "FRAME_TYPE") === type) ?? list.find((f) => wr(f, "FRAME_CLASS") === cls);
  }
  if (vehicle === "Plane") {
    if (params.get("Q_ENABLE")?.value === 1 && params.get("Q_FRAME_CLASS")?.value === 7 && params.get("Q_TILT_ENABLE")?.value === 1)
      return FRAMES.find((f) => f.id === "tilt-tri");
    const fns = new Map<number, number>();
    for (let i = 1; i <= 8; i++) { const v = params.get(`SERVO${i}_FUNCTION`)?.value; if (v !== undefined) fns.set(v, (fns.get(v) ?? 0) + 1); }
    const n = (f: number) => fns.get(f) ?? 0;
    const id = n(77) >= 2 && n(78) >= 2 ? "wing-split" : n(77) && n(78) ? "wing" : n(79) || n(80) ? "vtail" : n(4) || n(19) ? "plane" : undefined;
    return FRAMES.find((f) => f.id === id);
  }
  return undefined;
}
