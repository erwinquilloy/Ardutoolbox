import type { Link } from "./Link";

/** USB serial through the browser's Web Serial API (Chrome / Edge). Must be created from a user click. */
export class WebSerialLink implements Link {
  readonly kind = "serial" as const;
  private port?: SerialPort;
  private writer?: WritableStreamDefaultWriter<Uint8Array>;
  private subs = new Set<(d: Uint8Array) => void>();
  private running = false;
  constructor(private baud = 115200) {}

  async open() {
    this.port = await navigator.serial.requestPort();
    await this.port.open({ baudRate: this.baud });
    this.writer = this.port.writable!.getWriter();
    this.running = true;
    void this.readLoop();
  }
  private async readLoop() {
    const reader = this.port!.readable!.getReader();
    try {
      while (this.running) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) this.subs.forEach((cb) => cb(value));
      }
    } finally { reader.releaseLock(); }
  }
  async close() {
    this.running = false;
    this.writer?.releaseLock();
    await this.port?.close().catch(() => {});
  }
  async write(data: Uint8Array) { await this.writer!.write(data); }
  onData(cb: (d: Uint8Array) => void) { this.subs.add(cb); return () => this.subs.delete(cb); }
}
