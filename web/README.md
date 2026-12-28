# detent-dial (web)

Browser library and demo for the Detent Dial haptic knob. Based on
[SmartKnob](https://github.com/scottbez1/smartknob) by Scott Bezek
(Copyright 2022 Scott Bezek, Apache 2.0 / CC BY 4.0), modified.
This code: Copyright 2026 Baku Hashimoto, MIT.

```
npm install
npm run setup:tweeq   # once: clone Tweeq into dev_modules/ and install its deps (needs yarn)
npm run dev           # demo with hot reload
npm test              # vitest: protocol, engine, simulator, demo presets
npm run build         # type-check, then static site in dist/ (relative paths, host anywhere)
npm run hw-check      # real knob over serial from Node (see below)
```

The demo runs without hardware: a simulator (the same haptic engine as the
firmware plus a rotor model) stands in for the knob. "Connect knob" switches to
the Detent Dial board over WebHID (Chrome or Edge on desktop), or over Web Serial
where there is no WebHID (Chrome on Android; `?link=serial` forces it).
The library also uses Web Serial for the SmartKnob view_base.

## Library (`src/lib`)

```ts
import {DetentDial, SimulatorTransport, WebHidTransport, params, shapes, makeProfile} from './lib'

const dial = new DetentDial({streamHz: 100})
await dial.connect(new WebHidTransport())   // or new SimulatorTransport()

// High level: say what the knob controls.
const volume = params.number({min: 0, max: 100, step: 1, value: 40})
await dial.setProfile(volume.profile)
dial.on('state', s => console.log(volume.toValue(s)))

// Low level: describe the feel yourself. Energy is E(phase) over one detent
// period with a minimum at phase 0; the library sends tau = -dE/dtheta.
await dial.setProfile(
	makeProfile({
		period: (2 * Math.PI) / 24,
		strength: 0.6,          // peak torque ratio of the landscape
		energy: shapes.sine,    // shapeEnergy('rough', {grain: 12}), any (phase) => number, or an array of samples
		viscous: 0.005,
		clickAmp: 0.2,
	})
)

dial.on('press', s => console.log('pressed', s.pressCount))
await dial.pulse(0.6, 6)                       // a click
await dial.setLeds([[255, 120, 0]])
await dial.setGlobal(Global.TORQUE_LIMIT, 0.5)
```

- `DetentDial`: `connect(transport)`, `disconnect()`, `setProfile(profile)` (resolves
  on the device's ack, retries on timeout, rejects when the device refuses the
  profile), `setGlobal(id, value)`, `setStream(hz)`, `pulse(amp, ms)`,
  `setLeds(colors)`, `calibrate(what)`, `getInfo()`. Events: `state`, `press`,
  `index`, `log`, `info`, `connect`, `disconnect`. Latest values: `dial.state`,
  `dial.info`, `dial.wireProfile`.
- `params`: `number`, `integer`, `logNumber`, `enumeration`, `boolean`, `endless`,
  `returnToCenter`, `magnetic`. Each returns `{profile, toValue(state), fromValue(value)}`;
  `fromValue` gives the angle for a value (use it as `profile.initialAngle`).
  Pass `feel: {...}` to override any profile field.
- `Profile` / `makeProfile` / `toWire`: the typed profile and its conversion to the
  wire format (differentiation, int8 quantization, scale folded into `strength`).
- Body color (protocol 8): `color` in a profile (`[r, g, b]` or `'#rrggbb'`) is
  sent with it, and the knob's LEDs take it when the profile is set; the knob keeps
  it after power off once the feel is persisted. null leaves the LEDs alone.
  `parseColor` and `colorHex` convert between the two forms.
- Keeping a feel (protocol 8): `dial.persist()` writes the current profile and the
  globals set so far to the knob's flash; they come back at power on. Nothing is
  stored otherwise, so call it once a feel settles, not on every change.
- Scale rotation: `markOffset` in a profile says where a host draws the scale
  (a profile angle θ at θ + markOffset clockwise from the top). It is not sent to
  the knob. NaN leaves it to the host; `autoMarkOffset(profile)` is the demo's
  choice (a bounded range centered at the top) and `markOffsetOf(profile)` picks
  whichever applies.
- `protocol.ts`: framing (COBS + CRC-16/CCITT-FALSE) and the struct layouts. It
  mirrors `firmware/lib/dd_core/dd_protocol.h`, which is the source of truth.
- `engine.ts`: port of `firmware/lib/dd_core/dd_engine.cpp`. Keep both in sync.

Units: angles in radians (clockwise positive seen from above), torques as a
ratio (-1..1) of the available torque.

## Transports

The library does all framing, so a transport is only a byte pipe:

```ts
interface Transport {
	readonly name: string
	open(): Promise<void>
	close(): Promise<void>
	send(bytes: Uint8Array): Promise<void>
	onData: ((bytes: Uint8Array) => void) | null   // set by the library
	onClose: (() => void) | null                   // set by the library
}
```

- `WebHidTransport`: the Detent Dial board. The same byte stream as serial, in
  vendor HID reports of 63 bytes (a count, then up to 62 bytes). `{device}` skips
  the chooser; `hidPorts` gives the granted knobs to `AutoConnect`.
- `WebSerialTransport`: 230400 8N1 by default (the SmartKnob view_base talks
  through a CH340, and the macOS CH340 driver corrupts data at 460800 and
  above); `new WebSerialTransport({baudRate})` changes it. DTR and RTS are released after opening so the ESP32 is not
  held in the bootloader.
- Opening the port can reset the ESP32, which then needs about 2.5 s before it
  answers. `DetentDial.connect()` therefore asks for the device info every
  300 ms for up to 5 s (`bootPollMs`, `bootTimeoutMs`) and rejects if nothing
  answers; send profiles after it resolves. The state stream is at most 400 Hz.
- `AutoConnect`: connects by itself to a port the user granted before
  (`hidPorts` or `navigator.serial`, preferring the USB ids used last time), when
  the knob is plugged in, and again after the link drops (retries after 1 s,
  2 s, then every 5 s). It never shows the port chooser, so the first connection
  still needs a click. You give it `open(port)` and `close()`, and tell it
  `adopt()` (connected by hand), `pause()` (disconnected by hand: it stays away
  until the next `adopt()`), `lost()` and `setReleased(true/false)`. The demo
  uses it: toggle and state in the Device tab.
- Flashing while the demo is open: the serial port is free, but the knob drops off
  while it restarts and the page would save that as an incident. With the log
  server running (`npm run logs`), ask the page to let go and to come back:

  ```sh
  curl -X POST 'http://localhost:4180/port/release?seconds=60'   # default 60 s
  curl -X POST http://localhost:4180/port/resume
  curl http://localhost:4180/port                                # {"release":false,"until":null}
  ```

  The page polls `/port` once a second while the log server is reachable, and
  closes the link within about a second. Without the log server: press D
  (Disconnect), which also stops auto-connect until the next Connect.
- `scripts/node-serial.ts`: `NodeSerialTransport` over the `serialport`
  package, used by `scripts/hw-check.ts`
  (`npx tsx scripts/hw-check.ts /dev/cu.usbserial-410 230400`, or `--sim`):
  reads the info, sets three modest profiles, streams each for 1 s, sends a
  pulse and sets the LEDs. It never changes the torque limit.
- `SimulatorTransport`: engine + rotor model at 4 kHz (the firmware loop rate), speaking the same binary
  protocol, so the library code path is identical with and without hardware.
  Extra methods for the UI: `grab(target)`, `drag(target)`, `release()`,
  `nudge(delta)`, `setPress(level)`, `setTilt(x, y)`, `setFinger(torque)` (a finger braking the
  knob, in output torque units), and `step(ms)` for deterministic tests
  (`new SimulatorTransport({autoRun: false})`). Its rotor is the one the rotor
  globals describe: setting them changes the simulated rotor, and
  `Calibrate.ROTOR_MEASURE` reports it.
  `onTorque(torque, crossings, rate)` hands over the motor torque of every
  control tick, and the speed wherever the knob passed into another detent, in
  batches at the end of each step (unset, it costs nothing): the demo plays it
  as sound.
  `rotor.torqueDelay` (seconds, default 0) delays the commanded torque on its
  way to the rotor. Open measurement: the real knob's ringing against an end
  only showed in the simulator with about 4 ms of it, more than the 3 ms the
  `DELAY_COMP` global assumes; the actual loop delay has not been measured.
- A WebHID transport for the Detent Dial board (native USB) can be added by
  implementing the same interface; reports would carry the same frames.

## Demo (`index.html`, `src/demo`)

On the left the knob, its readout, the energy landscape with the knob as a
ball and a trace of the motor torque and the hand estimate. On the right a row
of tabs: Feel, Parameters, Device, Log, Incidents. Feel is the gallery of feels;
Parameters has those of the current feel (parameter type,
range and step, a freehand editor for one period of E(θ), every profile field).
The Device tab has the info, globals, the rotor model, calibration and LEDs. In
the console, `__dd.dial` is the `DetentDial` instance.

Numbers carry units (angles in degrees, torques in percent of full torque,
stiffness in % per degree); the wire format stays in radians and ratios. Keys:
arrows nudge the simulated knob, Space presses, J, L, I and K push a side (a toggle and a selector step through their options), T test
click, C connect (reuses the knob granted last time, no chooser), Shift+C
choose another knob, D disconnect,
Cmd/Ctrl+P command palette. The simulator adds about 0.2 rad/s rms of velocity
noise like the real sensor (`new SimulatorTransport({rotor: {velocityNoise: 0}})`
turns it off).

Protocol versions 3 and 4 (104-byte profile header) add to the profile:

- a free-wheel for inertial scrolling, like a free-spinning mouse wheel
  (`flyEngage`, `flyCoupling`, `flyDecay`; protocol 4, older firmware gets it off)
- speed fade (`fadeSpeed`): detents and clicks fade out as the knob spins faster
- buzz (`buzzAmp`, `buzzHz`, `buzzMoving`): a steady vibration, or a texture that
  only sounds while turning
- `dial.pulse(amp, ms, oneSided)`: an optional one-sided pulse
- a drive for a turntable feel (`driveSpeed`, `driveTorque`; protocol 5): the
  motor turns the knob through a slipping clutch. The rotor's own drag is
  cancelled from the rotor globals, so the platter holds its speed even with a
  clutch torque of 0.02, and a hand that stops or scratches it feels the clutch
  torque and little else. Towards an end of a bounded
  range the drive slows down and comes to lean on the stop without a knock, so
  a dial that returns by itself rests there. Pressing the knob brakes the drive and the free-wheel
- a power guard (global `BRAKE_DERATE`): torque that opposes the motion is cut
  as the speed rises, because braking a spinning motor spikes the supply current
- host force (protocol 7): `dial.setForce(torque, holdMs?)` adds a torque (ratio,
  at most `MAX_HOST_FORCE` 0.4) to the feel, eased over 5 ms. It goes back to 0
  unless it is sent again within `holdMs` (default 100, at most 2000), so stream
  it for as long as it should pull. For pulls that change slowly.
- angle triggers (protocol 7): `dial.setTriggers([{angle, period?, amplitude,
  durationMs, flags?}, ...])` places up to 16 pulses on the dial (frame of
  `State.rawAngle`; `period` repeats it; `TF.ONE_SIDED`, `TF.CW_ONLY`,
  `TF.CCW_ONLY`, `TF.AGAINST`). The knob fires them itself on crossing, so they
  land on the spot at any speed, and every fire comes back as a `'trigger'`
  event (`{index, state}`; counted in `State.triggers`, so none is lost between
  two states). An empty list clears them. They stay when the profile changes.
- end latch: a bounded knob that touched an end and bounced back a little
  still reports exactly that end (within 0.17 rad, or 0.4 of a detent), until a
  hand turns it away; the reported angle never leaves the range
- value play: the reported angle follows the knob with 0.008 rad (0.46 deg) of
  play, so the angle noise (about 0.24 deg peak to peak) never moves it, with a
  hand on the knob too, and after `setProfile` it reads the `initialAngle` it
  was given until the knob is really turned. A reversal gives up that play
  once. The engine does it from protocol 11 on; the smooth bindings
  (`number` without a step, `logNumber`, `endless` without detents) also set
  `backlash: 0.008`, which does the same on older firmware and is not added
  twice on newer
- rest hold (`SF.RESTING`): a knob nobody is turning reports a perfectly still
  angle (exactly `index * period` on a detent) and velocity 0. Bindings take
  discrete values from the index and write them with the step's decimals (0.3,
  not 0.30000000000000004); `params.watchValue(dial, binding, fn)` calls back
  only when the value changes
