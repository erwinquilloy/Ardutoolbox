import { isArmed, type MavSession } from "../mavlink/session";
import type { Plan } from "./recipes";

export interface WriteResult { name: string; ok: boolean; note: string }

/** MAV_CMD_PREFLIGHT_REBOOT_SHUTDOWN (param1 = 1: reboot the autopilot). */
export const CMD_REBOOT = 246;
/** MAV_CMD_PREFLIGHT_CALIBRATION. */
export const CMD_CALIBRATE = 241;

export function assertDisarmed(session: MavSession) {
  if (isArmed(session.state)) throw new Error("The aircraft is armed. Disarm it first.");
}

/** Write a plan's changes one by one; stops at the first failure so a half-applied setup is obvious. */
export async function applyPlan(session: MavSession, plan: Plan, onProgress?: (r: WriteResult[]) => void): Promise<WriteResult[]> {
  assertDisarmed(session);
  const results: WriteResult[] = [];
  for (const c of plan.changes) {
    try {
      const got = await session.setParam(c.name, c.to);
      const ok = Math.fround(got.value) === Math.fround(c.to);
      results.push({ name: c.name, ok, note: ok ? "saved" : `the flight controller kept ${got.value}` });
    } catch (e) {
      results.push({ name: c.name, ok: false, note: e instanceof Error ? e.message : "failed" });
    }
    onProgress?.([...results]);
    if (!results[results.length - 1].ok) break;
  }
  return results;
}

export const CALIBRATIONS = [
  { id: "gyro", title: "Gyroscope", hint: "Keep the aircraft completely still.", params: [1, 0, 0, 0, 0, 0, 0] },
  { id: "level", title: "Level horizon", hint: "Put the aircraft on a level surface, in its flying attitude.", params: [0, 0, 0, 0, 2, 0, 0] },
  { id: "baro", title: "Barometer (ground pressure)", hint: "Keep the aircraft still and out of the wind.", params: [0, 0, 1, 0, 0, 0, 0] },
] as const;

const RESULT = ["done", "the flight controller is busy, try again", "refused", "not supported by this firmware", "failed", "in progress"];

export async function runCalibration(session: MavSession, params: readonly number[]): Promise<string> {
  assertDisarmed(session);
  const r = await session.sendCommand(CMD_CALIBRATE, [...params], 15000);
  return RESULT[r] ?? `result ${r}`;
}

export async function reboot(session: MavSession) {
  assertDisarmed(session);
  await session.sendCommand(CMD_REBOOT, [1], 3000).catch(() => {}); // the FC may reboot before it acks
}
