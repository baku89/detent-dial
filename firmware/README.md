# Detent Dial firmware

Based on the firmware of SmartKnob (Copyright 2022 Scott Bezek, Apache 2.0, https://github.com/scottbez1/smartknob). `src/upstream/` holds copies of the original files, still under Apache 2.0. Everything else (Copyright 2026 Baku Hashimoto) is MIT.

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
- `detentdial_v0_1`: the Detent Dial v0.1 board (ESP32-S3, DRV8311H, MT6826S, 1 LED). The host link runs over a vendor HID report and over a USB serial port, on one plug (`src/hid_link.h`). Flash with `pio run -e detentdial_v0_1 -t upload`: the serial port sends the board to the bootloader and `tools/leave_bootloader.py` starts it again afterwards; if the firmware does not start at all, hold BOOT while plugging in. The haptics, the LED, the press, the tilt (the knob pushed over sideways, `State.tilt_x/tilt_y`) and the host link work; standard HID (scroll) and a current limit from the CC voltage are not in yet. The torque goes off on a driver or supply fault and when the encoder is lost. `torque_limit` starts at 0.3. Flash with `pio run -e detentdial_v0_1 -t upload`, then run `tools/dd.py calibrate motor` once
  - `src/usb_fifo_fix.cpp` corrects where the core's TinyUSB (0.16.0) puts the USB transmit FIFOs. Without it, a message from the host while the knob streams its state makes the host reset the device, several times a minute. Check whether it is still needed when the Arduino core is updated
  - `src/usb_core_guard.cpp` starts every USB transfer on the core of the USB interrupt with interrupts masked, since that TinyUSB changes a register shared with the interrupt without a lock. It also restarts an endpoint left waiting and logs it
  - The LED shifts all four strain beams alike, about 1.01 uV/V per level of R+G+B (full white is over four presses). The comm task takes it out and skips the readings right after an LED change (`LED_STRAIN`, `LED_SETTLE`). The tilt reads opposite beams against each other, so the LED does not reach it. `tools/dd.py calibrate beams` logs the noise of each beam
  - The motor's supply current shifts all four beams alike too, about 920 uV/V times the output squared on a knob held still, so clicks and twisting past a stop read as a press. `lib/dd_core/dd_load.h` keeps the motor's load of the last 24 ms, and the mean over each conversion is taken out of the reading (`MOTOR_STRAIN`)
  - Left untouched but off zero for 4 s (10 s while it reads as pressed), press and tilt are zeroed again (`lib/dd_core/dd_still.h`)
- `bringup_v0_1`: not the real firmware, only a check of the v0.1 board (`bringup/v0_1.cpp`). The motor is held off, the LED lights at power-up and turns blue as the island is pressed, and the CC voltages and both strain ADCs are printed over USB. Flash with `pio run -e bringup_v0_1 -t upload`
- `motortest_v0_1`: motor check of the v0.1 board (`bringup/v0_1_motor.cpp`). Nothing moves until `g` is sent over USB, then the knob turns with a weak open-loop drive for about 7 s and the log is printed. Any other byte stops it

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

Seen on 2026-12-08: the same unit that works well on one Mac felt weak and trembled now and then when plugged into a MacBook Pro. Measured later the same day (see the end of this section), that port fed the knob well, so what made it weak that morning is still open; the supply below is a working assumption, not a finding.

- The `view_base` board feeds the motor straight from the 5 V of the USB port (no boost converter, no USB PD), and the driver is voltage-controlled. A lower or sagging supply gives less torque for the same command, and the sag under load disturbs the loop.
- The firmware, the calibration (stored on the unit in FFat) and the globals do not depend on the host. On the good port the unit measured: 0.042 torque to hold 33 rpm, 33 to 40 rad/s after a 0.5 kick of 100 ms, velocity 0 and torque ripple 0.003 at rest on a detent.

To check on any computer, after cloning:

```sh
cd firmware
pio run -e view_base                      # only to get PlatformIO's Python with pyserial
~/.platformio/penv/bin/python tools/power.py        # knob turns by itself for 10 s
```

Close the browser demo first (it holds the serial port). The script prints the three numbers above next to the reference and says whether the port is good. Nobody may touch the knob while it runs: a hand on it reads as "does not come to rest" (the script says so when the hand estimate shows it; that branch was seen once by accident on 2026-12-08 and not tested further). Run it once on the port that works and once on the one that does not, with the same cable, then swap the cable. Things to try, in this order: a short thick cable, the computer's own port instead of an unpowered hub or adapter, the computer on mains power, a powered hub. If the boot lines printed at the start show a brownout reset, the supply is the cause.

If a port stays weak, lower `torque_limit` (`tools/dd.py global torque_limit 0.35`) so the motor draws less and the supply sags less; it is stored with the rest of the feel (see below).

Measured on the MacBook Pro the same day (`/dev/cu.usbserial-10`, after the unit had been plugged in again): 0.042 to hold 33 rpm, 38.5 rad/s after the kick, at rest torque std 0.003 over three runs. That port fed the knob as well as the first one. `power.py` reported "does not come to rest" once because its rest check uses the torque rms (0.016 in that run), but the three runs after it were all within the reference.

## The feel stays after power off

When a host sends `MSG_PERSIST` (protocol 8; `dial.persist()` in the library, `dd.py persist`), the current profile with its body color, and the globals below the rotor model that a host has set (torque limit, max stiffness, press threshold, twist compensation, LED brightness and so on), are written to `/feel.bin` on FFat and restored at boot. Nothing is written otherwise: the host decides which feel is worth keeping, so a page that changes the profile all the time, a toy or a measuring script does not wear the flash or replace the stored feel. A persist sent right behind a profile waits for that profile's ack and stores it. When nothing changed since the last write, it is acked without writing. Globals a host never set are not restored, so they follow the defaults of the firmware that runs. Without the file (first boot) the knob starts with the built-in 24 soft detents. A file from another `ProfileHeader` layout (an older firmware) gives back its globals only. The rotor model has its own file, `/rotor.bin`.

The demo page persists the composer's feel 3 s after the last change (profile or global), and never while a toy plays.

## Twisting is not a press

Twisting the knob hard against the motor reads on the strain gauge as a press, the same in both directions: about 1.6 x |torque| (measured 2026-12-08, up to 0.92 of a calibrated press at the 0.5 torque limit). A real press tilts the knob enough for 0.15 to 0.2 of torque. The comm task takes `strain_twist` x |torque| out of the press (global 4, default 1.6, never below zero), using the largest torque of the last 4 strain samples because the gauge lags the torque by about one sample when a twist is let go. With that, twisting peaked at 0.27 and presses at 0.9 to 1.2, so `press_threshold` is now 0.7 (was 1.0). The automatic zero follows the raw press, so a long twist does not move the baseline. To measure again, record press and torque while twisting against a wall (`initial=0`, `min_angle=max_angle=0`) and while pressing, and fit the press against |torque|.

## How profiles work

- Detents are given as a torque table for one period (the negative slope of an energy landscape E(θ)). The table repeats every `period`, or with `PF_TABLE_SPAN` it spans the whole range once
- All torques are ratios from 0 to 1, multiplied by `torque_limit` (a global) before output
- Velocity dependent terms: viscosity, Coulomb friction, virtual inertia (a virtual wheel tied to the knob by a spring and a damper, stable for any mass), backlash (the landscape follows late after a reversal, and lets go inside the play)
- Jog (`jog_gain`, `jog_speed`, protocol 9): spun faster, the value covers more per turn, and the landscape, index, clicks and triggers follow the value. Unbounded profiles only
- Friction assist (`assist`, protocol 9): gives back a share (up to 0.9) of the rotor's measured drag in the way the knob turns. From rest it starts once the knob has moved 0.4 deg (above the angle noise, 0.24 to 0.27 deg at rest), before any speed shows, and lets go 0.15 s after the knob stops moving on
- Speed curve (`fade_curve_speed`, `fade_curve[32]`, protocol 10): strength of the detents and clicks at 32 knob speeds up to `fade_curve_speed` (the page draws a Bezier and sends it sampled), read off the knob speed smoothed over 80 ms. Replaces `fade_speed` while set
- A free-wheel coasting over detents: the landscape is off while it coasts, and run down to the stop speed it crawls on to the next detent and stops in its bottom (`FLY_LAND_*`), so a detent coming back as it slows does not catch it. With a speed curve the clicks follow the curve while coasting too
- The round display's face is the profile's body color, the same as the LEDs, with black or white ink by its brightness
- A short pulse is added when a detent is crossed (when `index` changes) and when a wall is hit
- Body color (protocol 8): with `PF_COLOR` the three bytes after `profile_id` are an RGB color, and the comm task sets every LED to it once the profile is accepted (and at boot from the stored feel). `MSG_SET_LEDS` still overrides it until the next profile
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
- Supply budget (`supply_rms`, protocol 11): the motor current, estimated as the output less the back-EMF (`rotor_drag_speed`), is held to this rms over about a second (`SF_SUPPLY` while it acts). Detents and clicks are short and stay whole; a hand holding the knob against a wall, or a strong landscape spun hard, draws current for seconds and the USB host cuts the power. From the incident logs: 0.36 rms over 1 s (2026-12-08, Stove pushed against its stop) and 0.29 (2026-12-10, Hooke at 0.8 spun at 20 rad/s) browned it out; nothing went wrong up to 0.14. The default is 0.2. Held against for seconds, a stop then gives a little. 0 turns it off
- Value play: the reported angle follows the knob with `VALUE_PLAY` (0.008 rad, 0.46 deg) of play, so the angle noise does not move it while a hand rests on the knob, and after a profile it reads the given `initial_angle` until the knob is turned. A profile's `backlash` counts towards it. The torque does not use it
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

The second unit (ESP32-PICO-V3-02, MAC 64:b7:08:85:33:3c, flashed 2026-12-10) is backed up in `backup/view_base_unit2_stock_8MB.bin`; use that file for it. At 921600 bps the read fails on macOS (CH340), so keep 230400.