- `dial.setLabel(Label.NAME | Label.VALUE, text)`: feel name and value readout for
  a board with a display (`info.flags & SF.DISPLAY`). Text is folded to ASCII
  ("180°" becomes "180 deg"), 31 characters at most. The demo does not use it:
  the Detent Dial board has no display

Protocol 6 adds:

- `state.hand`: the estimated torque the hand applies, signed like `torque`, in
  output units (after the torque limit). State is 36 bytes; 32-byte states from
  older firmware parse with `hand = 0`. It is best while the knob turns steadily
  (turntable, free-wheel). `brakingForce(state, fullScale = 0.1, direction)`
  turns it into 0..1: how hard a finger is trying to stop the knob. Pass the
  drive's direction for a motor driven feel, so a platter held to a stop still
  reads. The demo shows it as a finger meter beside the record, and the "Finger"
  feel uses it as the value and to muffle the scratch sound
- a rotor model in three globals, in output torque units: `Global.ROTOR_INERTIA`
  (per rad/s^2), `ROTOR_DRAG` and `ROTOR_DRAG_SPEED` (per rad/s). The free-wheel,
  the drive, the rest hold and the hand estimate use them, so a knob with
  another motor or a heavier cap still works. Info carries 11 globals (8 + 44
  bytes, parsed by length)
