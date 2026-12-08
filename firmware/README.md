# Detent Dial firmware

Based on the firmware of SmartKnob (Copyright 2022 Scott Bezek, Apache 2.0, https://github.com/scottbez1/smartknob). `src/upstream/` holds copies of the original files, still under Apache 2.0. Everything else (Copyright 2026 Baku Hashimoto) is GPL-3.0-or-later.

## Layout

- `lib/dd_core/dd_protocol.h`: the protocol with the host. The browser side (`web/src/lib/protocol.ts`) and `tools/dd.py` follow this file
- `lib/dd_core/dd_engine.cpp`: the haptic engine. Angle and velocity in, torque command out. It does not depend on Arduino, so it can be tested on a PC
- `src/motor_task.cpp`: runs the motor with SimpleFOC and calls the engine every cycle. The calibration is the original code
- `src/comm_task.cpp`: serial communication, strain gauge (HX711), LEDs
- `src/display_task.cpp`: the round display (dial, value, name of the feel). Switched with `DD_DISPLAY` in `platformio.ini`; orientation with `DD_DISPLAY_ROTATION` (2 = USB at the top), brightness with `DD_BACKLIGHT`
- `test/native/test_engine.cpp`: tests on a PC. The engine is connected to a simple rotor model to see that it settles in detents, stops at walls and so on
- `tools/dd.py`: commands to check the device over serial

## Supported boards

- `view_base`: the board of the original SmartKnob View (ESP32-PICO, TMC6300, MT6701, HX711, 8 LEDs, GC9A01 display). Serial through a CH340 at 230400 bps (the macOS CH340 driver corrupts data at 460800 and above)
- The new board (ESP32-S3, DRV8311, MT6835, two ADS1220, TinyUSB HID) is not supported yet. The engine and the protocol are shared

## Build and flash

```
~/.platformio/penv/bin/pio run                 # build
~/.platformio/penv/bin/pio run -t upload       # flash
c++ -std=c++17 -Ilib/dd_core test/native/test_engine.cpp lib/dd_core/*.cpp -o /tmp/t && /tmp/t   # tests on a PC
```

The partition table is the same as the original firmware (`default_ffat.csv`), so the motor and strain calibration stored in FFat carry over.

## Checking the device

```
~/.platformio/penv/bin/python tools/dd.py info
~/.platformio/penv/bin/python tools/dd.py watch 5
~/.platformio/penv/bin/python tools/dd.py profile sine --period-deg 10 --strength 0.5 --click 0.2
~/.platformio/penv/bin/python tools/dd.py profile sine --period-deg 15 --min-deg 0 --max-deg 270 --initial-deg 0
~/.platformio/penv/bin/python tools/dd.py calibrate motor     # do not touch the knob
~/.platformio/penv/bin/python tools/dd.py global max_slope 5
~/.platformio/penv/bin/python tools/dd.py calibrate diagnose  # turns open loop to see whether a motor phase is missing
~/.platformio/penv/bin/python tools/trace.py table=none strength=0 fly_engage=5 fly_coupling=0.05 fly_decay=0.13 kick=0.5 kick_ms=100 push=1 secs=6   # time series of a free-wheel coast
```

## Weak torque or trembling on another computer

Seen on 2026-12-08: the same unit that works well on one Mac felt weak and trembled now and then when plugged into a MacBook Pro. It has not been measured on that MacBook Pro yet, so the cause below is a working assumption, not a finding.

- The `view_base` board feeds the motor straight from the 5 V of the USB port (no boost converter, no USB PD), and the driver is voltage-controlled. A lower or sagging supply gives less torque for the same command, and the sag under load disturbs the loop.
- The firmware, the calibration (stored on the unit in FFat) and the globals do not depend on the host. On the good port the unit measured: 0.042 torque to hold 33 rpm, 33 to 40 rad/s after a 0.5 kick of 100 ms, velocity 0 and torque ripple 0.003 at rest on a detent.

To check on any computer, after cloning:

```sh
cd firmware
pio run -e view_base                      # only to get PlatformIO's Python with pyserial
~/.platformio/penv/bin/python tools/power.py        # knob turns by itself for 10 s
```

Close the browser demo first (it holds the serial port). The script prints the three numbers above next to the reference and says whether the port is good. Nobody may touch the knob while it runs: a hand on it reads as "does not come to rest" (the script says so when the hand estimate shows it; that branch was seen once by accident on 2026-12-08 and not tested further). Run it once on the port that works and once on the one that does not, with the same cable, then swap the cable. Things to try, in this order: a short thick cable, the computer's own port instead of an unpowered hub or adapter, the computer on mains power, a powered hub. If the boot lines printed at the start show a brownout reset, the supply is the cause.

If a port stays weak, lower `torque_limit` (`tools/dd.py global torque_limit 0.35`) so the motor draws less and the supply sags less; it is not stored, so set it after each connect.

## How profiles work

- Detents are given as a torque table for one period (the negative slope of an energy landscape E(θ)). The table repeats every `period`, or with `PF_TABLE_SPAN` it spans the whole range once
- All torques are ratios from 0 to 1, multiplied by `torque_limit` (a global) before output
- Velocity dependent terms: viscosity, Coulomb friction, virtual inertia, backlash (the landscape follows late after a reversal)
- A short pulse is added when a detent is crossed (when `index` changes) and when a wall is hit
- Ends: a one-sided spring with damping only in the direction going in. `PF_END_SOFT` damps both ways (overscroll). Past `clutch_angle` the wall slips along with the knob. `warn_range` makes the detents heavier just before the end
- Stability: when the slope of the table exceeds `max_slope` the strength is lowered automatically, and damping proportional to the slope is added. Measured on the original board with a control loop of about 3.2 kHz: 8 settles, 12 oscillates (default 8)
- Idle correction: where torque remains although the knob is at rest, the landscape is slowly moved to the knob (so the motor does not keep pushing against friction)
- Oscillation guard: when the velocity reverses many times in a short time (faster than a hand can), the spring gains are halved and recover slowly. Sustained oscillation browns out the USB supply
- The default `torque_limit` is 0.5. Even with the original board connected directly to a Mac, USB disconnected on a 0.6 reversing pulse (40 ms each way) and on sustained oscillation
- Free-wheel (`fly_engage`, `fly_coupling`, `fly_decay`): when the hand is faster than `fly_engage` a virtual wheel takes that speed, and the motor keeps the knob turning after the hand lets go. It lets go when the knob falls well behind the wheel (stopped by hand). While it spins the detents fade and the clicks keep 40% of their strength
- Drive (`drive_speed`, `drive_torque`): turns the knob at a steady speed through a slipping clutch (turntable). `drive_torque` is what the clutch transmits on top of the motor's own friction
- Press brake: in profiles with free-wheel or drive, pressing down on the knob (strain) brakes it
- Detents that fade with speed (`fade_speed`), vibration (`buzz_amp`, `buzz_hz`)
- Brake derate (`brake_derate`): torque that opposes the motion is limited more the faster the knob turns. Braking a spinning motor adds its back-EMF to the drive voltage, and the current spike browns out the USB supply. The default 0.006 is provisional
- Reported value: when nobody is turning the knob the reported angle is held still and velocity reads 0 (`SF_RESTING`); on a detent it reads the exact detent angle. The torque keeps using the live angle
- Calibration and diagnosis drive the motor open loop at 40% of the voltage limit. The original used the full limit, which browned out the USB supply together with the backlight
- `Reset reason` is logged at boot. `BROWNOUT` means the supply dropped

## A unit with a dead phase

On one unit calibration fails with "Unexpected calculated pole pairs". `calibrate diagnose` shows steps alternating between about 0° and 25° per quarter electrical turn: one motor phase is not driven. Check the wiring, the solder joints and the TMC6300 outputs. Calibration cannot fix it.

## Going back to the original firmware

Before flashing for the first time, take a full backup of the flash (it is specific to the unit and not in this repository):

```
~/.platformio/penv/bin/python ~/.platformio/packages/tool-esptoolpy/esptool.py -p /dev/cu.usbserial-410 -b 230400 read_flash 0 0x800000 backup/view_base_stock_8MB.bin
~/.platformio/penv/bin/python ~/.platformio/packages/tool-esptoolpy/esptool.py -p /dev/cu.usbserial-410 -b 230400 write_flash 0 backup/view_base_stock_8MB.bin
```
