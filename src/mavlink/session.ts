import type { Link } from "../link/Link";
import { MAV_CMD_DO_SEND_BANNER, detectFirmware, type FirmwareInfo } from "../firmware/detect";
import {
  MSG, MavParser, decodeAttitude, decodeHeartbeat, decodeStatusText,
  encodeCommandLong, encodeV2, type Attitude, type Heartbeat,
} from "./codec";

export interface SessionState {
  heartbeat?: Heartbeat;
  sysid?: number;
  compid?: number;
  banner: string[];
  firmware: FirmwareInfo;
  attitude?: Attitude;
}

/** Talks MAVLink over any Link: tracks the vehicle, collects the banner, identifies the firmware. */
export class MavSession {
  state: SessionState = { banner: [], firmware: { flavor: "unknown", vehicle: "Unknown" } };
  private parser = new MavParser();
  private seq = 0;
  private off?: () => void;
  private listeners = new Set<(s: SessionState) => void>();

  constructor(private link: Link) {}

  async start() {
    await this.link.open();
    this.off = this.link.onData((d) => this.ingest(d));
  }
  async stop() { this.off?.(); await this.link.close(); }
  subscribe(cb: (s: SessionState) => void) { this.listeners.add(cb); return () => this.listeners.delete(cb); }

  /** Ask the FC to replay its boot banner (what Mission Planner's Messages tab shows). */
  async requestBanner() {
    this.state.banner = [];
    await this.send(MSG.COMMAND_LONG, encodeCommandLong({
      command: MAV_CMD_DO_SEND_BANNER, params: [], targetSystem: this.state.sysid ?? 1, targetComponent: this.state.compid ?? 1,
    }));
  }

  private send(msgid: number, payload: Uint8Array) {
    return this.link.write(encodeV2(msgid, payload, this.seq++ & 0xff));
  }

  private ingest(data: Uint8Array) {
    for (const f of this.parser.push(data)) {
      if (f.msgid === MSG.HEARTBEAT) {
        const h = decodeHeartbeat(f.payload);
        if (h.autopilot === 8) continue; // MAV_AUTOPILOT_INVALID: GCS / bridge, not the FC
        this.state.heartbeat = h; this.state.sysid = f.sysid; this.state.compid = f.compid;
      } else if (f.msgid === MSG.STATUSTEXT) {
        this.state.banner.push(decodeStatusText(f.payload).text);
        this.state.firmware = detectFirmware(this.state.banner);
      } else if (f.msgid === MSG.ATTITUDE) {
        this.state.attitude = decodeAttitude(f.payload);
      }
    }
    this.state = { ...this.state };
    this.listeners.forEach((cb) => cb(this.state));
  }
}
