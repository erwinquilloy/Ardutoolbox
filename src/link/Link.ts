/** A byte transport to a flight controller. Serial, UDP, TCP and Mock all implement this. */
export type LinkKind = "serial" | "udp" | "tcp" | "mock";

export interface LinkConfig {
  kind: LinkKind;
  /** serial: baud rate; udp/tcp: ignored */
  baud?: number;
  /** udp/tcp: host and port (UDP/TCP need the desktop build; browsers have no raw sockets) */
  host?: string;
  port?: number;
}

export interface Link {
  readonly kind: LinkKind;
  open(): Promise<void>;
  close(): Promise<void>;
  write(data: Uint8Array): Promise<void>;
  onData(cb: (data: Uint8Array) => void): () => void;
}

/** Which link kinds the current runtime can open. */
export function availableLinks(isDesktop: boolean): LinkKind[] {
  const kinds: LinkKind[] = ["mock"];
  if (typeof navigator !== "undefined" && "serial" in navigator) kinds.push("serial");
  if (isDesktop) kinds.push("udp", "tcp");
  return kinds;
}
