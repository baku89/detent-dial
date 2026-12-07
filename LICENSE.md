# Licenses

Detent Dial is a modified version of [SmartKnob](https://github.com/scottbez1/smartknob)
by Scott Bezek.

## Original work

SmartKnob, Copyright 2022 Scott Bezek.

- Software, electronics and documentation: Apache License 2.0 (`LICENSES/Apache-2.0.txt`)
- Mechanical parts: Creative Commons Attribution 4.0 International (`LICENSES/CC-BY-4.0.txt`)

Files copied from SmartKnob keep their license. In this repository they are in
`firmware/src/upstream/` (Apache 2.0, see the README there). Other parts that
are derived from SmartKnob say so in place.

## Detent Dial

Copyright 2026 baku89 (Baku Hashimoto). The modifications and additions are
released under copyleft licenses:

| Part | Folder | License |
|---|---|---|
| Firmware, browser library and demo, scripts | `firmware/`, `web/`, scripts under `easyeda/` | GNU General Public License v3.0 or later (`LICENSES/GPL-3.0-or-later.txt`) |
| Circuit board (schematic, layout, fabrication files) | `easyeda/`, `fab/` | CERN Open Hardware Licence Version 2, Strongly Reciprocal (`LICENSES/CERN-OHL-S-2.0.txt`) |
| Mechanical parts | `cad/` | Creative Commons Attribution-ShareAlike 4.0 International (`LICENSES/CC-BY-SA-4.0.txt`) |
| Documentation | `docs/`, README files | Creative Commons Attribution-ShareAlike 4.0 International |

## Additional permission for SmartKnob

Copyright 2026 baku89. In addition to the licenses above, Scott Bezek and the
SmartKnob project (github.com/scottbez1/smartknob) may use, modify, and
redistribute any part of Detent Dial under SmartKnob's own licenses (Apache
License 2.0 for software, electronics, and documentation; CC BY 4.0 for
mechanical parts), for the purpose of incorporating it into SmartKnob.

Contributions to this repository are accepted on the condition that the
contributor agrees to this additional permission as well.

## Third party

- The demo uses [Tweeq](https://github.com/baku89/tweeq), fetched at build time and not part of this repository.
- `firmware/src/upstream/font/roboto_light_60.h` is the Roboto typeface (Apache License 2.0) as converted in SmartKnob.
- Firmware libraries (SimpleFOC, FastLED, HX711, TFT_eSPI, Nanopb) are downloaded by PlatformIO under their own licenses.
