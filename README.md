# Ardutoolbox

**Ardutoolbox** is a browser-based setup and configuration tool for ArduPilot, with first-class support for **ArduPlane Stratos**, the custom ArduPlane fork. Connect a flight controller over USB (Web Serial) or WebSocket. You can then flash firmware, set up ports, inputs and outputs, calibrate, lay out the OSD, and edit parameters, all without installing a ground station.

**Live app:** <https://ardutoolbox.pages.dev> · current version **0.1.0**

## Forked from ArduConfigurator

Ardutoolbox is a fork of **[ArduConfigurator](https://github.com/j-w9/arduconfigurator)** by **j-w9**, which builds on the original [ArduConfigurator by jb-01](https://github.com/jb-01/ArduConfigurator). Nearly all of the engine is their work: the MAVLink codec and session layer, transports, firmware flashing, parameter metadata, the runtime state machine, the test harnesses, and most of the UI. It stays under their copyright and the GPL-3.0 licence. Ardutoolbox tracks it through the `upstream` remote and takes its fixes as they land.

If you fly stock ArduPilot multirotors, the upstream project at <https://arduconfigurator.com> is the place to start.

## What is different in Ardutoolbox

**Stratos support**
- Detects Stratos firmware from its parameters and loads the Stratos parameter descriptions ahead of the stock ArduPlane ones.
- 19 extra OSD elements from Stratos (radar, ADS-B and more) in the OSD editor.
- A Stratos settings panel on the OSD tab: radar, ADS-B alert, warnings and display options.
- Names retired Stratos option bits (for example RC_OPTIONS bit 20). Unnamed bits read "Unnamed bit N".

**Interface**
- New header: Ardutoolbox wordmark with the version under it, Stratos mark, connection pickers beside Connect, and mode controls on the right. The sensor strip shows labels, as INAV Configurator does.
- Reordered left rail with a self-drawn icon set: Firmware Flasher first, then Setup, Ports, Inputs/Outputs. MavFTP is grouped with the logs and records.
- Status landing page with the 3D aircraft model, Connect and baud selection. The demo vehicles are removed.
- Larger type, buttons and badges. Phone layout with a single scrolling tab row; tablet layout with brand left and controls right.
- An About dialog with source, Stratos links and credits.

**Simplified for end users**
- The Wizard (upstream's Guided Setup) and the CAN Bus tab only appear in Expert mode.
- MAVLink signing is removed from Ports. The thermal calibration card is removed.
- Outputs sub-tabs are named Output Test and Output Mapping.

**OSD editor**
- Wider preview column and taller canvas. Elements are placed by dragging (the typed X/Y column is removed).
- Clear screen button, Screen ON / Screen OFF toggle, and no centre crosshair overlay.

**Missions (groundwork)**
- Mission download, upload and clear over MAVLink in the core runtime, with tests. There is no mission editor screen yet.

## Preview

Upstream ArduConfigurator screens (Ardutoolbox uses its own header, rail and landing):

Pre-connect landing:

![Landing](docs/images/configurator-landing-ui.png)

Connected setup view:

![Setup](docs/images/configurator-setup-ui.png)

## Project layout

This is a TypeScript npm-workspaces monorepo.

| Workspace | Responsibility |
| --- | --- |
| `apps/web` | React/Vite browser UI (the primary surface) |
| `apps/desktop` | Electron shell, native serial, WebSocket bridge, CLI tools |
| `packages/transport` | Transport adapters: mock, Web Serial, WebSocket, replay |
| `packages/protocol-mavlink` | MAVLink v2 codec, session layer, DroneCAN codec |
| `packages/firmware-flash` | `.apj` parsing, ArduPilot bootloader client, firmware manifest |
| `packages/param-metadata` | Parameter metadata catalogs, grouped views, presets |
| `packages/ardupilot-core` | Runtime state machine: sync, writes, guided actions, snapshots |
| `packages/ui-kit` | Shared presentational React primitives |
| `packages/mock-sitl`, `packages/sitl-harness` | Deterministic mock harness and true-SITL utilities |

## Quick start

```bash
npm install        # install dependencies
npm run dev:web    # web app dev server
npm run typecheck  # typecheck every workspace
npm run test       # build workspaces + unit suite
npm run test:e2e   # Playwright end-to-end suite
```

Desktop shell against the built app: `npm run desktop:app`. True-SITL validation against a local ArduPilot checkout: `ARDUPILOT_REPO_PATH=/path/to/ardupilot npm run test:sitl`.

## Validation

Changes are validated on the lowest rung that proves them: mock runtime → recorded-session replay → Playwright end-to-end → true ArduPilot SITL → live flight controller. CI runs typecheck, the unit suite, and the end-to-end suite on every pull request.

## Safety

- Treat a connected flight controller as a real aircraft.
- Validate read-only first; snapshot before risky writes.
- Never run a motor test with propellers installed.

## Documentation

- [CONTRIBUTING.md](CONTRIBUTING.md) — workflow and validation expectations
- [RELEASING.md](RELEASING.md) — tagging and packaging
- [SECURITY.md](SECURITY.md) · [SUPPORT.md](SUPPORT.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

## Credits

- **[ArduConfigurator](https://github.com/j-w9/arduconfigurator)** by j-w9: the project this fork is based on.
- **[ArduConfigurator](https://github.com/jb-01/ArduConfigurator)** by jb-01: the original it builds on.
- UI assets adapted from [Betaflight Configurator](https://github.com/betaflight/betaflight-configurator) and [QGroundControl](https://github.com/mavlink/qgroundcontrol). See the bundled `ATTRIBUTION.txt` files for full provenance.
- **[ArduPilot](https://ardupilot.org)**: the firmware, parameter documentation and MAVLink definitions.

## License

[GNU GPL v3.0 only](LICENSE). The rotating craft preview models in [apps/web/public/models](apps/web/public/models) are from the Betaflight Configurator project under GPL-compatible terms — see the bundled `ATTRIBUTION.txt` files for full provenance.
