<p align="center">
  <img src="docs/images/ardutoolbox-icon.png" alt="Ardutoolbox" width="256" height="256">
</p>

<h1 align="center">Ardutoolbox</h1>

<p align="center">
  <strong>Set up and configure ArduPilot from your browser or desktop. First-class support for ArduPlane Stratos.</strong><br>
  <a href="https://ardutoolbox.pages.dev">Live app</a> · <a href="https://github.com/erwinquilloy/Ardutoolbox/releases/latest">Desktop downloads</a> · <a href="#what-is-different-in-ardutoolbox">What is different</a> · <a href="#quick-start">Quick start</a>
</p>

**Ardutoolbox** is a browser-based setup and configuration tool for ArduPilot, with first-class support for **ArduPlane Stratos**, the custom ArduPlane fork. Connect a flight controller over USB (Web Serial) or WebSocket. You can then flash firmware, set up ports, inputs and outputs, peripherals such as the airspeed sensor, calibrate, lay out the OSD, and edit parameters, all without installing a ground station.

**Live app:** <https://ardutoolbox.pages.dev> · current version **0.1.7**

**Desktop app (Windows):** download from the [latest release](https://github.com/erwinquilloy/Ardutoolbox/releases/latest). Either run `Ardutoolbox-Setup-0.1.7.exe` (installs for the current user and appears in Add or remove programs), or unzip `Ardutoolbox-0.1.7-win-x64-portable.zip` and run `Ardutoolbox.exe` with no installer. From 0.1.3 the app checks for a newer release on start-up: the installed copy downloads it, asks to restart and then shows what is new once, the portable copy offers the download page. Expert mode and your other settings are kept between launches. The builds are unsigned, so Windows SmartScreen may warn on first run. The desktop app is the same interface as the live app, plus native serial access, file dialogs and firmware flashing. To flash a `.hex`, put the board in DFU mode and pick it in the **Choose DFU device** window; only boards in DFU mode are listed (needs 0.1.6 or newer, and 0.1.7 for STM32F405 boards such as the SpeedyBee F405 Wing).

**Android app:** `Ardutoolbox-0.1.7-android.apk` on the same [release page](https://github.com/erwinquilloy/Ardutoolbox/releases/latest). Download it on the phone, allow installs from your browser or file manager when Android asks, and open it. It is the same interface in a native shell, so it connects over what a phone has: **USB** (plug the flight controller in with an OTG cable; Android offers Ardutoolbox in its USB prompt), **UDP** and **TCP** (for example the Wi-Fi bridge of an mLRS transmitter), and **WebSocket**. Firmware flashing works from the phone too: DFU `.hex` files and `.apj` files over USB. Notes: copy the firmware file to the phone first (Downloads is fine); the phone's single USB port cannot also be connected to a PC; after a flash or reboot the board shows up again and Android asks for USB permission once more. Parameter download over a very slow radio link (UDP through a long-range telemetry bridge) can stall and depends on the link and the flight controller's MAVLink stream settings; over USB it is fast. The TCP option has not been tested on a real link yet. Android 5.1 and newer; the APK is signed, not from the Play Store. When a newer release exists on GitHub the app shows a banner at start-up with a Download button; the phone's browser downloads the APK and Android installs it over the old copy. Build it yourself with `npm run build --workspace @arduconfig/web`, then `npx cap sync android` and `./gradlew assembleDebug` in `apps/android`.

## Forked from ArduConfigurator

Ardutoolbox is a fork of **[ArduConfigurator](https://github.com/j-w9/arduconfigurator)** by **j-w9**, which builds on the original [ArduConfigurator by jb-01](https://github.com/jb-01/ArduConfigurator). Nearly all of the engine is their work: the MAVLink codec and session layer, transports, firmware flashing, parameter metadata, the runtime state machine, the test harnesses, and most of the UI. It stays under their copyright and the GPL-3.0 licence. Ardutoolbox tracks it through the `upstream` remote and takes its fixes as they land.

If you fly stock ArduPilot multirotors, the upstream project at <https://arduconfigurator.com> is the place to start.

## What is different in Ardutoolbox

Ardutoolbox is ArduConfigurator made simpler for everyday pilots. The screens are clearer, with larger type, and work on a phone or tablet as well as a desktop. Advanced tools such as the full Parameters table and CAN Bus sit in Expert mode so the common jobs come first; the Wizard is in both modes, and the OSD editor lets you place elements by dragging them. It also adds full support for ArduPlane Stratos: the firmware is detected automatically, its parameters are described, its flight modes (Course Hold, Auto Trim) appear in the mode list, and its extra OSD elements (radar, ADS-B and more) and settings are ready to use.

Parameters load fast on connect: when the board supports MAVFTP, the whole table is read as one packed file, as Mission Planner does, and the app falls back to the normal message stream otherwise.

The Wizard takes a new build from first connect to maiden flight, in the order INAV Configurator uses: link, airframe, ports, receiver, sensors, modes, outputs, then one Battery & Failsafe step. For a plane the airframe step offers presets (flying wing, twin, conventional, V-tail) that list exactly what they will write, and a board already set up keeps its outputs unless you choose to overwrite them. The receiver step asks which receiver you have (CRSF, MAVLink, F.Port, S.Port with SBUS, or SBUS) and which port it is wired to, works out the port settings, `RC_PROTOCOLS` and `RC_OPTIONS`, and lists every change before writing it. Any step can be opened or skipped. A Return to Wizard bar follows you to other pages, and Exit Wizard or Complete Wizard ends it. The battery failsafe is set on voltages only; pack capacity is entered on Setup ▸ Calibration ▸ Power. If the compass is switched off on the Calibration page, the Wizard drops its compass step.

On a Stratos build the full Stratos parameter list is used, so its own options (RCx_OPTION 251 RTL Autoland Commit, the Course Hold and Auto Trim modes and more) are named and accepted. Stock firmware uses the full upstream ArduPilot list.

The Logs page lists the logs on the board. Review log downloads one and opens it in the online [Log Analyzer](https://erwinquilloy.github.io/ardupilot-tools/log-analyzer.html). The colours follow Mission Planner's dark theme with green accents.

## Preview

Screens from a simulated ArduPlane Stratos.

Before connecting: pick a transport and connect.

![Landing](docs/images/ardutoolbox-landing.png)

Status & Info, with the params bar under the sensor strip.

![Status & Info](docs/images/ardutoolbox-setup.png)

Inputs: Stratos flight modes such as Course Hold, and the RC channels.

![Inputs](docs/images/ardutoolbox-receiver.png)

Peripherals: airspeed sensor setup.

![Airspeed](docs/images/ardutoolbox-peripherals.png)

OSD: tick elements per screen, drag them on the preview.

![OSD](docs/images/ardutoolbox-osd.png)

Setup: frame, board orientation and ESC protocol.

![Setup](docs/images/ardutoolbox-config.png)

Wizard: airframe presets for a plane, with the steps along the top.

![Wizard](docs/images/ardutoolbox-wizard.png)

Wizard, Receiver step: pick the receiver and its port, check the changes, apply.

![Wizard, Receiver step](docs/images/ardutoolbox-wizard-receiver.png)

Logs: logs on the board, each with Download and Review log.

![Logs](docs/images/ardutoolbox-logs.png)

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

Desktop shell against the built app: `npm run desktop:app`. Windows installer and portable folder: `npm run desktop:dist:win` (output in `apps/desktop/release`). True-SITL validation against a local ArduPilot checkout: `ARDUPILOT_REPO_PATH=/path/to/ardupilot npm run test:sitl`.

## Validation

Changes are validated on the lowest rung that proves them: mock runtime → recorded-session replay → Playwright end-to-end → true ArduPilot SITL → live flight controller. CI runs typecheck, the unit suite, and the end-to-end suite on every pull request.

### Tested on hardware

Checked on real flight controllers by the maintainer:

| Board | Result |
| --- | --- |
| AET H743 Basic | Connects, reads and writes parameters, flashes firmware |
| SpeedyBee F405 Wing | Connects, reads and writes parameters, flashes firmware |

Connection types tried and working: **UDP**, **USB serial** (desktop app) and **Web Serial** (browser). TCP has not been tested on a real link yet. Other boards should work the same way but have not been tried here, so snapshot your parameters before a first write. Fixes that apply to stock ArduPilot are meant to go back to [ArduConfigurator](https://github.com/j-w9/arduconfigurator) as pull requests; Stratos-specific parts stay in this fork.

## Safety

- Treat a connected flight controller as a real aircraft.
- Validate read-only first; snapshot before risky writes.
- Never run a motor test with propellers installed.

## Documentation

- [CONTRIBUTING.md](CONTRIBUTING.md) — workflow and validation expectations
- [RELEASING.md](RELEASING.md) — tagging and packaging
- [SECURITY.md](SECURITY.md) · [SUPPORT.md](SUPPORT.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

## Support

Ardutoolbox is free. If it helps you fly, a coffee keeps it going: PayPal [$10](https://paypal.me/iamwinq/10USD) · [any amount](https://paypal.me/iamwinq), or [Ko-fi](https://ko-fi.com/windfpv).

## Credits

- **[ArduConfigurator](https://github.com/j-w9/arduconfigurator)** by j-w9: the project this fork is based on.
- **[ArduConfigurator](https://github.com/jb-01/ArduConfigurator)** by jb-01: the original it builds on.
- UI assets adapted from [Betaflight Configurator](https://github.com/betaflight/betaflight-configurator) and [QGroundControl](https://github.com/mavlink/qgroundcontrol). See the bundled `ATTRIBUTION.txt` files for full provenance.
- **[ArduPilot](https://ardupilot.org)**: the firmware, parameter documentation and MAVLink definitions.

## License

[GNU GPL v3.0 only](LICENSE). The rotating craft preview models in [apps/web/public/models](apps/web/public/models) are from the Betaflight Configurator project under GPL-compatible terms — see the bundled `ATTRIBUTION.txt` files for full provenance.
