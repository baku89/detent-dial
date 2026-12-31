// Copyright 2026 Baku Hashimoto. MIT.
#include "dd_engine.h"

#include <math.h>
#include <string.h>

// Torque limit at boot, for boards that start weaker (build flag)
#ifndef DD_TORQUE_LIMIT
#define DD_TORQUE_LIMIT 0.5f
#endif
// The most a click (the sum of the transient pulses) may add to the output, after
// torque_limit. A click flips its sign half way, so the current swings twice this.
// On the v0.1 board straight to a Mac, a 0.9 click at torque_limit 0.5 (0.45, Shutter)
// dropped USB with a power-on reset, again and again (2026-12-30). 1 = no cap.
#ifndef DD_PULSE_PEAK
#define DD_PULSE_PEAK 1.0f
#endif
// Press per unit of torque that a twist puts on the gauge
#ifndef DD_STRAIN_TWIST
#define DD_STRAIN_TWIST 1.6f
#endif

namespace dd {

static const float INDEX_HYSTERESIS = 0.05f;  // fraction of a period
static const float ACCEL_TF = 0.015f;         // s
static const float FEEL_TF = 0.008f;          // s, smoothing of the velocity used by the feel terms
static const float RUNAWAY_VELOCITY = 60.0f;  // rad/s
static const float REST_VELOCITY = 0.35f;    // rad/s of the smoothed velocity: below this nobody is turning
static const float REST_DELAY = 0.12f;       // s
static const float REST_BAND = 0.006f;       // rad (0.34 deg): encoder jitter stays inside
static const float REST_BAND_MAX = 0.03f;    // rad
// Play of the reported angle: it follows the knob only once the knob has moved half of
// this away from it, like a pointer pushed around inside a slot. The angle noise (0.24
// to 0.27 deg peak to peak, with a hand on the knob too) stays inside, so a value read
// from the angle only changes when the knob is really turned. The feel does not use it.
// A profile's own backlash counts towards it (that play holds the value the same way).
static const float VALUE_PLAY = 0.008f;      // rad (0.46 deg), the whole slot
static const float REST_SNAP = 0.25f;        // share of the period around a detent that reads as the detent
static const float REST_BLEND = 0.1f;        // s
static const float IMPACT_DRIVEN_MARGIN = 1.0f;  // rad/s over the drive speed above which a hit counts as the hand's
static const float IMPACT_COASTING = 0.25f;   // share of the knock left when a free wheel coasts into the end
static const float FORCE_TF = 0.005f;         // s, easing of the host force
static const float TRIGGER_HYST = 0.004f;     // rad
static const float END_LATCH_TIME = 0.6f;     // s after leaving the end during which motion counts as rebound
static const float END_LATCH_RANGE = 0.17f;   // rad (10 deg) from an end within which a knob that touched it still reads the end (a hard end with a knock throws the knob back 5 to 8 deg)
static const float REST_EASE = 0.06f;        // s, how fast the held value eases to the valley bottom
static const float REST_SNAP_MAX = 1.5f;     // rad, furthest valley bottom that a resting knob is taken to have reached
static const float REST_EASE_PER_RAD = 0.3f; // s/rad
static const float IDLE_VELOCITY = 0.05f;     // rad/s
static const float IDLE_DELAY = 0.5f;         // s
static const float IDLE_MAX_SHIFT = 0.087f;   // rad (5 deg)
static const float IDLE_RATE = 0.5f;          // 1/s
static const float IMPACT_MS = 6.0f;
static const float FLY_END_DECEL = 120.0f;    // rad/s^2, how hard the wheel slows down ahead of an end
static const float FLY_END_SPEED = 1.5f;      // rad/s, speed it arrives with
static const float FLY_END_BRAKE = 0.08f;     // ratio per rad/s over the allowed speed
static const float FLY_END_BRAKE_MAX = 0.7f;  // ratio
static const float FLY_WALL_COOLDOWN = 0.4f;  // s after an end before the wheel can start again
static const float FLY_AHEAD = 0.5f;          // rad/s ahead of the wheel at which the friction cancelling is fully off
static const float FLY_RELATCH = 1.2f;        // rad/s faster than the wheel before a spinning wheel takes the knob's speed
static const float FLY_DRAG_SHARE = 0.9f;     // share of the rotor drag the free-wheel cancels outright (the rest is learned)
static const float DRIVE_DRAG_SHARE = 0.85f;  // share of the rotor drag cancelled outright while driven
static const float DRIVE_END_DECEL = 10.0f;   // rad/s^2, slowing down of the drive ahead of an end
static const float DRIVE_END_MARGIN = 0.01f;  // rad past the end the drive aims for, so it comes to lean on it
static const float DRIVE_END_GAIN = 8.0f;     // 1/s
static const float DRIVE_TRIM = 0.4f;         // share of the rotor drag the speed loop may add on top of the clutch torque
static const float DRIVE_V0 = 0.5f;           // rad/s around standstill over which the cancelling turns over
static const float REST_DRAG_MARGIN = 1.0f;   // a resting knob counts as let go where the landscape pushes less than the drag
// Rotor model for the hand estimate, in output torque units (after torque_limit). Measured
// on the view_base motor: holding 3.5 rad/s takes 0.045, 18 rad/s about 0.1.
static const float HAND_V0 = 0.3f;            // rad/s
static const float HAND_TF = 0.03f;           // s
static const float BRAKE_MIN_TORQUE = 0.05f;  // ratio always available for braking
// Supply budget (G_SUPPLY_RMS): the motor current, estimated as the output less the
// back-EMF (the rotor's speed drag, measured), is held to an rms over about a second.
// (0.3 s caught a push sooner, but then a stop no longer held against a light hand.)
static const float SUPPLY_TAU = 1.0f;  // s
static const float BUZZ_FULL_SPEED = 5.0f;    // rad/s where a PF_BUZZ_MOVING texture reaches full strength
static const float DRIVE_MAX_TORQUE = 0.4f;   // ratio
static const float DRIVE_KI = 6.0f;           // 1/s, integral rate of the drive relative to its coupling
static const float PRESS_BRAKE_START = 0.4f;  // normalized press where braking begins
static const float PRESS_BRAKE = 0.08f;       // ratio per rad/s at full press
static const float FLY_MAX_SPEED = 40.0f;     // rad/s
static const float FLY_COAST_FRICTION = 0.4f; // rad/s^2, so the wheel really stops
static const float FLY_CLICK_KEEP = 0.4f;     // share of click_amp kept while free-wheeling
static const float FLY_STOP_SPEED = 0.5f;     // rad/s
static const float FLY_REACH = 0.3f;          // rad/s the knob may lag before the wheel slows with it
static const float FLY_REACH_PER_SPEED = 0.2f;  // with the knob held still the wheel ends below the stop speed and lets go
static const float FLY_PULL = 0.03f;  // ratio, the most the wheel pulls a lagging knob beyond its friction
static const float FLY_LEARN = 0.5f;  // 1/s, slow: a finger must not be learned as friction
static const float FLY_LEARN_MAX = 0.02f;  // ratio
static const float FLY_FADE_IN = 1.5f;        // rad/s above the stop speed over which the friction cancelling fades in
static const float FLY_LAND_MAX = 1.0f;        // s, the longest a wheel crawls on to the next detent
static const float FLY_LAND_RATE = 10.0f;      // 1/s: crawling, the speed is this times the distance left, so it arrives at rest
static const float FLY_LAND_MIN_SPEED = 0.1f;  // rad/s
static const float FLY_LAND_THERE = 0.002f;    // rad
static const float DAMP_DEADBAND = 0.25f;     // rad/s, just above the velocity noise at rest
static const float IMPACT_MIN_SPEED = 0.4f;   // rad/s, slower arrivals get no knock
static const float IMPACT_BASE = 0.5f;        // share of end_impact at a gentle arrival
static const float IMPACT_PER_SPEED = 0.12f;  // more per rad/s: full end_impact at about 4 rad/s
static const float IMPACT_REARM = 0.03f;      // rad back inside the range before the next knock
static const float WALL_SLOW_ENTRY = 1.5f;    // rad/s, below this the entry speed does not stiffen the damping
static const float WALL_DAMP_MAX = 0.1f;      // ratio per rad/s, the most viscous gain known to be stable on the knob
static const float WALL_DAMP_RAMP = 0.02f;    // rad of penetration over which the wall damping fades in
static const float WALL_EXIT_DAMPING = 0.4f;  // fraction of end_damping applied while leaving a hard wall
// Oscillation guard: a hand never reverses the knob this often.
static const float GUARD_VELOCITY = 1.0f;     // rad/s, reversal hysteresis
static const float GUARD_WINDOW = 0.4f;       // s
static const int GUARD_REVERSALS = 9;         // reversals per window (about 11 Hz and up, for the whole window)
static const float GUARD_RECOVER_TAU = 8.0f;  // s
// Jog: the value covers more per turn as the knob spins faster.
static const float JOG_TF = 0.08f;            // s, smoothing of the speed behind the gain: the detents' own jolts must not flicker it
static const float JOG_GAIN_MAX = 200.0f;
// Backlash: inside the play the landscape lets go, and takes hold again over a short ramp.
static const float BACKLASH_RAMP = 0.0035f;   // rad (0.2 deg), at least; longer where the landscape pushes hard
// A play this wide with a knock (end_impact) is a loose gear: the knob is one wheel, the landscape and the drag sit on the other.
// Between the teeth nothing holds the knob. Where they meet it gets the knock of an end.
static const float LOOSE_PLAY = 0.05f;        // rad (3 deg)
// Friction assist.
static const float ASSIST_MAX = 0.9f;         // share of the rotor drag
static const float ASSIST_V0 = 0.5f;          // rad/s above the noise floor over which it fades in
static const float ASSIST_START = 0.007f;     // rad (0.4 deg) from rest before the assist starts: above the angle noise (0.24 deg peak to peak at rest)
static const float ASSIST_START_HOLD = 0.15f; // s it stays on after the knob last moved on
// Virtual inertia: a wheel tied to the knob by a spring and a damper.
static const float MASS_STIFFNESS = 0.5f;     // share of max_slope: the tie is softer than the steepest detent
static const float MASS_DAMPING = 0.05f;      // ratio per rad/s across the tie, at least
static const float MASS_ZETA = 0.7f;          // damping ratio of the wheel on the tie (the share the knob does not carry is the wheel's own)
static const float MASS_MAX_TORQUE = 0.5f;    // ratio, the most the tie pulls; beyond it the wheel slips

static inline float clampf(float v, float lo, float hi) { return v < lo ? lo : (v > hi ? hi : v); }

Engine::Engine() {
    memset(&p_, 0, sizeof(p_));
    g_[G_TORQUE_LIMIT] = DD_TORQUE_LIMIT;  // view_base dropped off USB (direct to a Mac) on a 0.6 reversal pulse
    g_[G_MAX_SLOPE] = 8.0f;  // measured on view_base at 4 kHz: 8 settles, 12 oscillates
    g_[G_DELAY_COMP] = 0.003f;
    // Measured on view_base 2026-12-08: twisting against the motor reads as about 1.6 x |torque|
    // of press in either direction (0.92 at the 0.5 torque limit), and a real press tilts the knob
    // enough for 0.15 to 0.2 of torque. With the twist taken out, presses peak at 0.9 to 1.2.
    g_[G_PRESS_THRESHOLD] = 0.7f;
    g_[G_STRAIN_TWIST] = DD_STRAIN_TWIST;
    g_[G_LED_BRIGHTNESS] = 0.3f;
    g_[G_IDLE_CORRECTION] = 1.0f;
    g_[G_ROTOR_INERTIA] = 0.0006f;       // view_base motor with the stock knob, measured 2026-12-08
    g_[G_ROTOR_DRAG] = 0.032f;
    g_[G_ROTOR_DRAG_SPEED] = 0.0038f;
    g_[G_BRAKE_DERATE] = 0.006f;  // a guess until incident logs say more
    // Detents and clicks are short and stay whole; a hand holding the knob against a wall,
    // or a strong landscape spun hard, draws current for seconds and the USB host cuts the
    // power (incidents 2026-12-08 Stove at 0.36 rms over 1 s, 2026-12-10 Hooke at 0.29;
    // nothing went wrong up to 0.14).
    g_[G_SUPPLY_RMS] = 0.2f;
    g_[G_TILT_GAIN] = 2.5f;
}

void Engine::setGlobal(uint8_t id, float value) {
    if (id >= G_COUNT || !__builtin_isfinite(value)) return;
    if (id == G_TORQUE_LIMIT || id == G_LED_BRIGHTNESS) value = clampf(value, 0, 1);
    if (id == G_MAX_SLOPE) value = clampf(value, 0.1f, 200);
    if (id == G_DELAY_COMP) value = clampf(value, 0, 0.02f);
    if (id == G_BRAKE_DERATE) value = clampf(value, 0, 0.1f);
    if (id == G_STRAIN_TWIST) value = clampf(value, 0, 5);
    if (id == G_ROTOR_INERTIA) value = clampf(value, 0, 0.02f);
    if (id == G_ROTOR_DRAG) value = clampf(value, 0, 0.3f);
    if (id == G_ROTOR_DRAG_SPEED) value = clampf(value, 0, 0.03f);
    if (id == G_SUPPLY_RMS) value = clampf(value, 0, 1);
    if (id == G_TILT_GAIN) value = clampf(value, 0.5f, 8);
    g_[id] = value;
    if (id == G_MAX_SLOPE) limitTable();
}

bool Engine::setProfile(const Profile& p, float raw_angle) {
    const ProfileHeader& h = p.h;
    const float* f = &h.period;
    for (int i = 0; i < 17; i++)  // period .. press_click_amp
        if (!__builtin_isfinite(f[i])) return false;
    if (h.table_len > MAX_TABLE || h.table_len == 1) return false;
    if (h.period < 0 || h.strength < 0 || h.backlash < 0 || h.viscous < 0 || h.coulomb < 0) return false;
    if (h.end_stiffness < 0 || h.end_damping < 0 || h.clutch_angle < 0 || h.warn_range < 0) return false;
    if (!__builtin_isfinite(h.fly_engage) || !__builtin_isfinite(h.fly_coupling) || !__builtin_isfinite(h.fly_decay)) return false;
    if (h.fly_engage < 0 || h.fly_coupling < 0 || h.fly_decay < 0) return false;
    if (!__builtin_isfinite(h.fade_speed) || !__builtin_isfinite(h.buzz_amp) || !__builtin_isfinite(h.buzz_hz)) return false;
    if (h.fade_speed < 0 || h.buzz_amp < 0 || h.buzz_hz < 0) return false;
    if (!__builtin_isfinite(h.drive_speed) || !__builtin_isfinite(h.drive_torque) || h.drive_torque < 0) return false;
    if (!__builtin_isfinite(h.jog_gain) || !__builtin_isfinite(h.jog_speed) || !__builtin_isfinite(h.assist)) return false;
    if (h.jog_gain < 0 || h.jog_speed < 0 || h.assist < 0 || h.assist > 1) return false;
    if (!__builtin_isfinite(h.fade_curve_speed) || h.fade_curve_speed < 0) return false;
    if (!__builtin_isfinite(h.press_click_ms) || !__builtin_isfinite(h.release_click_amp) || !__builtin_isfinite(h.release_click_ms)) return false;
    if (h.press_click_ms < 0 || h.release_click_amp < 0 || h.release_click_ms < 0) return false;
    bool bounded = h.flags & PF_BOUNDED;
    if (bounded && !(h.max_angle >= h.min_angle)) return false;
    if ((h.flags & PF_TABLE_SPAN) && (!bounded || h.max_angle <= h.min_angle)) return false;

    float theta = has_origin_ ? raw_angle - origin_ : 0;
    bool held = false;
    if (!__builtin_isnan(h.initial_angle)) {
        if (!__builtin_isfinite(h.initial_angle)) return false;
        theta = h.initial_angle;
    }
    else if (bounded && has_origin_ && (p_.h.flags & PF_BOUNDED)) {
        // Pushed past a stop that the new profile has as well: it stays pushed past it. Clamped, the angle would shift.
        held = (theta > h.max_angle && h.max_angle == p_.h.max_angle) || (theta < h.min_angle && h.min_angle == p_.h.min_angle);
    }
    if (bounded && !held) theta = clampf(theta, h.min_angle, h.max_angle);

    p_ = p;
    origin_ = raw_angle - theta;
    has_origin_ = true;
    theta_ = theta_e_ = value_angle_ = theta;
    resting_ = false;
    rest_time_ = rest_offset_ = 0;
    end_latch_ = 0;
    index_ = h.period > 0 ? (int32_t)lroundf(theta / h.period) : 0;
    wall_ = 0;
    wall_armed_ = !held;
    flags_ = 0;
    fly_w_ = 0;
    fly_lag_ = 0;
    fly_land_ = 0;
    mass_on_ = false;
    jog_g_ = 1;
    last_raw_ = raw_angle;
    drive_i_ = 0;
    friction_anchor_ = theta;
    assist_anchor_ = theta;
    assist_hold_ = 0;
    guard_scale_ = 1;
    guard_count_ = 0;

    limitTable();
    return true;
}

// The stiffness cap, applied where it bites. Only restoring stretches (torque falling
// with angle) act as a spring, and at the profile's strength none may be stiffer than
// G_MAX_SLOPE. Where one is, its torque is pulled toward zero until the fall is just
// that steep: the detents stay where they are (a zero stays zero, no value changes
// sign) and the gentle rest of the landscape keeps its full torque. Scaling the whole
// table down instead flattened the whole landscape for one steep stretch.
// max_table_slope_ is the steepest restoring slope left (ratio per rad at strength 1):
// only a gain above the strength (end warning, jog) can still go past the cap, and
// update() scales that down.
void Engine::limitTable() {
    const ProfileHeader& h = p_.h;
    int n = h.table_len;
    float* v = lim_;
    for (int i = 0; i < n; i++) v[i] = p_.table[i] / 127.0f;
    max_table_slope_ = 0;
    if (n < 2) return;
    bool span = h.flags & PF_TABLE_SPAN;
    float per_step = span ? (n - 1) / (h.max_angle - h.min_angle) : (h.period > 0 ? n / h.period : 0);
    int steps = span ? n - 1 : n;
    if (per_step > 0 && h.strength > 0) {
        float drop = g_[G_MAX_SLOPE] / (h.strength * per_step);  // the steepest fall allowed per step
        float over = drop * 1.0001f;
        for (int round = 0; round < 16; round++) {
            bool changed = false;
            // Backward: a positive value comes down to what the next one allows.
            for (int i = steps - 1; i >= 0; i--) {
                int j = (i + 1) % n;
                if (v[i] > 0 && v[i] - v[j] > over) {
                    v[i] = fmaxf(0, v[j] + drop);
                    changed = true;
                }
            }
            // Forward: a negative value comes up to what the previous one allows.
            for (int i = 0; i < steps; i++) {
                int j = (i + 1) % n;
                if (v[j] < 0 && v[i] - v[j] > over) {
                    v[j] = fminf(0, v[i] - drop);
                    changed = true;
                }
            }
            if (!changed) break;
        }
    }
    for (int i = 0; i < steps; i++) {
        float d = -(v[(i + 1) % n] - v[i]) * per_step;
        if (d > max_table_slope_) max_table_slope_ = d;
    }
    restMap();
}

// Where a knob left alone comes to rest, as a map made once per table: from each sample,
// the distance (in samples) downhill to the first point where the landscape stops
// pushing: the bottom of a valley, or the edge of a flat bottom. stop_right_ for a push
// to the right (positive torque), stop_left_ for one to the left. The torque is linear
// between samples, so the points are exact. Infinity where it never stops (a table that
// pushes one way all round).
void Engine::restMap() {
    const float* v = lim_;
    int n = p_.h.table_len;
    bool span = p_.h.flags & PF_TABLE_SPAN;
    float* right = stop_right_;
    float* left = stop_left_;
    // Twice round, so a chain that wraps past the start is filled in too.
    for (int pass = 0; pass < (span ? 1 : 2); pass++) {
        for (int k = n - 1; k >= 0; k--) {
            if (!(v[k] > 0)) right[k] = 0;
            else if (span && k == n - 1) right[k] = 0;  // pushed to the end of the range
            else {
                float b = v[(k + 1) % n];
                right[k] = b <= 0 ? v[k] / (v[k] - b) : (pass == 0 && !span && k == n - 1) ? INFINITY : 1 + right[(k + 1) % n];
            }
        }
        for (int k = 0; k < n; k++) {
            if (!(v[k] < 0)) left[k] = 0;
            else if (span && k == 0) left[k] = 0;
            else {
                float a = v[(k - 1 + n) % n];
                left[k] = a >= 0 ? -v[k] / (a - v[k]) : (pass == 0 && !span && k == 0) ? INFINITY : 1 + left[(k - 1 + n) % n];
            }
        }
    }
    for (int k = 0; k < n; k++) {
        if (right[k] > n) right[k] = INFINITY;
        if (left[k] > n) left[k] = INFINITY;
    }
}

void Engine::setForce(float torque, float hold_ms) {
    if (!(torque == torque)) return;
    force_target_ = clampf(torque, -MAX_HOST_FORCE, MAX_HOST_FORCE);
    force_time_ = clampf(hold_ms > 0 ? hold_ms : 100.0f, 1, 2000) * 0.001f;
}

void Engine::setTriggers(const Trigger* list, size_t count) {
    trigger_count_ = (uint8_t)(count > MAX_TRIGGERS ? MAX_TRIGGERS : count);
    for (uint8_t i = 0; i < trigger_count_; i++) triggers_[i] = list[i];
    trigger_init_ = true;
}

void Engine::pulse(float amp, float ms, bool biphasic) {
    if (!__builtin_isfinite(amp) || !__builtin_isfinite(ms) || ms <= 0) return;
    // Take a free slot, or replace the pulse closest to its end.
    Pulse* slot = &pulses_[0];
    for (Pulse& p : pulses_) {
        if (p.t >= p.total) { slot = &p; break; }
        if (p.total - p.t < slot->total - slot->t) slot = &p;
    }
    slot->amp = clampf(amp, -1, 1);
    slot->total = clampf(ms, 0.5f, 100) * 0.001f;
    slot->t = 0;
    slot->biphasic = biphasic;
}

// Torque to keep the rotor turning at speed w, in the engine's own units (before torque_limit).
float Engine::rotorDrag(float w) const {
    float limit = g_[G_TORQUE_LIMIT] > 0.05f ? g_[G_TORQUE_LIMIT] : 0.05f;
    return (g_[G_ROTOR_DRAG] + g_[G_ROTOR_DRAG_SPEED] * w) / limit;
}

// Where the landscape lets a knob at `from` come to rest (see restMap): `from` itself
// where nothing pushes, else downhill to the bottom or to the edge of a flat bottom.
// False when that is further than REST_SNAP_MAX.
bool Engine::restPoint(float from, float* out) const {
    const ProfileHeader& h = p_.h;
    int n = h.table_len;
    bool span = h.flags & PF_TABLE_SPAN;
    if (n < 2) return false;
    float step = span ? (h.max_angle - h.min_angle) / (n - 1) : h.period / n;
    if (!(step > 0)) return false;
    float t = tableTorque(from);
    if (t == 0) { *out = from; return true; }
    float base = span ? h.min_angle : 0;
    float u = (from - base) / step;
    int32_t i0 = (int32_t)floorf(u);
    if (span) i0 = i0 < 0 ? 0 : (i0 > n - 2 ? n - 2 : i0);
    int k0 = (int)(((i0 % n) + n) % n);
    int k1 = span ? (int)i0 + 1 : (k0 + 1) % n;
    float a = lim_[k0], b = lim_[k1];
    float x;  // in samples, unwrapped like u
    if (t > 0) x = b <= 0 ? i0 + a / (a - b) : i0 + 1 + stop_right_[k1];
    else x = a >= 0 ? i0 + a / (a - b) : i0 - stop_left_[k0];
    x = base + x * step;
    if (!__builtin_isfinite(x) || fabsf(x - from) > REST_SNAP_MAX) return false;
    *out = x;
    return true;
}

float Engine::tableTorque(float angle, float* slope) const {
    const ProfileHeader& h = p_.h;
    int n = h.table_len;
    if (slope) *slope = 0;
    if (n < 2) return 0;
    float u, per_step;
    int i0, i1;
    if (h.flags & PF_TABLE_SPAN) {
        per_step = (n - 1) / (h.max_angle - h.min_angle);
        u = clampf((angle - h.min_angle) * per_step, 0, (float)(n - 1));
        i0 = (int)u;
        if (i0 > n - 2) i0 = n - 2;
        i1 = i0 + 1;
    } else {
        if (h.period <= 0) return 0;
        per_step = n / h.period;
        float x = angle / h.period;
        x -= floorf(x);
        u = x * n;
        i0 = (int)u;
        if (i0 >= n) i0 = n - 1;
        i1 = (i0 + 1) % n;
    }
    float a = lim_[i0], b = lim_[i1];
    if (slope) *slope = (b - a) * per_step;
    return a + (b - a) * (u - i0);
}

float Engine::update(float raw_angle, float velocity, float dt) {
    const ProfileHeader& h = p_.h;
    if (!has_origin_) {
        origin_ = raw_angle;
        has_origin_ = true;
    }
    if (!(dt > 0)) dt = 0.001f;
    const bool bounded = h.flags & PF_BOUNDED;

    // Jog: the value runs ahead of the knob by the gain. The coordinate slips under the
    // knob like the clutch below, and everything that follows works on the value. The
    // backlash and the friction bristle move along, so their play stays in knob angle.
    jog_v_ += (fabsf(velocity) - jog_v_) * (dt / (JOG_TF + dt));
    jog_g_ = 1;
    if (h.jog_gain > 1 && h.jog_speed > 0 && !bounded) {
        // Flat while slow (a detent per frame stays a detent per frame), half at jog_speed.
        float r2 = jog_v_ / h.jog_speed;
        r2 *= r2;
        jog_g_ = 1 + (fminf(h.jog_gain, JOG_GAIN_MAX) - 1) * r2 * r2 / (1 + r2 * r2);
        float extra = (jog_g_ - 1) * (raw_angle - last_raw_);
        origin_ -= extra;
        theta_e_ += extra;
        friction_anchor_ += extra;
    }
    last_raw_ = raw_angle;
    float theta = raw_angle - origin_;

    // Slip clutch: past the limit the wall travels with the knob.
    if (bounded && h.clutch_angle > 0) {
        float over = theta - (h.max_angle + h.clutch_angle);
        float under = theta - (h.min_angle - h.clutch_angle);
        float slip = over > 0 ? over : (under < 0 ? under : 0);
        origin_ += slip;
        theta -= slip;
        friction_anchor_ -= slip;
    }
    theta_ = theta;

    // Backlash: the landscape only follows after the play is taken up.
    float half = h.backlash * 0.5f;
    if (theta - theta_e_ > half) theta_e_ = theta - half;
    else if (theta_e_ - theta > half) theta_e_ = theta + half;

    float tv = bounded ? clampf(theta_e_, h.min_angle, h.max_angle) : theta_e_;

    // Speed fade: 1 at rest, 0.5 at fade_speed, towards 0 when spun fast. On a jog it is
    // the speed of the value: how many detents go by each second. A speed curve, when
    // given, sets it point by point instead.
    float fade = 1;
    if (h.fade_curve_speed > 0) {
        // Speed curve: the knob's own smoothed speed, read off the points.
        float x = jog_v_ / h.fade_curve_speed * (FADE_CURVE_POINTS - 1);
        if (x >= FADE_CURVE_POINTS - 1) {
            fade = h.fade_curve[FADE_CURVE_POINTS - 1] / 255.0f;
        } else {
            int i = (int)x;
            float f = x - i;
            fade = (h.fade_curve[i] * (1 - f) + h.fade_curve[i + 1] * f) / 255.0f;
        }
    } else if (h.fade_speed > 0) {
        float r = feel_velocity_ * jog_g_ / h.fade_speed;
        fade = 1 / (1 + r * r);
    }

    uint8_t flags = 0;
    float torque = 0;
    float stiffness = 0;  // local restoring stiffness, for the automatic damping
    float land = 0, land_slope = 0;

    engaged_ = true;
    // Energy landscape (the table already holds -dE/dtheta).
    if (h.table_len >= 2 && h.strength > 0) {
        float gain = h.strength * guard_scale_;
        if (bounded && h.warn_range > 0 && h.warn_gain != 0) {
            float d = fminf(tv - h.min_angle, h.max_angle - tv);
            if (d < h.warn_range) gain *= 1 + h.warn_gain * (1 - d / h.warn_range);
        }
        // On a jog the knob turns the landscape faster by the gain: so much stiffer.
        if (max_table_slope_ > 0 && max_table_slope_ * gain * jog_g_ > g_[G_MAX_SLOPE]) gain = g_[G_MAX_SLOPE] / (max_table_slope_ * jog_g_);
        // The speed fade comes after the stiffness cap. Before it, a steep shape (ratchet)
        // that was already cut down by the cap did not fade until far higher speeds.
        // While the free-wheel coasts the landscape is off: a detent coming back as it
        // slows would catch the knob and stop it dead. The wheel lands on one instead.
        gain *= fly_w_ != 0 ? 0 : fade;
        float s;
        land = gain * tableTorque(tv, &s);
        land_slope = gain * s;
        // Backlash: inside the play the landscape lets go (the teeth are apart), and takes
        // hold again over a ramp at the edge, soft enough to stay under the stiffness cap.
        // The force is the slope of E(theta_e(theta)): E'(theta_e) times dtheta_e/dtheta.
        float engage = 1, engage_slope = 0;
        if (half > 0) {
            float kmax = g_[G_MAX_SLOPE] * guard_scale_;
            float need = fmaxf(BACKLASH_RAMP, fabsf(land) / kmax);
            float ramp = fminf(half, need);
            float depth = fminf(1.0f, half / need);  // a play shorter than the ramp only lets go partly
            float x = clampf((fabsf(theta - theta_e_) - (half - ramp)) / ramp, 0, 1);
            engage = 1 - depth * (1 - x);
            engage_slope = x > 0 && x < 1 ? depth / ramp : 0;
        }
        torque += land * engage;
        stiffness += fabsf(land) * engage_slope;
        land_slope *= engage;
        if (land_slope < 0) stiffness -= land_slope * jog_g_;
        engaged_ = engage > 0.99f;
    }

    const bool loose = h.backlash >= LOOSE_PLAY && h.end_impact > 0;
    const float gap = half - fabsf(theta - theta_e_);  // to the nearer tooth
    if (loose) {
        if (gap > IMPACT_REARM) tooth_armed_ = true;
        else if (gap < 1e-4f && tooth_armed_) {
            tooth_armed_ = false;
            float v = fabsf(velocity);
            if (v > IMPACT_MIN_SPEED)
                pulse((theta > theta_e_ ? -1 : 1) * clampf(h.end_impact * (IMPACT_BASE + IMPACT_PER_SPEED * v), 0, 1), IMPACT_MS, false);
        }
    }

    // Index and the click when it changes.
    if (h.period > 0) {
        float x = tv / h.period;
        if (fabsf(x - index_) > 0.5f + INDEX_HYSTERESIS) {
            index_ = (int32_t)lroundf(x);
            // While the free-wheel spins, the detents fade but the clicks stay audible:
            // a run of faint ticks whose pitch falls as the wheel runs down. A speed curve
            // says itself how strong they are at each speed.
            float keep = fly_w_ != 0 && h.fade_curve_speed <= 0 ? FLY_CLICK_KEEP : 0;
            float amp = h.click_amp * fmaxf(fade, keep);
            if (amp > 0.01f) pulse(velocity >= 0 ? -amp : amp, h.click_ms, true);
        }
    } else {
        index_ = 0;
    }

    // Walls.
    int wall = 0;
    if (bounded) {
        float pen = theta > h.max_angle ? theta - h.max_angle : (theta < h.min_angle ? theta - h.min_angle : 0);
        if (pen != 0) {
            wall = pen > 0 ? 1 : -1;
            flags |= wall > 0 ? SF_AT_MAX : SF_AT_MIN;
            if (wall != wall_) {
                entry_speed_ = fabsf(velocity);
                // Only a real hit gets an impact. A knob resting on a detent that sits at
                // the wall crosses the edge all the time with sensor noise.
                // The knock of hitting the end: one short push back, there even on a gentle
                // arrival and harder with speed. It fires once per visit: the knob has to
                // come back inside the range before it is armed again, so a knob resting on
                // the edge does not tick with sensor noise.
                if (h.end_impact > 0 && wall_armed_ && entry_speed_ > IMPACT_MIN_SPEED) {
                    // A free wheel that eased into the end has no hand on it: the full
                    // knock would throw the bare rotor back by several degrees.
                    float amp = h.end_impact * (IMPACT_BASE + IMPACT_PER_SPEED * entry_speed_) * (fly_w_ != 0 ? IMPACT_COASTING : 1.0f);
                    // A drive that brings the knob to this end gets none: the knock would
                    // throw it back out, the drive would bring it in again, for ever.
                    bool driven = h.drive_speed * wall > 0 && h.drive_torque > 0 && entry_speed_ < fabsf(h.drive_speed) + IMPACT_DRIVEN_MARGIN;
                    if (!driven) pulse(-wall * clampf(amp, 0, 1), IMPACT_MS, false);
                    wall_armed_ = false;
                }
                if (entry_speed_ <= WALL_SLOW_ENTRY) entry_speed_ = 0;
            }
            float k = fminf(h.end_stiffness, g_[G_MAX_SLOPE]) * guard_scale_;  // same limit as detents: stiffer rings
            torque -= k * pen;
            // Inside the wall the landscape is frozen at its edge value: it is no spring
            // there, and counting it would double the damping.
            stiffness = k;
            bool pushing = velocity * wall > 0;
            // Full damping going in. Coming out, a hard wall keeps a little so a released
            // knob does not rattle against it; a soft end damps both ways.
            // Capped: velocity feedback stronger than this rings on its own (the loop delay),
            // which is what a fast arrival, e.g. a free-wheeling list, used to do.
            float d = fminf(h.end_damping * (1 + entry_speed_ * 0.2f), WALL_DAMP_MAX);
            if (!pushing && !(h.flags & PF_END_SOFT)) d *= WALL_EXIT_DAMPING;
            // Fade the damping in over the first degree and ignore velocity below the noise
            // floor: a knob resting on a detent at the wall sits right on this edge, and
            // damping that switches with the sign of noisy velocity keeps it buzzing.
            d *= clampf(fabsf(pen) / WALL_DAMP_RAMP, 0, 1);
            float wv = velocity > DAMP_DEADBAND ? velocity - DAMP_DEADBAND : (velocity < -DAMP_DEADBAND ? velocity + DAMP_DEADBAND : 0);
            torque -= d * wv;
        }
    }
    if (bounded && theta > h.min_angle + IMPACT_REARM && theta < h.max_angle - IMPACT_REARM) wall_armed_ = true;
    wall_ = wall;

    // Velocity dependent terms.
    // Dry friction as a bristle: a spring to an anchor that is dragged along once the
    // spring force reaches the friction level. It depends on position only, so sensor
    // noise in the velocity cannot make it tremble (a sign(velocity) model does).
    // A loose gear has it only where the teeth touch. Leaving them the bristle is slack after `reach`.
    const float kf = g_[G_MAX_SLOPE] * guard_scale_;
    const float reach = h.coulomb / kf;
    const bool apart = loose && gap > fmaxf(reach, BACKLASH_RAMP);
    if (h.coulomb > 0 && !apart) {
        float d = theta - friction_anchor_;
        if (d > reach) { friction_anchor_ = theta - reach; d = reach; }
        else if (d < -reach) { friction_anchor_ = theta + reach; d = -reach; }
        else stiffness += kf;  // sticking: the bristle is a spring like any other
        torque -= kf * d;
    } else {
        friction_anchor_ = theta;
    }
    // The stabilizing damping needs the fastest velocity available; the feel terms use a
    // smoother copy so that sensor noise is not turned into a gritty torque.
    feel_velocity_ += (velocity - feel_velocity_) * (dt / (FEEL_TF + dt));
    // Soft threshold: below the sensor noise floor the damping would only add hiss, and
    // friction already stops oscillations that small.
    float dv = velocity > DAMP_DEADBAND ? velocity - DAMP_DEADBAND : (velocity < -DAMP_DEADBAND ? velocity + DAMP_DEADBAND : 0);
    torque -= stiffness * g_[G_DELAY_COMP] * dv;
    if (!apart) torque -= h.viscous * feel_velocity_;
    // Friction assist: give back part of the rotor's own drag in the way the knob turns.
    // It fades in above the velocity noise, so a knob at rest is left alone, and it is
    // never all of it, so a knob let go still comes to a stop by itself.
    // Starting from rest the speed says nothing yet: a knob moved ASSIST_START from where
    // it rested is being turned, and gets the assist at once, for a moment after each
    // step on (so a slow turn is light all along) and not after it turns back.
    if (h.assist > 0 && fly_w_ == 0 && h.drive_speed == 0 && wall == 0) {
        float d = theta - assist_anchor_;
        if (d > ASSIST_START || d < -ASSIST_START) {
            assist_dir_ = d > 0 ? 1.0f : -1.0f;
            assist_anchor_ = theta - assist_dir_ * ASSIST_START;
            assist_hold_ = ASSIST_START_HOLD;
        } else if (d * assist_dir_ < 0) {
            assist_hold_ = 0;
        } else {
            assist_hold_ = fmaxf(0, assist_hold_ - dt);
        }
        float a = fminf(h.assist, ASSIST_MAX);
        float v = feel_velocity_, av = fabsf(v);
        float sv = clampf((av - DAMP_DEADBAND) / ASSIST_V0, 0, 1);
        float ss = assist_hold_ / ASSIST_START_HOLD;
        if (sv >= ss) torque += (v > 0 ? 1 : -1) * sv * a * rotorDrag(av);
        else torque += assist_dir_ * ss * a * rotorDrag(0);
    } else {
        assist_anchor_ = theta;
        assist_hold_ = 0;
    }
    // Free-wheel. While the hand turns the knob faster than the wheel, the wheel just takes
    // that speed (no torque, so a flick feels light). Otherwise the wheel runs down on its
    // own and pulls the knob along. If the knob falls well behind (a hand holds it, or a
    // wall), the wheel lets go at once instead of fighting.
    if (h.fly_engage > 0 && h.fly_coupling > 0 && wall == 0) {
        float v = feel_velocity_;
        // Only a hand makes the knob clearly faster than the wheel: the motor's own push
        // stops short of that (see FLY_AHEAD), so the wheel cannot wind itself up.
        if (wall_cooldown_ > 0) wall_cooldown_ -= dt;  // the rebound off an end must not start the wheel
        if (wall_cooldown_ <= 0 && fabsf(v) > fabsf(fly_w_) + (fly_w_ != 0 ? FLY_RELATCH : 0) && fabsf(v) > h.fly_engage && (fly_w_ == 0 || v * fly_w_ > 0)) {
            fly_w_ = clampf(v, -FLY_MAX_SPEED, FLY_MAX_SPEED);
            fly_lag_ = 0;
            fly_land_ = 0;
        } else if (fly_w_ != 0) {
            float dir = fly_w_ > 0 ? 1.0f : -1.0f;
            fly_w_ -= (h.fly_decay * fly_w_ + dir * FLY_COAST_FRICTION) * dt;
            float lag = (fly_w_ - v) * dir;  // how far the knob is behind the wheel
            // The wheel has no weight of its own: when something slows the knob, the wheel
            // slows with it at once. So the motor only ever cancels the rotor's friction
            // (plus a small pull), and a finger laid on the knob stops it the way it stops
            // a light wheel on a good bearing: no fight, no knock when the wheel lets go.
            // Up to `reach` behind, the wheel keeps its own speed (friction that varies around
            // the turn must not eat it); the pull is capped well before that.
            float reach = FLY_REACH + FLY_REACH_PER_SPEED * fabsf(fly_w_);
            bool held = lag > reach;
            if (held) {
                fly_w_ = v + dir * reach;
                lag = reach;
            }
            // Run down to the stop speed, the wheel does not stop there but crawls on to the
            // next detent and stops on it: the detents come back with the knob already in
            // the bottom of one. A hand that holds it stops it where it is.
            if (fly_w_ * dir < FLY_STOP_SPEED && h.period > 0 && !held && fly_land_ < FLY_LAND_MAX) {
                if (fly_land_ == 0) fly_land_target_ = dir > 0 ? ceilf(tv / h.period + 0.05f) : floorf(tv / h.period - 0.05f);
                fly_land_ += dt;
                float left = (fly_land_target_ * h.period - tv) * dir;
                if (left <= FLY_LAND_THERE) fly_land_ = FLY_LAND_MAX;  // there
                else fly_w_ = dir * clampf(FLY_LAND_RATE * left, FLY_LAND_MIN_SPEED, FLY_STOP_SPEED);
            }
            if (fly_land_ >= FLY_LAND_MAX || (fly_land_ == 0 && fly_w_ * dir < FLY_STOP_SPEED)) {
                fly_w_ = 0;
                fly_lag_ = 0;
                fly_land_ = 0;
            } else {
                // fly_lag_ learns what the friction guess misses (slowly: a finger is not friction).
                fly_lag_ = clampf(fly_lag_ + FLY_LEARN * h.fly_coupling * lag * dt, -FLY_LEARN_MAX, FLY_LEARN_MAX);
                float w = fabsf(fly_w_);
                // With detents to land on it cancels the friction down to the end: a knob that
                // stopped short would be pulled into the nearest one with a jolt.
                float ff = (FLY_DRAG_SHARE * rotorDrag(w) + fly_lag_) * (h.period > 0 ? 1 : clampf((w - FLY_STOP_SPEED) / FLY_FADE_IN, 0, 1));
                ff *= clampf(1 + lag / FLY_AHEAD, 0, 1);  // knob ahead of the wheel: stop pushing
                // No braking when the knob is ahead: that is a hand adding speed, and it should feel free.
                torque += dir * (ff + clampf(h.fly_coupling * lag, 0, FLY_PULL));
            }
        }
        // A spinning wheel that runs towards an end slows down ahead of it, like a list
        // that eases to its last item, and arrives at walking pace: the end then only has
        // a small overshoot to bring back.
        if (bounded && fly_w_ != 0) {
            float dir = fly_w_ > 0 ? 1.0f : -1.0f;
            float dist = dir > 0 ? h.max_angle - theta : theta - h.min_angle;
            float vmax = sqrtf(2 * FLY_END_DECEL * fmaxf(dist, 0)) + FLY_END_SPEED;
            if (fly_w_ * dir > vmax) fly_w_ = dir * vmax;
            float over = v * dir - vmax;
            if (over > 0) torque -= dir * clampf(FLY_END_BRAKE * over, 0, FLY_END_BRAKE_MAX);
        }
    } else {
        fly_w_ = 0;  // a wall stops the wheel dead
        if (wall != 0) wall_cooldown_ = FLY_WALL_COOLDOWN;
        fly_lag_ = 0;
        fly_land_ = 0;
    }
    // Pressing down on the knob works like a finger on a spinning wheel: it brakes.
    float brake = clampf((press_ - PRESS_BRAKE_START) / (1 - PRESS_BRAKE_START), 0, 1);

    // Drive (turntable).
    // Not into an end, but out of one: or a knob left leaning on it would stay there.
    if (h.drive_speed != 0 && h.drive_torque > 0 && h.drive_speed * wall <= 0) {
        float k = h.fly_coupling > 0 ? h.fly_coupling : 0.05f;
        float target = clampf(h.drive_speed, -FLY_MAX_SPEED, FLY_MAX_SPEED);
        float dir = target > 0 ? 1.0f : -1.0f;
        // Driven towards an end, it slows down and arrives standing: a drive that kept
        // pushing would fight the wall and tremble on its edge.
        if (bounded) {
            float dist = dir > 0 ? h.max_angle - theta : theta - h.min_angle;
            // Close to the end the speed falls in proportion to the distance (a square
            // root there is infinitely steep, and the loop hunts around it).
            float d = fmaxf(dist + DRIVE_END_MARGIN, 0);
            float vmax = fminf(sqrtf(2 * DRIVE_END_DECEL * d), DRIVE_END_GAIN * d);
            if (fabsf(target) > vmax) {
                target = dir * vmax;
                if (vmax == 0) drive_i_ = 0;
            }
        }
        // The rotor's own drag is cancelled in whichever way the knob is moving, also when
        // a hand scratches it backwards, so the hand feels the clutch torque and little
        // else. At a standstill the cancelling points towards the target, or a weak
        // clutch could not break the platter loose again.
        float s = clampf((feel_velocity_ * dir + DRIVE_V0) / DRIVE_V0, -1, 1) * dir * clampf(fabsf(target) / DRIVE_V0, 0, 1);
        torque += DRIVE_DRAG_SHARE * rotorDrag(fabsf(feel_velocity_)) * s * (1 - brake);
        // The speed loop works inside the clutch torque plus a small trim for what the
        // drag model misses: that is all a hand has to overcome to hold or reverse it.
        float limit = (fminf(h.drive_torque, DRIVE_MAX_TORQUE) + DRIVE_TRIM * rotorDrag(fabsf(target))) * (1 - brake);
        float err = target - feel_velocity_;
        drive_i_ = clampf(drive_i_ + DRIVE_KI * k * err * dt, -limit, limit);
        torque += clampf(k * err + drive_i_, -limit, limit);
    } else {
        drive_i_ = 0;
    }
    if (brake > 0 && (h.fly_engage > 0 || h.drive_speed != 0)) {
        fly_w_ = 0;
        torque -= PRESS_BRAKE * brake * feel_velocity_;
    }
    float a = (feel_velocity_ - last_velocity_) / dt;
    last_velocity_ = feel_velocity_;
    accel_ += (a - accel_) * (dt / (ACCEL_TF + dt));
    // Virtual inertia. A torque against the measured acceleration rang as soon as the mass
    // was a few times the rotor's: the acceleration comes from a filtered velocity, too late,
    // and the knob shook at 30 Hz both while spinning and when left alone. Instead a virtual
    // wheel turns alongside the knob, tied to it by a spring and a damper no stiffer than a
    // detent. Slow motions carry the whole wheel (the same feel as before); fast ones only
    // meet the tie, which is stable for any mass. A wall stops the wheel dead.
    if (h.inertia > 0 && wall == 0) {
        const float J = h.inertia;
        if (!mass_on_) {
            mass_x_ = raw_angle;
            mass_w_ = feel_velocity_;
            mass_on_ = true;
        }
        float k = g_[G_MAX_SLOPE] * MASS_STIFFNESS * guard_scale_;
        float b = clampf(k * g_[G_DELAY_COMP], MASS_DAMPING, WALL_DAMP_MAX);
        // The wheel's own drag relative to the knob: it settles on the tie without the knob
        // having to carry more damping than is stable, and is nothing while they turn together.
        float c = fmaxf(0.0f, 2 * MASS_ZETA * sqrtf(k * J) - b);
        // Implicit step, stable however light the wheel.
        float w = (J * mass_w_ + dt * (k * (raw_angle - mass_x_) + (b + c) * velocity)) / (J + dt * (b + c) + dt * dt * k);
        // Across the tie the knob feels the same soft threshold as the other damping, so the
        // velocity noise of a knob at rest is not turned into hiss.
        float rel = velocity - w;
        rel = rel > DAMP_DEADBAND ? rel - DAMP_DEADBAND : (rel < -DAMP_DEADBAND ? rel + DAMP_DEADBAND : 0);
        float f = k * (raw_angle - mass_x_ - dt * w) + b * rel;
        if (fabsf(f) > MASS_MAX_TORQUE) {
            f = clampf(f, -MASS_MAX_TORQUE, MASS_MAX_TORQUE);
            w = (J * mass_w_ + dt * (f + c * velocity)) / (J + dt * c);
        }
        mass_w_ = w;
        mass_x_ += dt * w;
        // The tie slips rather than winding up: stretched any further than it can pull,
        // it would later drag the knob all the way back.
        float reach = MASS_MAX_TORQUE / k, d = raw_angle - mass_x_;
        if (d > reach) mass_x_ = raw_angle - reach;
        else if (d < -reach) mass_x_ = raw_angle + reach;
        torque -= f;
    } else {
        mass_on_ = false;
        // A lighter knob (negative inertia) still works from the acceleration; it only takes away.
        if (h.inertia < 0) torque -= clampf(h.inertia * accel_, -0.5f, 0.5f);
    }

    // Buzz.
    if (h.buzz_amp > 0 && h.buzz_hz > 0) {
        buzz_phase_ += clampf(h.buzz_hz, 5, 400) * dt;
        buzz_phase_ -= floorf(buzz_phase_);
        float amp = fminf(h.buzz_amp, 0.5f);
        if (h.flags & PF_BUZZ_MOVING) amp *= fminf(1.0f, fabsf(feel_velocity_) / BUZZ_FULL_SPEED);
        torque += amp * sinf(6.2831853f * buzz_phase_);
    }

    // Host force: what the host adds on top of the feel. It has to be renewed, so a host
    // that hangs or a cable that is pulled does not leave the knob pushing.
    force_time_ -= dt;
    if (force_time_ <= 0) force_target_ = 0;
    force_ += (force_target_ - force_) * fminf(1.0f, dt / FORCE_TF);
    torque += force_;

    // Angle triggers: pulses the host has placed on the dial. Each keeps the cell it is
    // in with a little hysteresis, so resting on a trigger does not chatter.
    for (uint8_t i = 0; i < trigger_count_; i++) {
        const Trigger& t = triggers_[i];
        float period = t.period > 0 ? t.period : 1e6f;
        float x = theta - t.angle;
        if (trigger_init_) {
            trigger_k_[i] = (int32_t)floorf(x / period);
            continue;
        }
        int32_t up = (int32_t)floorf((x - TRIGGER_HYST) / period), down = (int32_t)floorf((x + TRIGGER_HYST) / period);
        int dir = up > trigger_k_[i] ? 1 : (down < trigger_k_[i] ? -1 : 0);
        if (dir == 0) continue;
        trigger_k_[i] = dir > 0 ? up : down;
        if ((dir > 0 && (t.flags & TF_CCW_ONLY)) || (dir < 0 && (t.flags & TF_CW_ONLY))) continue;
        float amp = clampf(t.amplitude, -1, 1);
        if (t.flags & TF_AGAINST) amp = -dir * fabsf(amp);
        pulse(amp, t.duration_ms, !(t.flags & TF_ONE_SIDED));
        trigger_byte_ = (uint8_t)((i << 4) | ((trigger_byte_ + 1) & 0x0F));
    }
    trigger_init_ = false;

    // Transient pulse.
    {
        float sum = 0;
        for (Pulse& p : pulses_) {
            if (p.t >= p.total) continue;
            bool second = p.biphasic && p.t >= p.total * 0.5f;
            sum += second ? -p.amp : p.amp;
            p.t += dt;
        }
        float cap = DD_PULSE_PEAK / fmaxf(g_[G_TORQUE_LIMIT], 0.05f);
        torque += clampf(sum, -cap, cap);
    }

    // Idle correction: at rest slightly off a minimum, move the landscape under the knob
    // so the motor does not push against friction forever.
    idle_ewma_ += (velocity - idle_ewma_) * fminf(1.0f, dt * 1.0f);
    // Reported value: a knob nobody is turning reads perfectly still, and on a detent it
    // reads the exact detent angle. The torque above keeps using the live angle.
    // End latch: a knob that reached an end and bounced back a little (or was left a
    // little short by friction) still reads the end. The latch lets go when the knob is
    // turned away from the end, not by the rebound itself.
    if (bounded && wall != 0) {
        end_latch_ = wall;
        end_rested_ = false;
        end_latch_t_ = 0;
    } else if (end_latch_ != 0) {
        float end = end_latch_ > 0 ? h.max_angle : h.min_angle;
        float range = END_LATCH_RANGE;
        if (h.period > 0 && h.table_len >= 2 && h.strength > 0 && !(h.flags & PF_TABLE_SPAN)) range = fminf(range, 0.4f * h.period);
        if (resting_) end_rested_ = true;
        end_latch_t_ += dt;
        // Let go when the knob is clearly away from the end, when it is still moving well
        // after the rebound would have died, or when it had come to rest and is turned
        // again. The last two are a hand; the rebound itself does none of them.
        bool still_moving = end_latch_t_ > END_LATCH_TIME && !resting_ && fabsf(feel_velocity_) > REST_VELOCITY;
        if (!bounded || fabsf(end - tv) > range || still_moving || (end_rested_ && !resting_)) {
            end_latch_ = 0;
            rest_offset_ = value_angle_ - tv;  // fades out, no jump
            resting_ = false;
            rest_time_ = 0;
        }
    }
    const float end_angle = end_latch_ > 0 ? h.max_angle : h.min_angle;
    const float value_half = 0.5f * fmaxf(0, VALUE_PLAY - h.backlash);
    rest_time_ = fabsf(feel_velocity_) < REST_VELOCITY ? rest_time_ + dt : 0;
    if (!resting_ && rest_time_ > REST_DELAY) {
        resting_ = true;
        rest_tv_ = tv;
        rest_value_ = value_angle_;  // start from what was last reported and ease to the target
        // Nothing to snap to: keep what was reported (it is within the play of the knob),
        // so coming to rest does not change the value.
        rest_target_ = clampf(value_angle_, tv - value_half, tv + value_half);
        rest_ease_ = REST_EASE;
        rest_band_ = REST_BAND;
        if (end_latch_ != 0 && wall == 0) {
            rest_target_ = end_angle;
            rest_band_ = REST_BAND_MAX;
        } else if (h.table_len >= 2 && h.strength > 0 && wall == 0 && !(h.flags & PF_TEXTURE)) {
            // Where the landscape says the knob should be: downhill from where it stopped,
            // the first point where the landscape stops pushing. Without a flat bottom that
            // is the bottom of the valley; with one, the edge where the slope meets it; on
            // the flat itself nothing pushes and the knob stays where it is. Friction leaves
            // the real knob a little short of it, and pushing harder to close the gap would
            // only make it ring, so the value is taken as arrived. Near a detent this holds
            // with a hand on the knob too; further out only where the landscape pushes less
            // than the motor's own friction (a stronger push means a hand is holding it).
            bool near_detent = h.period > 0 && !(h.flags & PF_TABLE_SPAN) && fabsf(tv - index_ * h.period) < REST_SNAP * h.period;
            float x = tv;
            bool ok = false;
            if (near_detent || fabsf(land) < REST_DRAG_MARGIN * rotorDrag(0) + h.coulomb) ok = restPoint(tv, &x);
            // A bottom within a sample of the detent is the detent (a ratchet's torque jumps
            // across it, so its zero falls between two samples).
            if (ok && near_detent && fabsf(x - index_ * h.period) < h.period / h.table_len) x = index_ * h.period;
            if (ok) {
                if (bounded) x = clampf(x, h.min_angle, h.max_angle);
                rest_target_ = x;
                rest_ease_ = REST_EASE + REST_EASE_PER_RAD * fabsf(x - value_angle_);  // further away: glide longer
                rest_band_ = fmaxf(REST_BAND, fminf(0.5f * fabsf(x - tv) + REST_BAND, REST_BAND_MAX));
            }
        }
    }
    if (resting_ && (fabsf(tv - rest_tv_) > rest_band_ || fabsf(feel_velocity_) > 2 * REST_VELOCITY)) {
        resting_ = false;
        rest_time_ = 0;
        rest_offset_ = value_angle_ - tv;  // no jump on release: the difference fades out
    }
    if (resting_) {
        rest_value_ += (rest_target_ - rest_value_) * fminf(1.0f, dt / rest_ease_);
        if (fabsf(rest_target_ - rest_value_) < 1e-5f) rest_value_ = rest_target_;
        value_angle_ = rest_value_;
    } else if (end_latch_ != 0) {
        value_angle_ = end_angle;  // during the rebound
    } else {
        rest_offset_ -= rest_offset_ * fminf(1.0f, dt / REST_BLEND);
        // Turning: the reported angle follows with VALUE_PLAY of play.
        float to = tv + rest_offset_;
        value_angle_ = clampf(value_angle_, to - value_half, to + value_half);
    }
    if (bounded) value_angle_ = clampf(value_angle_, h.min_angle, h.max_angle);
    if (fabsf(idle_ewma_) > IDLE_VELOCITY || fabsf(velocity) > 1.0f) idle_time_ = 0;
    else idle_time_ += dt;
    // At rest, let the friction bristle relax too so no torque is held for nothing.
    if (g_[G_IDLE_CORRECTION] > 0 && idle_time_ > IDLE_DELAY)
        friction_anchor_ += (theta_ - friction_anchor_) * fminf(1.0f, IDLE_RATE * 4 * dt);
    if (g_[G_IDLE_CORRECTION] > 0 && idle_time_ > IDLE_DELAY && wall == 0 && !(h.flags & PF_TEXTURE) && engaged_ && land_slope < 0 && land != 0) {
        float delta = -land / land_slope;  // distance to the equilibrium
        if (fabsf(delta) < IDLE_MAX_SHIFT) {
            float shift = delta * fminf(1.0f, IDLE_RATE * dt);
            origin_ -= shift;
            theta_e_ += shift;
            theta_ += shift;
            friction_anchor_ += shift;
            rest_tv_ += shift;  // the coordinate moved under a resting knob: not a turn
        }
    }

    // Oscillation guard: count velocity reversals; too many in a short window means the
    // loop is ringing, so cut the spring gains and let them recover slowly.
    int dir = velocity > GUARD_VELOCITY ? 1 : (velocity < -GUARD_VELOCITY ? -1 : guard_dir_);
    if (dir != guard_dir_) {
        guard_dir_ = dir;
        guard_count_++;
    }
    guard_t_ += dt;
    if (guard_t_ >= GUARD_WINDOW) {
        if (guard_count_ >= GUARD_REVERSALS) guard_scale_ = fmaxf(0.05f, guard_scale_ * 0.5f);
        guard_t_ = 0;
        guard_count_ = 0;
    }
    guard_scale_ += (1 - guard_scale_) * fminf(1.0f, dt / GUARD_RECOVER_TAU);
    if (guard_scale_ < 0.9f) flags |= SF_RUNAWAY;

    if (fabsf(velocity) > RUNAWAY_VELOCITY) {
        torque = 0;
        flags |= SF_RUNAWAY;
    }
    flags_ = flags;
    // What the hand is doing, without a torque sensor: whatever the motion needs beyond
    // the motor's command and the rotor's own drag must come from the hand. Best while the
    // knob turns steadily (turntable, free-wheel); during fast changes it is only rough.
    {
        float drag = clampf(feel_velocity_ / HAND_V0, -1, 1) * (g_[G_ROTOR_DRAG] + g_[G_ROTOR_DRAG_SPEED] * fabsf(feel_velocity_));
        float est = g_[G_ROTOR_INERTIA] * accel_ - last_out_ + drag;
        if (fabsf(feel_velocity_) < HAND_V0) {
            // At rest static friction can hide up to the rotor drag either way.
            const float hd = g_[G_ROTOR_DRAG];
            est = -last_out_;
            est = est > hd ? est - hd : (est < -hd ? est + hd : 0);
        }
        hand_ += (est - hand_) * (dt / (HAND_TF + dt));
    }
    float out = clampf(torque, -1, 1) * g_[G_TORQUE_LIMIT];
    // Power guard: when the torque opposes the motion, leave room for the back-EMF.
    if (out * velocity < 0) {
        float room = fmaxf(BRAKE_MIN_TORQUE, g_[G_TORQUE_LIMIT] - g_[G_BRAKE_DERATE] * fabsf(velocity));
        out = clampf(out, -room, room);
    }
    // Supply budget (G_SUPPLY_RMS): the mean square of the current the torque asks for,
    // and the output scaled by budget / rms while that is over it (so a steady push
    // settles at the budget exactly).
    {
        float i = out - g_[G_ROTOR_DRAG_SPEED] * velocity;
        supply_ms_ += (i * i - supply_ms_) * fminf(1.0f, dt / SUPPLY_TAU);
        float b = g_[G_SUPPLY_RMS];
        if (b > 0 && supply_ms_ > b * b) {
            out *= b / sqrtf(supply_ms_);
            if (supply_ms_ > 1.2f * b * b) flags_ |= SF_SUPPLY;
        }
    }
    last_out_ = out;
    return out;
}

}  // namespace dd
