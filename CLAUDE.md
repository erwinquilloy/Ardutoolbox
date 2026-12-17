# Ardutoolbox: project context

A simple, button-driven configurator for ArduPilot, aimed at end users, not programmers.
Not a ground control station. Basic setup via buttons and a wizard, plus parameter and mission
editing for advanced users.

## Licence
GPL-3.0-only (decided by the owner). Chosen so the GPL-3.0 glTF aircraft models from ArduConfigurator and INAV Configurator can be
bundled. LICENSE is the standard text, public/models/ATTRIBUTION.md lists each model's source and commit. Per-model original
authorship is NOT verified. Keep the attribution file updated when adding or changing models.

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
  `MAV_CMD_DO_SEND_BANNER` (42428, ardupilotmega dialect), as Mission Planner's Messages tab does. See `src/firmware/detect.ts`.
- Flavor is Stratos (our custom ArduPilot fork) or upstream. A real Stratos build keeps the STOCK banner
  ("ArduPlane V4.7.3", checked in the fork source), so the banner cannot tell it apart. Stratos is detected from the
  parameter list: any fork-only parameter (`STRATOS_FINGERPRINT` in `src/firmware/detect.ts`: PTCH_TRIM_SPD1/2,
  PTCH_TRIM_OFS1, RC_32CH_ENABLE) marks it, and a later banner never downgrades it. A banner line containing "Stratos" still counts.
- Parameters and metadata: Stratos build -> bundled Stratos metadata `public/metadata/stratos/<Vehicle>.json`, otherwise upstream
  `apm.pdef.json` (`src/params/metadata.ts`, `metadataCandidates`). If the Stratos file is missing the editor falls back to
  upstream and says so. The Stratos files are NOT generated yet: make them with ArduPilot's param_parse from the Stratos source.
- Flashing: fetch builds from ArduPilot's firmware server (`src/firmware/manifest.ts`). Only offer builds
  matching the detected board ID. Refuse to flash while armed. Flashing is built last (riskiest).

## Status
Done:
- MAVLink v1/v2 codec (heartbeat, statustext, attitude, command_long/ack, param request/value/set), MavSession (banner, params,
  sendCommand with ack, isArmed), WebSerialLink, scripted MockLink FC, banner detection, connection screen.
- Parameters: full download with dropped-index recovery, verified writes, searchable editor, metadata (enums, ranges),
  .param export and diff-before-import.
- Wizard (src/wizard): Aircraft (frame pick, pre-selected from FC params), Calibrate (gyro, level, baro), Flight modes
  (3-position switch layouts), Safety (RC-loss failsafe), Advanced (parameter editor). 3D model (src/model3d, three.js via
  react-three-fiber) follows the chosen frame and live attitude. Bundled glTF models (public/models) for plane, wing, V-tail, quad X/+,
  hex, octo; the split-elevon wing and the tilt-rotor tricopter use the simple built-in shapes (no glTF yet). Model space is
  nose -Z, up +Y, right +X; rotation signs are unit-tested (src/model3d/attitude.test.ts).
- Frames: conventional plane, flying wing, flying wing with split elevons (inner/outer, servos 1+4 left, 2+5 right), V-tail,
  tilt-rotor tricopter (front motors 1+2 tilt via Q_TILT_MASK=3, rear motor 4 fixed; three passes with a restart between, since Q_ params appear only after Q_ENABLE then Q_TILT_ENABLE), quad X/+, hex X, octo X.
- Recipes are data (src/wizard/recipes.ts). Every button previews the exact diff, writes one by one, reads each back, and
  stops at the first failure. Writes, calibration and reboot are refused while armed.
Tests: 34 (codec, detection, session, parfile, metadata, params, recipes, frame detection, apply, armed guard, calibration).
Verified against the ArduPilot source (commit 209b64a; sparse clone of ArduPlane, ArduCopter, libraries/AP_Motors and SRV_Channel):
recipe parameter names and numbers (SERVO functions, plane and copter mode numbers, frame class/type, failsafe params, the
tilt-tricopter layout and Q_TILT_MASK). Not yet run on a real FC.
Also verified against ArduPilot/mavlink (commit ed44169) with `python3 tools/verify-mavlink.py <message_definitions/v1.0>`:
every CRC_EXTRA seed, payload size and field offset in the codec, and the command numbers. That check found one real bug:
MAV_CMD_DO_SEND_BANNER is 42428 (ardupilotmega dialect), not 3000, so banner replay (and Stratos detection) would have failed
on a real FC. The calibration layout (gyro p1=1, baro p3=1, level/trim p5=2) was confirmed in ArduPilot's GCS_Common.cpp.
STILL UNVERIFIED: the firmware manifest URL and the autotest metadata URL (autotest.ardupilot.org may lack CORS; the app
offers "Load metadata file"). Rerun the script whenever messages or commands are added.
Not built yet: 6-position accel and compass calibration, live radio (RC_CHANNELS) check, motor test, battery failsafe,
UDP/TCP, missions, flashing, Stratos-specific wizard steps.

## Open questions
1. Generate and bundle the Stratos apm.pdef.json per vehicle (needs a param_parse run on master_custom_4.7.x).
2. UX direction: see "Ease of use" below.
3. Which vehicles first: planes, copters, or both.

## Ease of use (direction, after reviewing ArduConfigurator v1.6.0)
ArduConfigurator is a left-nav tool (Setup, Ports, Receiver, Motors, Failsafe, Tuning, OSD, ...) with Basic/Expert switch, demo
vehicles and staged "Apply" buttons. Ardutoolbox should be simpler: one guided path first (connect, frame, calibrate, radio,
modes, failsafe, check), a plain-language "what's wrong" list instead of raw parameters, Basic by default with Expert one switch away.

## Planned order
1. (done) MAVLink layer + Web Serial + connection screen.
2. (done) Parameter read/write and editor using metadata.
3. (first version done) Setup wizard with the 3D model. Next: 6-pos accel + compass cal, RC check, motor test.
4. UDP/TCP (desktop wrapper).
5. Mission editor.
6. Firmware flashing.

## Commands
`npm install`, `npm run dev`, `npm test`, `npm run build`.
