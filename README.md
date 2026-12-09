<p align="center">
	<picture>
		<source media="(prefers-color-scheme: dark)" srcset="logo/logo-white.svg">
		<img src="logo/logo-black.svg" width="96" height="96" alt="Detent Dial logo">
	</picture>
</p>

# Detent Dial

A haptic knob whose feel is defined in software: detents, end stops, friction, inertia, free-spinning scroll and a motor-driven turntable, all improvised from the browser. It is a modified version of [SmartKnob](https://github.com/scottbez1/smartknob) by Scott Bezek (Copyright 2022 Scott Bezek, Apache 2.0 / CC BY 4.0), made smaller and without the display.

Demo: https://baku89.github.io/detent-dial/ (runs with a built-in simulator; Chrome or Edge on desktop can connect to a real knob over Web Serial)

## Status (2026-12-08)

Work in progress, not a product yet.

- Firmware, browser library and demo: running on the original SmartKnob View base board (`view_base`)
- New board (ESP32-S3, DRV8311, MT6835, two ADS1220): the design files are here, but it has not been manufactured or tested, and the firmware does not support it yet
- Mechanical parts: first draft

## Contents

| Folder | What |
|---|---|
| `firmware/` | Firmware (PlatformIO): haptic engine, protocol, display. [README](firmware/README.md) |
| `web/` | Browser library and demo (TypeScript, Vue, [Tweeq](https://github.com/baku89/tweeq)). [README](web/README.md) |
| `easyeda/` | Schematic, placement and routing of the new board (EasyEDA Pro), and the scripts that made them |
| `fab/` | Fabrication files for the board (Gerber, BOM, CPL) |
| `cad/` | Mechanical parts (Fusion, STEP). [README](cad/README.md) |
| `docs/` | Notes on parts and dimensions |

## How a feel is made

The knob takes one "profile": an energy landscape (the shape of the detents), viscosity, friction, inertia, end walls, clicks, free-wheel, drive and so on. In the demo you pick what the knob controls (a number, options, a toggle, an angle) and a feel, or edit the fields directly. The protocol is defined in `firmware/lib/dd_core/dd_protocol.h` and the engine in `firmware/lib/dd_core/dd_engine.cpp`; the simulator in the browser runs the same computation.

## License

The original SmartKnob is under the Apache License 2.0 (software, electronics, documentation) and CC BY 4.0 (mechanical parts), Copyright 2022 Scott Bezek.

The parts added in Detent Dial (Copyright 2026 Baku Hashimoto):

- Firmware and browser code: MIT (GPL-3.0-or-later until 2026-12-08)
- Circuit board: CERN-OHL-S-2.0
- Mechanical parts and documentation: CC BY-SA 4.0

For the purpose of incorporating it into SmartKnob, any part may be used under SmartKnob's own licenses (additional permission). Details and full texts are in [LICENSE.md](LICENSE.md) and `LICENSES/`.
