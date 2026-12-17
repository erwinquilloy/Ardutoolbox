/** Minimal MAVLink v1/v2 codec: only the messages the toolbox uses so far. */

export const MSG = {
  HEARTBEAT: 0,
  ATTITUDE: 30,
  COMMAND_LONG: 76,
  STATUSTEXT: 253,
} as const;

/** CRC_EXTRA seeds from the MAVLink common dialect. Unknown ids are skipped, as their CRC can't be checked. */
const CRC_EXTRA: Record<number, number> = { 0: 50, 30: 39, 76: 152, 253: 83 };
/** Full v2 payload sizes (including extension fields). */
const PAYLOAD_LEN: Record<number, number> = { 0: 9, 30: 28, 76: 33, 253: 54 };

export interface Frame {
  version: 1 | 2;
  seq: number;
  sysid: number;
  compid: number;
  msgid: number;
  payload: Uint8Array; // v2 payloads are zero-padded back to full length
}

export function crcX25(bytes: Uint8Array, extra: number): number {
  let crc = 0xffff;
  const step = (b: number) => {
    let t = b ^ (crc & 0xff);
    t = (t ^ (t << 4)) & 0xff;
    crc = ((crc >> 8) ^ (t << 8) ^ (t << 3) ^ (t >> 4)) & 0xffff;
  };
  for (const b of bytes) step(b);
  step(extra);
  return crc;
}

export function encodeV2(msgid: number, payload: Uint8Array, seq: number, sysid = 255, compid = 190): Uint8Array {
  const extra = CRC_EXTRA[msgid];
  if (extra === undefined) throw new Error(`unknown message ${msgid}`);
  let len = payload.length;
  while (len > 1 && payload[len - 1] === 0) len--; // v2 trims trailing zeros
  const out = new Uint8Array(10 + len + 2);
  out.set([0xfd, len, 0, 0, seq & 0xff, sysid, compid, msgid & 0xff, (msgid >> 8) & 0xff, (msgid >> 16) & 0xff]);
  out.set(payload.subarray(0, len), 10);
  const crc = crcX25(out.subarray(1, 10 + len), extra);
  out[10 + len] = crc & 0xff;
  out[11 + len] = crc >> 8;
  return out;
}

/** Incremental stream parser. Feed it bytes in any chunking; it returns the frames completed. */
export class MavParser {
  private buf: number[] = [];

  push(data: Uint8Array): Frame[] {
    for (const b of data) this.buf.push(b);
    const frames: Frame[] = [];
    for (;;) {
      const i = this.buf.findIndex((b) => b === 0xfd || b === 0xfe);
      if (i < 0) { this.buf = []; break; }
      if (i > 0) this.buf.splice(0, i);
      const v2 = this.buf[0] === 0xfd;
      if (this.buf.length < 2) break;
      const len = this.buf[1];
      const signed = v2 && (this.buf[2] & 0x01) !== 0;
      const total = (v2 ? 12 : 8) + len + (signed ? 13 : 0);
      if (this.buf.length < total) break;
      const raw = Uint8Array.from(this.buf.slice(0, total));
      const f = this.decode(raw, v2, len);
      if (f) { frames.push(f); this.buf.splice(0, total); }
      else this.buf.splice(0, 1); // bad frame: resync after the start byte
    }
    return frames;
  }

  private decode(raw: Uint8Array, v2: boolean, len: number): Frame | null {
    const hdr = v2 ? 10 : 6;
    const msgid = v2 ? raw[7] | (raw[8] << 8) | (raw[9] << 16) : raw[5];
    const extra = CRC_EXTRA[msgid];
    if (extra === undefined) return null;
    const crc = crcX25(raw.subarray(1, hdr + len), extra);
    if ((raw[hdr + len] | (raw[hdr + len + 1] << 8)) !== crc) return null;
    const full = PAYLOAD_LEN[msgid];
    const payload = new Uint8Array(Math.max(full, len));
    payload.set(raw.subarray(hdr, hdr + len));
    return v2
      ? { version: 2, seq: raw[4], sysid: raw[5], compid: raw[6], msgid, payload }
      : { version: 1, seq: raw[2], sysid: raw[3], compid: raw[4], msgid, payload };
  }
}

// ---- message encoders / decoders (little-endian, wire order = size-sorted) ----

export interface Heartbeat { type: number; autopilot: number; baseMode: number; customMode: number; systemStatus: number }
export function decodeHeartbeat(p: Uint8Array): Heartbeat {
  const v = new DataView(p.buffer, p.byteOffset, p.byteLength);
  return { customMode: v.getUint32(0, true), type: p[4], autopilot: p[5], baseMode: p[6], systemStatus: p[7] };
}
export function encodeHeartbeat(h: Heartbeat): Uint8Array {
  const p = new Uint8Array(9);
  new DataView(p.buffer).setUint32(0, h.customMode, true);
  p.set([h.type, h.autopilot, h.baseMode, h.systemStatus, 3], 4);
  return p;
}

export function decodeStatusText(p: Uint8Array): { severity: number; text: string } {
  const bytes = p.subarray(1, 51);
  const end = bytes.indexOf(0);
  return { severity: p[0], text: new TextDecoder().decode(end < 0 ? bytes : bytes.subarray(0, end)) };
}
export function encodeStatusText(severity: number, text: string): Uint8Array {
  const p = new Uint8Array(54);
  p[0] = severity;
  p.set(new TextEncoder().encode(text).subarray(0, 50), 1);
  return p;
}

export interface Attitude { roll: number; pitch: number; yaw: number }
export function decodeAttitude(p: Uint8Array): Attitude {
  const v = new DataView(p.buffer, p.byteOffset, p.byteLength);
  return { roll: v.getFloat32(4, true), pitch: v.getFloat32(8, true), yaw: v.getFloat32(12, true) };
}
export function encodeAttitude(a: Attitude): Uint8Array {
  const p = new Uint8Array(28);
  const v = new DataView(p.buffer);
  v.setFloat32(4, a.roll, true); v.setFloat32(8, a.pitch, true); v.setFloat32(12, a.yaw, true);
  return p;
}

export interface CommandLong { command: number; params: number[]; targetSystem: number; targetComponent: number }
export function encodeCommandLong(c: CommandLong): Uint8Array {
  const p = new Uint8Array(33);
  const v = new DataView(p.buffer);
  for (let i = 0; i < 7; i++) v.setFloat32(i * 4, c.params[i] ?? 0, true);
  v.setUint16(28, c.command, true);
  p[30] = c.targetSystem; p[31] = c.targetComponent; p[32] = 0;
  return p;
}
export function decodeCommandLong(p: Uint8Array): CommandLong {
  const v = new DataView(p.buffer, p.byteOffset, p.byteLength);
  return {
    params: Array.from({ length: 7 }, (_, i) => v.getFloat32(i * 4, true)),
    command: v.getUint16(28, true), targetSystem: p[30], targetComponent: p[31],
  };
}
