import type { Link } from "../link/Link";
import { MAV_CMD_DO_SEND_BANNER, detectFirmware, isStratosParam, type FirmwareInfo } from "../firmware/detect";
import {
  MSG, MavParser, decodeAttitude, decodeCommandAck, decodeHeartbeat, decodeParamValue, decodeStatusText,
  encodeCommandLong, encodeParamRequestList, encodeParamRequestRead, encodeParamSet, encodeV2,
  type Attitude, type Heartbeat,
} from "./codec";

export interface Param { name: string; value: number; type: number; index: number }

export interface SessionState {
  heartbeat?: Heartbeat;
  sysid?: number;
  compid?: number;
  banner: string[];
  firmware: FirmwareInfo;
  attitude?: Attitude;
  params: Map<string, Param>;
  paramCount: number;
  paramsLoading: boolean;
  /** Bumps whenever a parameter changes, so views can memoise on it (the Map itself is mutated in place). */
  paramsRev: number;
}

/** Armed flag from the heartbeat base mode (MAV_MODE_FLAG_SAFETY_ARMED). */
export const isArmed = (s: SessionState) => ((s.heartbeat?.baseMode ?? 0) & 0x80) !== 0;

export interface SessionOptions {
  /** Silence (ms) that ends a parameter download pass. */
  quietMs?: number;
  /** Wait (ms) for a PARAM_SET echo before retrying. */
  setTimeoutMs?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Talks MAVLink over any Link: tracks the vehicle, identifies the firmware, reads and writes parameters. */
export class MavSession {
  state: SessionState = {
    banner: [], firmware: { flavor: "unknown", vehicle: "Unknown" },
    params: new Map(), paramCount: 0, paramsLoading: false, paramsRev: 0,
  };
  private parser = new MavParser();
  private seq = 0;
  private off?: () => void;
  private listeners = new Set<(s: SessionState) => void>();
  private seenIndex = new Set<number>();
  private stratosSeen = false;
  private lastParamAt = 0;
  private waiters = new Map<string, (p: Param) => void>();
  private ackWaiters = new Map<number, (result: number) => void>();
  private quietMs: number;
  private setTimeoutMs: number;

  constructor(private link: Link, opts: SessionOptions = {}) {
    this.quietMs = opts.quietMs ?? 1500;
    this.setTimeoutMs = opts.setTimeoutMs ?? 1000;
  }

  async start() {
    await this.link.open();
    this.off = this.link.onData((d) => this.ingest(d));
  }
  async stop() { this.off?.(); await this.link.close(); }
  subscribe(cb: (s: SessionState) => void) { this.listeners.add(cb); return () => this.listeners.delete(cb); }

  private get target() { return [this.state.sysid ?? 1, this.state.compid ?? 1] as const; }

  /** Ask the FC to replay its boot banner (what Mission Planner's Messages tab shows). */
  async requestBanner() {
    this.state.banner = [];
    await this.send(MSG.COMMAND_LONG, encodeCommandLong({
      command: MAV_CMD_DO_SEND_BANNER, params: [], targetSystem: this.target[0], targetComponent: this.target[1],
    }));
  }

  /** Download every parameter: one full-list pass, then re-request any indexes that were dropped. */
  async readAllParams(): Promise<void> {
    this.state.params = new Map(); this.state.paramCount = 0; this.state.paramsRev++; this.seenIndex = new Set();
    this.state.paramsLoading = true; this.emit();
    try {
      await this.send(MSG.PARAM_REQUEST_LIST, encodeParamRequestList(...this.target));
      await this.waitQuiet();
      for (let round = 0; round < 4; round++) {
        const missing: number[] = [];
        for (let i = 0; i < this.state.paramCount; i++) if (!this.seenIndex.has(i)) missing.push(i);
        if (missing.length === 0) break;
        for (const i of missing) { await this.send(MSG.PARAM_REQUEST_READ, encodeParamRequestRead(...this.target, "", i)); await sleep(2); }
        await this.waitQuiet();
      }
      if (this.state.params.size === 0) throw new Error("No parameters received from the flight controller");
    } finally { this.state.paramsLoading = false; this.emit(); }
  }