- `dial.calibrate(Calibrate.ROTOR_MEASURE)`: the knob spins by itself for about
  10 s, then the rotor globals are stored on the device and logged.
  `Calibrate.ROTOR_STORE` stores them as they are set now. Both are in the
  Device tab under "Rotor"

Protocol 9 (124-byte profile header) adds:

- jog (`jogGain`, `jogSpeed`): turned slowly the value follows the knob one to
  one; spun faster it covers up to `jogGain` times more per turn, half of that
  at `jogSpeed` rad/s of the knob, like pointer acceleration. The landscape,
  index, clicks and triggers sit on the value, so a jog wheel for a timeline
  clicks frame by frame when turned slowly and glides when spun (`fadeSpeed` is
  then the speed of the value: detents going by per second). The value read at
  one knob angle is not the same after a fast turn, so this is for scrubbing,
  not for values kept at a knob position. A profile with `initialAngle` sets the
  value, e.g. to follow a playhead moved elsewhere. Unbounded profiles only; the
  backlash stays in knob angle. The "Timecode jog" preset reads 24 fps timecode
- friction assist (`assist`, 0..1): the motor gives back that share of the
  rotor's own measured drag (the rotor globals) in the way the knob turns, so it
  turns lighter than the bare motor ("Feather"). Used up to 0.9, and it fades in
  above the velocity noise, so a knob let go still stops and one at rest is left
  alone. It does not tell a hand from a coasting knob; the stop relies on the
  part of the drag that is left
