import type { Link } from "./Link";
import {
  MSG, MavParser, PARAM_TYPE, decodeCommandLong, decodeParamRequestRead, encodeCommandAck, decodeParamSet,
  encodeAttitude, encodeHeartbeat, encodeParamValue, encodeStatusText, encodeV2,
} from "../mavlink/codec";
import { MAV_CMD_DO_SEND_BANNER } from "../firmware/detect";

/** A scripted fake FC: heartbeats, a moving attitude, and a banner on request. For UI work without hardware. */
export class MockLink implements Link {
  readonly kind = "mock" as const;
  private subs = new Set<(d: Uint8Array) => void>();
  private parser = new MavParser();
  private timer?: ReturnType<typeof setInterval>;
  private seq = 0;
  /** name, value, type */
  params: [string, number, number][] = [
    ["ARMING_CHECK", 1, PARAM_TYPE.INT32], ["FLTMODE_CH", 8, PARAM_TYPE.INT8],
    ["FLTMODE1", 0, PARAM_TYPE.INT8], ["FLTMODE2", 5, PARAM_TYPE.INT8], ["FLTMODE3", 5, PARAM_TYPE.INT8],
    ["FLTMODE4", 5, PARAM_TYPE.INT8], ["FLTMODE5", 5, PARAM_TYPE.INT8], ["FLTMODE6", 11, PARAM_TYPE.INT8],
    ["SERVO1_FUNCTION", 4, PARAM_TYPE.INT16], ["SERVO2_FUNCTION", 19, PARAM_TYPE.INT16],
    ["SERVO3_FUNCTION", 70, PARAM_TYPE.INT16], ["SERVO4_FUNCTION", 21, PARAM_TYPE.INT16],
    ["SERVO5_FUNCTION", 0, PARAM_TYPE.INT16], ["Q_ENABLE", 0, PARAM_TYPE.INT8],
    ["THR_FAILSAFE", 0, PARAM_TYPE.INT8], ["THR_FS_VALUE", 950, PARAM_TYPE.INT16],
    ["FS_SHORT_ACTN", 0, PARAM_TYPE.INT8], ["FS_LONG_ACTN", 0, PARAM_TYPE.INT8],
    ["LIM_ROLL_CD", 4500, PARAM_TYPE.INT16], ["LIM_PITCH_MAX", 2000, PARAM_TYPE.INT16],
    ["RLL2SRV_P", 0.9, PARAM_TYPE.REAL32], ["ARSPD_FBW_MIN", 9, PARAM_TYPE.INT8],
  ];
  /** Indexes the first full-list pass "loses", to exercise re-requests. */
  dropOnList = new Set<number>();
  armed = false;
  /** Commands received, newest last. */
  commands: number[] = [];
  /**
   * `stratos` mimics a real Stratos build: the stock banner (it says plain "ArduPlane V4.7.3") and the fork-only
   * adaptive pitch trim parameters. Without it the mock is stock upstream ArduPilot.
   */
  constructor(private banner = ["ArduPlane V4.7.3 (a1b2c3d4)", "ChibiOS: 1234abcd"], opts: { stratos?: boolean } = {}) {
    if (opts.stratos) this.params.push(["PTCH_TRIM_SPD1", 15, PARAM_TYPE.REAL32], ["PTCH_TRIM_SPD2", 25, PARAM_TYPE.REAL32], ["PTCH_TRIM_OFS1", 2, PARAM_TYPE.REAL32]);
  }

  async open() {
    this.timer = setInterval(() => {
      const t = Date.now() / 1000;
      this.emit(this.frame(MSG.HEARTBEAT, encodeHeartbeat({ type: 1, autopilot: 3, baseMode: this.armed ? 209 : 81, customMode: 0, systemStatus: 3 })));
      this.emit(this.frame(MSG.ATTITUDE, encodeAttitude({ roll: 0.4 * Math.sin(t), pitch: 0.15 * Math.sin(t / 2), yaw: t % 6.28 })));
    }, 500);
  }
  async close() { clearInterval(this.timer); }
  async write(data: Uint8Array) {
    for (const f of this.parser.push(data)) {
      if (f.msgid === MSG.COMMAND_LONG) {
        const cmd = decodeCommandLong(f.payload).command;
        this.commands.push(cmd);
        if (cmd === MAV_CMD_DO_SEND_BANNER) for (const line of this.banner) this.emit(this.frame(MSG.STATUSTEXT, encodeStatusText(6, line)));
        else {
          if (cmd === 241) this.emit(this.frame(MSG.STATUSTEXT, encodeStatusText(6, "Calibration complete")));
          this.emit(this.frame(MSG.COMMAND_ACK, encodeCommandAck(cmd, 0)));
        }
      }
      if (f.msgid === MSG.PARAM_REQUEST_LIST)
        this.params.forEach((_, i) => { if (!this.dropOnList.has(i)) this.sendParam(i); });
      if (f.msgid === MSG.PARAM_REQUEST_READ) {
        const r = decodeParamRequestRead(f.payload);
        const i = r.name ? this.params.findIndex((p) => p[0] === r.name) : r.index;
        if (this.params[i]) this.sendParam(i);
      }
      if (f.msgid === MSG.PARAM_SET) {
        const s = decodeParamSet(f.payload);
        const i = this.params.findIndex((p) => p[0] === s.name);
        if (i >= 0) { this.params[i][1] = s.value; this.sendParam(i, 0xffff); }
      }
    }
  }
  onData(cb: (d: Uint8Array) => void) { this.subs.add(cb); return () => this.subs.delete(cb); }
  private sendParam(i: number, index = i) {
    const [name, value, type] = this.params[i];
    this.emit(this.frame(MSG.PARAM_VALUE, encodeParamValue({ name, value, type, count: this.params.length, index })));
  }
  private frame(id: number, p: Uint8Array) { return encodeV2(id, p, this.seq++ & 0xff, 1, 1); }
  emit(data: Uint8Array) { this.subs.forEach((cb) => cb(data)); }
}