  /** Write one parameter and read back what the FC actually stored. */
  async setParam(name: string, value: number): Promise<Param> {
    const cur = this.state.params.get(name);
    if (!cur) throw new Error(`Unknown parameter ${name}`);
    for (let attempt = 0; attempt < 3; attempt++) {
      const echo = new Promise<Param>((res) => this.waiters.set(name, res));
      await this.send(MSG.PARAM_SET, encodeParamSet(...this.target, name, value, cur.type));
      const got = await Promise.race([echo, sleep(this.setTimeoutMs).then(() => undefined)]);
      this.waiters.delete(name);
      if (got) return got;
    }
    throw new Error(`No reply writing ${name}`);
  }

  /** Send a COMMAND_LONG and wait for its COMMAND_ACK. Resolves with MAV_RESULT (0 = accepted). */
  async sendCommand(command: number, params: number[] = [], timeoutMs = 3000): Promise<number> {
    const ack = new Promise<number>((res) => this.ackWaiters.set(command, res));
    await this.send(MSG.COMMAND_LONG, encodeCommandLong({ command, params, targetSystem: this.target[0], targetComponent: this.target[1] }));
    const r = await Promise.race([ack, sleep(timeoutMs).then(() => undefined)]);
    this.ackWaiters.delete(command);
    if (r === undefined) throw new Error("The flight controller did not answer");
    return r;
  }

  private async waitQuiet() {
    this.lastParamAt = Date.now();
    while (Date.now() - this.lastParamAt < this.quietMs) {
      if (this.state.paramCount > 0 && this.seenIndex.size >= this.state.paramCount) return;
      await sleep(10);
    }
  }

  private send(msgid: number, payload: Uint8Array) {
    return this.link.write(encodeV2(msgid, payload, this.seq++ & 0xff));
  }

  private emit() {
    this.state = { ...this.state };
    this.listeners.forEach((cb) => cb(this.state));
  }

  private ingest(data: Uint8Array) {
    for (const f of this.parser.push(data)) {
      if (f.msgid === MSG.HEARTBEAT) {
        const h = decodeHeartbeat(f.payload);
        if (h.autopilot === 8) continue; // MAV_AUTOPILOT_INVALID: GCS / bridge, not the FC
        this.state.heartbeat = h; this.state.sysid = f.sysid; this.state.compid = f.compid;
      } else if (f.msgid === MSG.STATUSTEXT) {
        this.state.banner.push(decodeStatusText(f.payload).text);
        const fw = detectFirmware(this.state.banner);
        // A fingerprint parameter already seen keeps the build marked Stratos: its banner is the stock one.
        this.state.firmware = this.stratosSeen && fw.flavor !== "stratos" ? { ...fw, flavor: "stratos" } : fw;
      } else if (f.msgid === MSG.ATTITUDE) {
        this.state.attitude = decodeAttitude(f.payload);
      } else if (f.msgid === MSG.COMMAND_ACK) {
        const a = decodeCommandAck(f.payload);
        if (a.result !== 5) this.ackWaiters.get(a.command)?.(a.result); // 5 = in progress, keep waiting
      } else if (f.msgid === MSG.PARAM_VALUE) {
        const v = decodeParamValue(f.payload);
        const p: Param = { name: v.name, value: v.value, type: v.type, index: v.index };
        this.state.params.set(v.name, p);
        if (!this.stratosSeen && isStratosParam(v.name)) {
          this.stratosSeen = true;
          this.state.firmware = { ...this.state.firmware, flavor: "stratos" };
        }
        this.state.paramCount = v.count;
        this.state.paramsRev++;
        if (v.index !== 0xffff) this.seenIndex.add(v.index); // 0xFFFF = unsolicited echo of a PARAM_SET
        this.lastParamAt = Date.now();
        this.waiters.get(v.name)?.(p);
      }
    }
    this.emit();
  }
}
