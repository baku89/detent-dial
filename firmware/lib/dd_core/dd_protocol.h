// Detent Dial wire protocol. Copyright 2026 Baku Hashimoto. MIT.
//
// Framing: COBS([type u8][payload ...][crc16-ccitt LE]) followed by 0x00. Over serial the frames
// are sent as they are. Over the vendor HID report (Detent Dial board, usage page 0xFF44, usage 1,
// report id 1) the same bytes travel in reports of 63 bytes: a count (0..62), then that many bytes.
// All multi-byte fields are little-endian. Floats are IEEE754 binary32.
// Angles are radians, positive = clockwise seen from above. Torques are ratios
// (-1..1) of the available torque. This header is the single source of truth;
// web/src/protocol.ts mirrors it.
#pragma once
#include <stddef.h>
#include <stdint.h>

namespace dd {

static const uint8_t PROTOCOL_VERSION = 14;  // 14: tilt sensitivity global (G_TILT_GAIN, Info 60 bytes), State.tilt is -1..1. 13: press and release click (ProfileHeader 172 bytes). 12: State.tilt_x, tilt_y (44 bytes). 11: supply budget global (G_SUPPLY_RMS, Info 56 bytes). 10: speed curve (ProfileHeader 160 bytes). 9: jog gain, assist (ProfileHeader 124 bytes). 8: profile color (PF_COLOR), MSG_PERSIST. 7: host force, angle triggers, State.triggers. 6: State.hand (36 bytes). 5: drive fields, ProfileHeader 112 bytes
static const size_t MAX_TABLE = 256;
static const size_t MAX_TRIGGERS = 16;
static const float MAX_HOST_FORCE = 0.4f;
static const size_t MAX_FRAME = 448;  // decoded bytes: type + payload + crc. Fits the 172-byte header with a 256-entry table

// Device -> host
enum : uint8_t {
    MSG_STATE = 0x01,
    MSG_ACK = 0x02,
    MSG_LOG = 0x03,   // payload: UTF-8 text, no terminator
    MSG_INFO = 0x04,
    MSG_POWER = 0x05, // Power, 4 times a second, from boards that can measure it (hosts that do not know it skip it)
};
// Host -> device
enum : uint8_t {
    MSG_SET_PROFILE = 0x10,
    MSG_GET_INFO = 0x11,    // no payload
    MSG_SET_STREAM = 0x12,  // u16 rate_hz (0 = off, max 400)
    MSG_PULSE = 0x14,       // f32 amplitude, f32 duration_ms, optional u8 shape (0 = biphasic, 1 = one-sided)
    MSG_SET_LEDS = 0x15,    // u8 count, then count * (r, g, b)
    MSG_CALIBRATE = 0x16,   // u8 what: 0 = motor, 1 = strain tare, 2 = strain "pressed" level, 3 = motor diagnosis,
                            // 4 = measure rotor inertia and drag (knob spins by itself), 5 = store the rotor globals as set,
                            // 6 = log the noise of each strain beam (v0.1: about 1 s of readings)
    MSG_SET_GLOBAL = 0x17,  // u8 nonce, u8 id, f32 value
    MSG_SET_FORCE = 0x19,   // f32 torque (ratio, +-MAX_HOST_FORCE), optional f32 hold_ms (default 100, max 2000).
                            // Added to the feel until hold_ms passes without a new message, then it eases back to 0
    MSG_PERSIST = 0x1B,     // u8 nonce: store the current profile and the globals set so far on flash, restored at boot
                            // (protocol 8). Acked once written: status 0 stored (or nothing changed), 1 failed
    MSG_SET_TRIGGERS = 0x1A,// u8 count (0 clears, max MAX_TRIGGERS), then count * Trigger: pulses the device fires
                            // itself when the knob crosses an angle, so they land on the spot at any speed
    MSG_SET_LABEL = 0x18,   // u8 kind (0 = feel name, 1 = value text), then ASCII text (max 31). For boards with a display
};

enum : uint8_t {  // Profile.flags
    PF_BOUNDED = 1 << 0,     // min_angle/max_angle are walls
    PF_END_SOFT = 1 << 1,    // overscroll style ends (two-sided damping)
    PF_TABLE_SPAN = 1 << 2,  // table maps [min_angle, max_angle] instead of one period
    PF_BUZZ_MOVING = 1 << 3, // the buzz only sounds while the knob turns (a texture)
    PF_COLOR = 1 << 4,       // color[] is the body color: the LEDs take it when the profile is set (protocol 8)
    PF_PRESS_ONE_SIDED = 1 << 6, // the press and release clicks are one push instead of a push and pull (protocol 13)
    PF_TEXTURE = 1 << 5,     // the landscape is a texture: a knob left on it stays put (no rest target, no idle correction)
};

enum : uint8_t {  // Trigger.flags
    TF_ONE_SIDED = 1 << 0,   // one push instead of a push and pull
    TF_CW_ONLY = 1 << 1,     // fires only when crossed in the positive direction
    TF_CCW_ONLY = 1 << 2,
    TF_AGAINST = 1 << 3,     // the first push opposes the motion (a bump), whatever the sign of amplitude
};

enum : uint8_t {  // State.flags
    SF_PRESSED = 1 << 0,
    SF_AT_MIN = 1 << 1,
    SF_AT_MAX = 1 << 2,
    SF_CALIBRATED = 1 << 3,
    SF_STRAIN_OK = 1 << 4,
    SF_RUNAWAY = 1 << 5,     // over speed, or the oscillation guard has cut the gains
    SF_RESTING = 1 << 7,     // the knob is at rest: angle is held still (and snapped to the detent), velocity reads 0
    SF_DISPLAY = 1 << 6,     // Info.flags only: the board has a display and takes MSG_SET_LABEL
    SF_SUPPLY = 1 << 6,      // State.flags only: the supply budget (G_SUPPLY_RMS) is holding the torque down (protocol 11)
};

enum : uint8_t {  // MSG_SET_GLOBAL ids
    G_TORQUE_LIMIT = 0,     // 0..1, scales every torque (power budget)
    G_MAX_SLOPE = 1,        // ratio/rad, stiffness cap for stability
    G_DELAY_COMP = 2,       // seconds, loop delay estimate used for automatic damping
    G_PRESS_THRESHOLD = 3,  // normalized press level counted as "pressed"
    G_STRAIN_TWIST = 4,     // press per unit |torque|, subtracted from the press: twisting against the motor loads the gauge
    G_LED_BRIGHTNESS = 5,   // 0..1
    G_IDLE_CORRECTION = 6,  // 0/1
    G_BRAKE_DERATE = 7,     // ratio per rad/s: torque that opposes the motion is cut by this times the speed
                            // (braking a spinning motor adds its back-EMF to the drive voltage: a current spike)
    // Rotor model, in output torque units (after torque_limit). Measured by MSG_CALIBRATE 4
    // and stored on the device, so a knob with another motor or a heavier cap still works.
    G_ROTOR_INERTIA = 8,    // ratio per rad/s^2
    G_ROTOR_DRAG = 9,       // ratio: torque to keep the rotor just turning
    G_ROTOR_DRAG_SPEED = 10,// ratio per rad/s: growth of that torque with speed
    G_SUPPLY_RMS = 11,      // ratio, 0 = off: the estimated motor current is held to this rms over about a second
                            // (a hand holding the knob against a strong torque for seconds browns out the USB supply). Protocol 11
    G_TILT_GAIN = 12,       // how lightly the knob tilts: a push of 1/this of a press is a full tilt (protocol 14)
    G_COUNT
};

#pragma pack(push, 1)
struct ProfileHeader {      // MSG_SET_PROFILE payload, followed by int8 table[table_len]
    uint8_t nonce;
    uint8_t flags;
    uint16_t table_len;     // 0..MAX_TABLE. sample = torque ratio * 127 (before strength)
    float initial_angle;    // angle to assign to the current pose; NaN = keep current angle
    float period;           // rad. detent pitch: table period, index grid, click grid. 0 = none
    float strength;         // scales the table
    float viscous;          // ratio per rad/s
    float coulomb;          // ratio
    float inertia;          // ratio per rad/s^2
    float backlash;         // rad of play before the landscape follows a reversal; inside it the landscape lets go. From 3 degrees on, with an end_impact, a loose gear: no drag in it, and a knock at its edges
    float click_amp;        // ratio. pulse when the index changes
    float click_ms;
    float min_angle;
    float max_angle;
    float end_stiffness;    // ratio per rad
    float end_damping;      // ratio per rad/s
    float end_impact;       // ratio per rad/s of entry speed, played as a pulse
    float clutch_angle;     // rad past the wall where the wall starts to slip. 0 = never
    float warn_range;       // rad before an end where detents get heavier
    float warn_gain;        // strength multiplier - 1 at the wall
    float press_click_amp;  // ratio. click the device plays itself when the knob is pressed. 0 = none
    uint8_t profile_id;     // echoed in State
    uint8_t color[3];       // r, g, b. Used with PF_COLOR (reserved before protocol 8)
    // Free-wheel (inertial scrolling, like a free-spinning mouse wheel). A flick faster
    // than fly_engage is remembered as the wheel speed; the motor then keeps the knob
    // turning at that speed while it decays. The wheel never goes faster than the hand
    // made it, and it lets go as soon as the knob is held back.
    float fly_engage;       // rad/s. flick speed that starts the wheel. 0 = off
    float fly_coupling;     // ratio per rad/s: how hard the wheel pulls the knob along
    float fly_decay;        // 1/s, how fast the wheel runs down
    float fade_speed;       // rad/s. detents and clicks fade out as the knob spins faster. 0 = never
    float buzz_amp;         // ratio. steady vibration
    float buzz_hz;          // Hz, 5..400
    // Drive (turntable): the motor turns the knob at a steady speed through a slipping
    // clutch. A hand can hold it or scratch it; when let go it spins back up.
    float drive_speed;      // rad/s, signed. 0 = off
    float drive_torque;     // ratio. the most the clutch transmits (how hard it pulls)
    // Jog (protocol 9): turned slowly the value follows the knob one to one; spun faster
    // it covers more per turn, like pointer acceleration. The landscape, the index, the
    // clicks and the triggers all sit on the value, so slow turns meet every detent (a
    // frame each) and fast ones fly over them (fade_speed is then in value rad/s).
    // Unbounded profiles only. Backlash stays in knob angle.
    float jog_gain;         // value per knob angle at full speed. <= 1 = off
    float jog_speed;        // rad/s of the knob where the gain is halfway up
    // Friction assist (protocol 9): the motor gives back this share of the rotor's own
    // drag (G_ROTOR_DRAG, G_ROTOR_DRAG_SPEED) in the way the knob turns, so it turns
    // lighter than the bare motor. 0..1, used up to 0.9: the knob still stops by itself.
    float assist;
    // Speed curve (protocol 10): how strong the detents and clicks are against the
    // speed of the knob, smoothed over about 80 ms so a single fast flick reads as one
    // speed. fade_curve[i] is the gain (0..255 for 0..1) at i/(FADE_CURVE_POINTS-1) of
    // fade_curve_speed, linear in between and held past the last point. Knob speed, not
    // value speed, also on a jog. Used instead of fade_speed when fade_curve_speed > 0.
    // The page draws it as a Bezier and sends it sampled: the firmware only looks it up.
    float fade_curve_speed; // rad/s of the knob at the last point. 0 = no curve
    uint8_t fade_curve[32];
    // Press click (protocol 13), with press_click_amp above. Before, a press took 6 ms and
    // the release clicked at 0.4 of it.
    float press_click_ms;    // total length
    float release_click_amp; // ratio. click when the knob is let go. 0 = none
    float release_click_ms;
};
static const uint8_t FADE_CURVE_POINTS = 32;
struct Trigger {            // MSG_SET_TRIGGERS item
    float angle;            // rad, raw angle (same frame as State.raw_angle)
    float period;           // rad. > 0: repeats every period from angle; 0: this one angle
    float amplitude;        // ratio
    float duration_ms;
    uint8_t flags;          // TF_*
    uint8_t reserved;
};
static_assert(sizeof(Trigger) == 18, "Trigger layout");
struct State {              // MSG_STATE payload
    uint32_t millis;
    float angle;            // value angle: backlash and the value play applied, clamped to the range
    float raw_angle;        // unclamped (shows overscroll past a wall)
    float velocity;         // rad/s
    float torque;           // commanded ratio
    float press;            // normalized, 1 = calibrated press
    int32_t index;          // round(angle / period)
    uint8_t flags;
    uint8_t press_count;    // increments on every press
    uint8_t profile_id;
    uint8_t triggers;       // low 4 bits: count of triggers fired (wraps); high 4 bits: list position of the last one
    float hand;             // estimated torque the hand applies (ratio, signed like torque). See Engine::hand()
    float tilt_x;           // knob pushed over sideways, -1..1 like a stick (see G_TILT_GAIN): positive = to the right,
    float tilt_y;           // positive = away from the USB side. 0 on boards that cannot tell (protocol 12)
};
static_assert(sizeof(State) == 44, "State layout");
struct Power {              // MSG_POWER payload
    uint16_t cc_mv[2];      // CC1 and CC2: what the host says it can supply (USB-C). Over 0.2 V: USB default, 0.66 V: 1.5 A, 1.23 V: 3 A
    uint16_t motor_ma;      // current into the motor supply, mean since the last one
};
struct Ack {
    uint8_t nonce;
    uint8_t status;         // 0 = ok
};
struct Info {
    uint8_t protocol_version;
    uint8_t hardware;       // 0 = SmartKnob view_base, 1 = Detent Dial
    uint8_t fw_major;
    uint8_t fw_minor;
    uint8_t flags;          // SF_CALIBRATED, SF_STRAIN_OK
    uint8_t num_leds;
    uint16_t loop_hz;       // measured haptic loop rate
    float globals[G_COUNT];
};
#pragma pack(pop)

static_assert(sizeof(ProfileHeader) == 172, "ProfileHeader layout");
static_assert(sizeof(Info) == 8 + 4 * G_COUNT, "Info layout");

uint16_t crc16(const uint8_t* data, size_t len);
// Returns encoded length (without the trailing 0). dst needs len + len/254 + 1 bytes.
size_t cobsEncode(const uint8_t* src, size_t len, uint8_t* dst);
// Returns decoded length, or 0 on malformed input.
size_t cobsDecode(const uint8_t* src, size_t len, uint8_t* dst);
// Builds a complete frame (COBS + trailing 0) into out; returns its length.
size_t buildFrame(uint8_t type, const void* payload, size_t len, uint8_t* out);

// Accumulates bytes and yields validated frames.
class FrameReader {
   public:
    // Feed one byte. Returns true when a frame is ready: type() and payload()/size().
    bool feed(uint8_t b);
    uint8_t type() const { return decoded_[0]; }
    const uint8_t* payload() const { return decoded_ + 1; }
    size_t size() const { return size_; }

   private:
    uint8_t raw_[MAX_FRAME + MAX_FRAME / 254 + 2];
    uint8_t decoded_[MAX_FRAME];
    size_t raw_len_ = 0;
    size_t size_ = 0;
    bool overflow_ = false;
};

}  // namespace dd
