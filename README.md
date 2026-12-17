# Ardutoolbox

A simple, button-driven configurator for ArduPilot. Connect over USB, WiFi/UDP or TCP, detect the
firmware, flash it, and set up the aircraft step by step. Parameters and missions for advanced users.

Detects Stratos builds from the boot banner and loads Stratos parameter metadata, otherwise upstream.

    npm install && npm run dev
    npm test

## Licence

GPL-3.0-only, see `LICENSE`. The bundled 3D models come from other GPL-3.0 projects, see `public/models/ATTRIBUTION.md`.
