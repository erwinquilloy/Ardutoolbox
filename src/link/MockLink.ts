import type { Link } from "./Link";

/** Replays canned bytes so the UI can be built without hardware or SITL. */
export class MockLink implements Link {
  readonly kind = "mock" as const;
  private subs = new Set<(d: Uint8Array) => void>();
  async open() {}
  async close() {}
  async write(_data: Uint8Array) {}
  onData(cb: (d: Uint8Array) => void) {
    this.subs.add(cb);
    return () => this.subs.delete(cb);
  }
  emit(data: Uint8Array) { this.subs.forEach((cb) => cb(data)); }
}
