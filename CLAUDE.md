# Ardutoolbox: project context

A simple, button-driven configurator for ArduPilot, aimed at end users, not programmers.
Not a ground control station. Basic setup via buttons and a wizard, plus parameter and mission
editing for advanced users.

## Goals
- Intuitive step-by-step setup: connect, pick frame, calibrate, radio and modes, failsafes, pre-flight check.
- 3D aircraft model that follows the selected frame (plane, wing, quad, hex, VTOL) and live attitude.
- Parameter editor (search, diff, import/export `.param`) and a basic mission editor on a map. Both under "Advanced".
- Every setup button is data (a recipe of parameter writes and MAVLink commands), not hard-coded UI logic.

## Platform
- Web app first (Vite, React, TypeScript), later wrapped as a desktop exe (Tauri or Electron).
- Links: USB serial (Web Serial, Chrome/Edge only), WiFi/UDP and TCP. UDP/TCP need the desktop build
  (browsers have no raw sockets). All links implement `Link` in `src/link/Link.ts`; `MockLink` is for UI work.
- Develop against ArduPilot SITL (MAVLink over TCP) and the mock link.

## Firmware
- Detect the running firmware from the boot banner (STATUSTEXT). When already booted, replay it with
  `MAV_CMD_DO_SEND_BANNER` (3000), as Mission Planner's Messages tab does. See `src/firmware/detect.ts`.
- Flavor is Stratos (our custom ArduPilot fork) or upstream. Stratos is currently detected by any banner
  line containing "Stratos". The exact banner format is NOT confirmed yet.
- Parameters and metadata: Stratos build -> Stratos metadata, otherwise upstream `apm.pdef.json`
  (`src/params/metadata.ts`). The Stratos metadata location is not set yet, it falls back to upstream.
- Flashing: fetch builds from ArduPilot's firmware server (`src/firmware/manifest.ts`). Only offer builds
  matching the detected board ID. Refuse to flash while armed. Flashing is built last (riskiest).

## Status
Done: MAVLink v1/v2 codec (heartbeat, statustext, attitude, command_long, param_request_list/read, param_value, param_set),
MavSession, WebSerialLink, scripted MockLink FC (incl. params, dropped-index recovery), banner detection, connection screen,
parameters: full download with re-request of dropped indexes, verified writes (read back, shows if FC kept a different value),
searchable editor, enum dropdowns and range warnings from metadata, .param export, .param import with diff and confirm.
Tests: codec, detection, session, parfile, metadata, params over MockLink (18).
Unverified: manifest and metadata URLs (written from memory; autotest.ardupilot.org may also lack CORS headers, so the app
offers "Load metadata file"). CRC_EXTRA seeds are from memory. Serial has never run against a real FC or SITL.
Not built yet: wizard, 3D model, UDP/TCP, missions, flashing.

## Open questions
1. Exact Stratos banner text (paste the Mission Planner Messages-tab lines).
2. Where the Stratos parameter metadata lives (repo path or URL).
3. Which vehicles first: planes, copters, or both.

## Planned order
1. (done) MAVLink layer + Web Serial + connection screen.
2. (done) Parameter read/write and editor using metadata.
3. Setup wizard with the 3D model.
4. UDP/TCP (desktop wrapper).
5. Mission editor.
6. Firmware flashing.

## Commands
`npm install`, `npm run dev`, `npm test`, `npm run build`.
