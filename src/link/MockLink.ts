import type { Link } from "./Link";
import { MSG, MavParser, decodeCommandLong, encodeAttitude, encodeHeartbeat, encodeStatusText, encodeV2 } from "../mavlink/codec";
import { MAV_CMD_DO_SEND_BANNER } from "../firmware/detect";

/** A scripted fake FC: heartbeats, a moving attitude, and a banner on request. For UI work without hardware. */
export class MockLink implements Link {
  readonly kind = "mock" as const;
  private subs = new Set<(d: Uint8Array) => void>();
  private parser = new MavParser();
  private timer?: ReturnType<typeof setInterval>;
  private seq = 0;
  constructor(private banner = ["ArduPlane V4.5.7 (a1b2c3d4)", "ChibiOS: 1234abcd", "Stratos build 12"]) {}

  async open() {
    this.timer = setInterval(() => {
      const t = Date.now() / 1000;
      this.emit(this.frame(MSG.HEARTBEAT, encodeHeartbeat({ type: 1, autopilot: 3, baseMode: 81, customMode: 0, systemStatus: 3 })));
      this.emit(this.frame(MSG.ATTITUDE, encodeAttitude({ roll: 0.4 * Math.sin(t), pitch: 0.15 * Math.sin(t / 2), yaw: t % 6.28 })));
    }, 500);
  }
  async close() { clearInterval(this.timer); }
  async write(data: Uint8Array) {
    for (const f of this.parser.push(data)) {
      if (f.msgid === MSG.COMMAND_LONG && decodeCommandLong(f.payload).command === MAV_CMD_DO_SEND_BANNER)
        for (const line of this.banner) this.emit(this.frame(MSG.STATUSTEXT, encodeStatusText(6, line)));
    }
  }
  onData(cb: (d: Uint8Array) => void) { this.subs.add(cb); return () => this.subs.delete(cb); }
  private frame(id: number, p: Uint8Array) { return encodeV2(id, p, this.seq++ & 0xff, 1, 1); }
  emit(data: Uint8Array) { this.subs.forEach((cb) => cb(data)); }
}