- backlash now lets go inside the play: the force is the slope of E(θe(θ)), so
  with the teeth apart nothing pushes, and at the edge of the play the landscape
  takes hold again over a ramp no stiffer than `MAX_SLOPE` (a short play under a
  strong landscape only lets go partly)
- a backlash of 3 degrees or more with an `endImpact` is a loose gear ("Loose
  gear"): the drag is gone too between the teeth, and the knob gets the knock
  where they meet
- virtual inertia is a wheel tied to the knob by a spring and a damper instead
  of a torque against the measured acceleration, which shook the knob at about
  30 Hz once the mass was a few times the rotor's

Firmware older than 9 gets the 112-byte header without these.

Protocol 10 (160-byte profile header, frames up to 448 bytes) adds a speed curve
(`fadeCurveSpeed`, `fadeCurve`): the strength of the detents and clicks at 32
evenly spaced knob speeds from 0 to `fadeCurveSpeed` rad/s (0..255 on the wire,
0..1 in `makeProfile`, which resamples any other count), linear in between and
held past the end. `sampleSpeedBezier` makes the table from a cubic Bezier of
`[rad/s, gain]` points that goes on in straight lines along its end tangents
(up to twice the end speed past the end); `speedBezierGain` reads the Bezier
itself. The speed is the knob's own, smoothed over 80 ms (`SPEED_SMOOTHING`),
also on a jog. It replaces `fadeSpeed` while `fadeCurveSpeed` > 0. The demo
edits it in the Detents group as that Bezier (anchors carry their handles), with
the table and the knob's speed on it. Firmware 9 gets the 124-byte header without it. The
page draws the knob in a neutral color, with a drop shadow in the color of its LEDs. The "Timecode jog" preset (72 frames a turn, Hooke detents, which keep the most torque under the stiffness cap at that spacing) shows a short film the timecode scrubs, its strip following the frame rather than the knob angle; spun hard, its free-wheel keeps it scrolling. A press (or a click on the film) plays and pauses it; on a spinning knob a press only stops it.

Firmware that still speaks version 1 gets the old 80-byte header without these
fields, and the demo shows a notice that the firmware is older (or newer) than
the page.

The demo's feel gallery is grouped (continuous values, detents, smooth,
scrolling, motor driven, textures, switches, springs and landscapes, controls,
driven by the page). Names are short so they fit their buttons; the tooltip
has the longer description. The scrolling
feels show a list that moves with the knob; the "driven by the page" feels send
pulses on a timer, or are small state machines in `src/demo/toys.ts` that watch
the knob and answer with profiles, angle triggers, the host force, pulses and
sounds (Color, Phone, Safe, Music box, Reel, Wind-up, Fortune, Radio, Clock, Stove;
`test/toys.test.ts` runs each against the simulator). On the simulator the
motor is heard as well (`src/demo/hapticSound.worklet.js`, an AudioWorklet):
the torque itself above 20 Hz as a hum, a low buzz rattling in its harmonics,
every sudden change of torque and every detent passed as a tick of the cap's
ring, and a texture's grain as a scrape. Knob > Turn sound off in the app menu turns
it and the toys' sounds off; a real knob stays silent. Detent shapes can take
coefficients (`shapeParams`, `shapeEnergy(name, values)`): the grain of `rough`
(gravel to sandpaper), the flat bottom, flat top and gamma of `sine` (plateau steps, notches), the tip-over of `hooke`, the climb and curve of `ratchet`; the
composer shows them as sliders under the shape. `test/presets.test.ts` runs every feel in the simulator
(sensor noise on): it must come to rest after a slow turn and after a flick,
must not trip the oscillation guard and must stay within the torque limit.

The UI is Vue 3 with [Tweeq](https://github.com/baku89/tweeq) (dark theme);
the library in `src/lib` has no framework dependency. Tweeq is not on npm, so
it is used as source: `npm run setup:tweeq` clones it into `dev_modules/tweeq`
(git-ignored) and `vite.config.ts` aliases `tweeq` to its `src/`. Its code
editor is not used, so Monaco is replaced by a stub to keep the bundle small.
Tweeq loads the Geist fonts from Google Fonts and its icons through Iconify at
run time. The canvases (dial, landscape, torque trace, shape editor) are plain
canvas code in `draw.ts`, colored from Tweeq's `--tq-*` theme variables.
