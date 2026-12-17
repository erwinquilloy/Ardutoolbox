import { Euler } from "three";

export interface Att { roll: number; pitch: number; yaw: number }

/**
 * Model space (the bundled glTF models): nose -Z, up +Y, right wing +X.
 * Attitude is NED radians: positive roll = right wing down, positive pitch = nose up,
 * positive yaw = nose turns right. Applied yaw, then pitch, then roll (matrix Ry·Rx·Rz).
 */
export const attitudeEuler = (a: Att) => new Euler(a.pitch, -a.yaw, -a.roll, "YXZ");
