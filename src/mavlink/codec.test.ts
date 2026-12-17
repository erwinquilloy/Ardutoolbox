import { describe, expect, it } from "vitest";
import { MAV_CMD_DO_SEND_BANNER } from "../firmware/detect";
import { CMD_CALIBRATE, CMD_REBOOT } from "../wizard/apply";
import { MSG, MavParser, crcX25, decodeCommandLong, decodeHeartbeat, decodeStatusText, encodeCommandLong, encodeHeartbeat, encodeStatusText, encodeV2 } from "./codec";

describe("codec", () => {
  it("crc matches an independent bitwise CRC-16/MCRF4XX", () => {
    const ref = (bytes: number[]) => {
      let crc = 0xffff;
      for (const b of bytes) { crc ^= b; for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >> 1) ^ 0x8408 : crc >> 1; }
      return crc;
    };
    const data = Uint8Array.from([9, 0, 0, 1, 1, 0, 0, 0, 0, 0, 2, 3, 81, 4, 3]);
    expect(crcX25(data, 50)).toBe(ref([...data, 50]));
    expect(ref([...new TextEncoder().encode("123456789")])).toBe(0x6f91); // sanity-check the reference itself
  });
  it("round-trips a v2 heartbeat", () => {
    const hb = { type: 1, autopilot: 3, baseMode: 81, customMode: 7, systemStatus: 4 };
    const [f] = new MavParser().push(encodeV2(MSG.HEARTBEAT, encodeHeartbeat(hb), 5, 1, 1));
    expect(f.sysid).toBe(1);
    expect(decodeHeartbeat(f.payload)).toEqual(hb);
  });
  it("round-trips statustext with trailing-zero trimming", () => {
    const [f] = new MavParser().push(encodeV2(MSG.STATUSTEXT, encodeStatusText(6, "ArduPlane V4.5.7 (a1b2c3d4)"), 0));
    expect(decodeStatusText(f.payload)).toEqual({ severity: 6, text: "ArduPlane V4.5.7 (a1b2c3d4)" });
  });
  it("round-trips command_long", () => {
    const c = { command: 42428, params: [1, 2], targetSystem: 1, targetComponent: 1 };
    const [f] = new MavParser().push(encodeV2(MSG.COMMAND_LONG, encodeCommandLong(c), 0));
    expect(decodeCommandLong(f.payload)).toMatchObject({ command: 42428, targetSystem: 1, params: [1, 2, 0, 0, 0, 0, 0] });
  });
  it("handles split chunks, garbage and bad CRC", () => {
    const good = encodeV2(MSG.HEARTBEAT, encodeHeartbeat({ type: 1, autopilot: 3, baseMode: 0, customMode: 0, systemStatus: 3 }), 1);
    const bad = Uint8Array.from(good); bad[bad.length - 1] ^= 0xff;
    const p = new MavParser();
    expect(p.push(Uint8Array.from([1, 2, 3, ...bad]))).toHaveLength(0);
    expect(p.push(good.subarray(0, 5))).toHaveLength(0);
    expect(p.push(good.subarray(5))).toHaveLength(1);
  });

  it("uses the command numbers from the MAVLink spec (checked with tools/verify-mavlink.py)", () => {
    expect(MAV_CMD_DO_SEND_BANNER).toBe(42428); // ardupilotmega.xml, not common.xml
    expect(CMD_CALIBRATE).toBe(241);
    expect(CMD_REBOOT).toBe(246);
  });
});
