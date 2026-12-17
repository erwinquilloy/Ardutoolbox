/** ArduPilot's public firmware index. Lists every build per board, vehicle and version. */
export const MANIFEST_URL = "https://firmware.ardupilot.org/manifest.json.gz";

export interface FirmwareEntry {
  "mav-type": string;
  "vehicletype": string;
  platform: string;
  "mav-firmware-version": string;
  "mav-firmware-version-type": string; // OFFICIAL | BETA | DEV
  "board_id": number;
  url: string;
  format: string; // apj | hex | abin ...
  "git-sha"?: string;
}

export async function fetchManifest(): Promise<FirmwareEntry[]> {
  const res = await fetch(MANIFEST_URL);
  if (!res.ok) throw new Error(`manifest: HTTP ${res.status}`);
  // Browsers decompress gzip responses transparently only with Content-Encoding; handle both.
  const buf = await res.arrayBuffer();
  const text = await new Response(
    new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip")),
  ).text().catch(() => new TextDecoder().decode(buf));
  return (JSON.parse(text) as { firmware: FirmwareEntry[] }).firmware;
}

/** Builds that match this board and vehicle, newest first. Never offer a different board_id. */
export function matchBuilds(all: FirmwareEntry[], boardId: number, vehicleType: string): FirmwareEntry[] {
  return all
    .filter((f) => f.board_id === boardId && f.vehicletype === vehicleType && f.format === "apj")
    .sort((a, b) => b["mav-firmware-version"].localeCompare(a["mav-firmware-version"], undefined, { numeric: true }));
}
