import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { attitudeEuler } from "./attitude";

const NOSE = new Vector3(0, 0, -1), RIGHT = new Vector3(1, 0, 0);
const rot = (v: Vector3, roll: number, pitch: number, yaw: number) => v.clone().applyEuler(attitudeEuler({ roll, pitch, yaw }));

describe("attitude to model rotation", () => {
  it("positive roll drops the right wing", () => expect(rot(RIGHT, 0.4, 0, 0).y).toBeLessThan(-0.3));
  it("positive pitch raises the nose", () => expect(rot(NOSE, 0, 0.4, 0).y).toBeGreaterThan(0.3));
  it("positive yaw turns the nose right", () => expect(rot(NOSE, 0, 0, 0.4).x).toBeGreaterThan(0.3));
  it("level and north leaves the nose pointing -Z", () => expect(rot(NOSE, 0, 0, 0).distanceTo(NOSE)).toBeLessThan(1e-9));
  it("roll does not move the nose", () => expect(rot(NOSE, 0.6, 0, 0).distanceTo(NOSE)).toBeLessThan(1e-9));
});
