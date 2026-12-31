// Host-side tests: c++ -std=c++17 -Ilib/dd_core test/native/test_engine.cpp lib/dd_core/*.cpp
#include <initializer_list>
#include <math.h>
#include <stdio.h>
#include <string.h>

#include <utility>

#include "dd_engine.h"
#include "dd_load.h"
#include "dd_press.h"
using namespace dd;

static int fails = 0;
#define CHECK(c, ...) do { if (!(c)) { fails++; printf("FAIL %s:%d: ", __FILE__, __LINE__); printf(__VA_ARGS__); printf("\n"); } } while (0)

// Rotor model. Torque ratio 1 = KT_MAX Nm.
struct Rotor {
    float J = 1.5e-5f, kt = 0.03f, b = 2e-5f, tc = 8e-4f;  // inertia, max torque, viscous, coulomb
    float th = 0, w = 0;
    // Sensor/actuation lag: the engine sees a filtered velocity and its command is applied one tick late.
    float vf = 0, cmd = 0;
    float step(Engine& e, float ext, float dt) {
        vf += (w - vf) * (dt / (0.005f + dt));
        float applied = cmd;
        cmd = e.update(th, vf, dt);
        float t = applied * kt + ext - b * w;
        float fr = tc * tanhf(w / 0.2f);
        float acc = (t - fr) / J;
        w += acc * dt;
        th += w * dt;
        return applied;
    }
};

static Profile sine(float period, float strength, int n = 64) {
    Profile p;
    memset(&p, 0, sizeof(p));
    p.h.initial_angle = NAN;
    p.h.period = period;
    p.h.strength = strength;
    p.h.table_len = n;
    for (int i = 0; i < n; i++) p.table[i] = (int8_t)lroundf(-127 * sinf(2 * M_PI * i / n));
    return p;
}

static void testMotorLoad() {
    MotorLoad load;
    // Times run over the end of the 32-bit clock: 0.2 output held still, then 10 ms at 0.5, then nothing.
    uint32_t t0 = 0xFFFFF000u;
    for (int i = 0; i < 160; i++) load.add(i < 80 ? 0.2f : i < 120 ? -0.5f : 0, 0, t0 + i * 250);
    CHECK(fabsf(load.mean(t0 + 80 * 250, t0 + 100 * 250) - 0.25f) < 0.02f, "load while on %f", load.mean(t0 + 80 * 250, t0 + 100 * 250));
    CHECK(load.mean(t0 + 130 * 250, t0 + 150 * 250) == 0, "load after");
    CHECK(load.mean(t0, t0 + 1000) == 0, "too old: nothing known");
}

// A finger in straight lines through {ms, press}, read every 6 ms as on the knob: d, u and a for what is told.
static void checkPress(const char* what, std::initializer_list<std::pair<int, float>> points, const char* expected) {
    PressDetector d(2);
    char out[16] = "";
    float from = 0;
    for (auto [ms, to] : points) {
        for (int t = 6; t <= ms; t += 6) {
            PressDetector::Event e = d.update(from + (to - from) * t / ms, 0.7f, false, 0.006f);
            if (e != PressDetector::NONE && strlen(out) < 15) strncat(out, e == PressDetector::DOWN ? "d" : e == PressDetector::UP ? "u" : "a", 1);
        }
        from = to;
    }
    CHECK(!strcmp(out, expected), "press, %s: %s", what, out);
}

static void testPress() {
    checkPress("one", {{48, 1.2f}, {300, 1.2f}, {48, 0}, {60, 0}}, "du");
    checkPress("taps that do not come up", {{42, 1.2f}, {60, 0.55f}, {60, 1.2f}, {60, 0.55f}, {60, 1.2f}, {60, 0}, {60, 0}}, "daau");
    checkPress("a heavy hand", {{42, 4}, {60, 2}, {60, 4}, {60, 0}, {60, 0}}, "dau");
    checkPress("settling", {{30, 2}, {78, 1.1f}, {1500, 1.1f}, {798, 0.8f}, {798, 1.6f}, {60, 0}, {60, 0}}, "du");
}

static void testTwistGuard() {
    TwistGuard g;
    for (int i = 0; i < 40; i++) g.update(0.18f, 0, 0.006f);  // a strong detent held against
    CHECK(0.7f * g.factor > 1.3f, "guard while twisting %f", g.factor);
    for (int i = 0; i < 170; i++) g.update(0, 0, 0.006f);
    CHECK(g.factor < 1.05f, "guard a second later %f", g.factor);
    float most = 1;
    for (int i = 0; i < 20; i++) {  // a click, caught in one reading at its strongest
        g.update(i == 3 ? 0.2f : 0, 0, 0.006f);
        most = fmaxf(most, g.factor);
    }
    CHECK(most < 1.3f, "guard on a click %f", most);
}

// Build with -DDD_PULSE_PEAK=0.25f as well (the v0.1 board): the click is capped after torque_limit.
#ifndef DD_PULSE_PEAK
#define DD_PULSE_PEAK 1.0f
#endif
static void testPulsePeak() {
    Engine e;
    e.setGlobal(G_IDLE_CORRECTION, 0);
    e.setGlobal(G_SUPPLY_RMS, 0);
    e.setGlobal(G_TORQUE_LIMIT, 0.5f);
    Profile p = sine(0.5f, 0);
    p.h.initial_angle = 0;
    e.setProfile(p, 0);
    e.update(0, 0, 0.001f);
    e.pulse(0.9f, 4, true);  // the shot of Shutter
    float hi = 0, lo = 0;
    for (int i = 0; i < 6; i++) {
        float t = e.update(0, 0, 0.001f);
        hi = fmaxf(hi, t);
        lo = fminf(lo, t);
    }
    float want = fminf(0.45f, DD_PULSE_PEAK);
    CHECK(fabsf(hi - want) < 1e-3f && fabsf(lo + want) < 1e-3f, "click peak %g %g, want +-%g", hi, lo, want);
}

int main() {
    testPulsePeak();
    testMotorLoad();
    testTwistGuard();
    testPress();
    // --- protocol
    CHECK(crc16((const uint8_t*)"123456789", 9) == 0x29B1, "crc16");
    {
        uint8_t src[600], enc[700], dec[700];
        for (int i = 0; i < 600; i++) src[i] = (i % 7 == 0) ? 0 : (uint8_t)(i * 31 + 1);
        for (size_t len : {(size_t)0, (size_t)1, (size_t)2, (size_t)253, (size_t)254, (size_t)255, (size_t)300}) {
            for (int z = 0; z < 2; z++) {
                if (z) for (int i = 0; i < 600; i++) src[i] = (uint8_t)(1 + i % 255);  // no zeros
                size_t n = cobsEncode(src, len, enc);
                bool nz = true;
                for (size_t i = 0; i < n; i++) nz &= enc[i] != 0;
                size_t d = cobsDecode(enc, n, dec);
                CHECK(nz && d == len && !memcmp(src, dec, len), "cobs len %zu z %d (n %zu d %zu)", len, z, n, d);
            }
        }
        Profile p = sine(0.2f, 1);
        uint8_t pay[sizeof(ProfileHeader) + 64], frame[500];
        memcpy(pay, &p.h, sizeof(ProfileHeader));
        memcpy(pay + sizeof(ProfileHeader), p.table, 64);
        size_t n = buildFrame(MSG_SET_PROFILE, pay, sizeof(pay), frame);
        FrameReader r;
        int got = 0;
        for (size_t i = 0; i < n; i++) if (r.feed(frame[i])) got++;
        CHECK(got == 1 && r.type() == MSG_SET_PROFILE && r.size() == sizeof(pay) && !memcmp(r.payload(), pay, sizeof(pay)), "frame round trip");
        frame[5] ^= 0x10;
        got = 0;
        for (size_t i = 0; i < n; i++) if (r.feed(frame[i])) got++;
        CHECK(got == 0, "corrupt frame rejected");
    }

    const float dt = 0.001f;
    // --- detent pull and settle, several pitches
    for (float deg : {2.0f, 5.0f, 10.0f, 30.0f, 60.0f}) {
        Engine e;
        float period = deg * M_PI / 180;
        Profile p = sine(period, 1);
        CHECK(e.setProfile(p, 0), "set");
        Rotor r;
        r.th = period * 0.3f;  // released off-center
        float maxabs = 0, late = 0;
        for (int i = 0; i < 3000; i++) {
            r.step(e, 0, dt);
            if (i > 2000) late = fmaxf(late, fabsf(r.w));
            maxabs = fmaxf(maxabs, fabsf(r.th));
        }
        CHECK(fabsf(e.angle()) < period * 0.15f, "pitch %g deg settles near 0: %g", deg, e.angle() / period);
        CHECK(late < 0.5f, "pitch %g deg quiet at the end: w=%g", deg, late);
        CHECK(maxabs < period * 0.5f, "pitch %g deg stays in its detent: %g", deg, maxabs / period);
    }
    // --- turning through detents: index counts, clicks fire
    {
        Engine e;
        Profile p = sine(0.2f, 0.6f);
        p.h.click_amp = 0.3f;
        p.h.click_ms = 4;
        e.setProfile(p, 1.0f);  // arbitrary raw offset
        Rotor r;
        r.th = 1.0f;
        p.h.viscous = 0.01f;
        e.setProfile(p, 1.0f);
        // The push has to beat the detents' peak: about 0.006 N m here since the stiffness cap
        // trims only their steep middle (it used to scale the whole table down to a third).
        for (int i = 0; i < 4000; i++) r.step(e, i < 800 ? 0.01f : 0, dt);
        CHECK(e.index() > 3, "index advanced: %d", e.index());
        CHECK(fabsf(e.angle() - e.index() * 0.2f) < 0.04f, "rests on a detent: %g vs %d", e.angle(), e.index());
    }
    // --- hard walls
    {
        Engine e;
        Profile p = sine(0.1f, 0.3f);
        p.h.flags = PF_BOUNDED;
        p.h.min_angle = 0;
        p.h.max_angle = 1.0f;
        p.h.end_stiffness = 6;
        p.h.end_damping = 0.05f;
        p.h.end_impact = 0.05f;
        p.h.initial_angle = 0.5f;
        e.setProfile(p, 3.0f);
        Rotor r;
        r.th = 3.0f;
        float peak = 0;
        bool at_max = false;
        for (int i = 0; i < 3000; i++) {
            r.step(e, i < 2000 ? 0.008f : 0, dt);
            peak = fmaxf(peak, e.rawAngle());
            at_max |= e.flags() & SF_AT_MAX;
            CHECK(e.angle() <= 1.0f + 1e-5f, "value clamped");
        }
        CHECK(at_max && peak > 1.0f && peak < 1.7f, "wall holds: peak %g", peak);
        CHECK(e.rawAngle() < 1.01f && e.rawAngle() > 0.75f, "pushed back out of the wall: %g", e.rawAngle());
    }
    // --- slip clutch
    {
        Engine e;
        Profile p = sine(0.1f, 0);
        p.h.flags = PF_BOUNDED;
        p.h.max_angle = 1.0f;
        p.h.end_stiffness = 2;
        p.h.clutch_angle = 0.2f;
        p.h.initial_angle = 1.0f;
        e.setProfile(p, 0);
        for (int i = 0; i < 100; i++) e.update(i * 0.01f, 1, dt);  // forced 1 rad past
        CHECK(fabsf(e.rawAngle() - 1.2f) < 1e-4f, "clutch caps penetration: %g", e.rawAngle());
        // Turned away by a hand: after the rebound time the value follows again.
        float th = 0.99f - 0.21f;
        for (int i = 0; i < 600; i++) { th -= 1.0f * dt; e.update(th, -1, dt); }
        CHECK(e.angle() < 0.9f, "leaving the wall the value follows: %g", e.angle());
        // A small rebound that comes to rest still reads the end.
        Engine e2;
        e2.setProfile(p, 0);
        for (int i = 0; i < 100; i++) e2.update(i * 0.0105f, 1, dt);   // into the wall
        float back = 0.97f + 0.2f;  // clutch slipped by about 0.2: rest 0.03 inside the end
        for (int i = 0; i < 1500; i++) e2.update(back, 0, dt);
        CHECK(fabsf(e2.angle() - 1.0f) < 1e-5f, "a knob resting just inside the end it touched reads the end: %g (raw %g)", e2.angle(), e2.rawAngle());
    }
    // --- host force and angle triggers
    {
        Engine e;
        Profile p = sine(0.1f, 0);
        p.h.strength = 0;
        e.setProfile(p, 0);
        e.setForce(0.2f, 50);
        float out = 0;
        for (int i = 0; i < 40; i++) out = e.update(0, 0, dt);
        CHECK(fabsf(out - 0.2f * 0.5f) < 0.02f, "host force is added: %g", out);
        for (int i = 0; i < 200; i++) out = e.update(0, 0, dt);
        CHECK(fabsf(out) < 0.005f, "host force times out: %g", out);
        e.setForce(5, 50);
        for (int i = 0; i < 40; i++) out = e.update(0, 0, dt);
        CHECK(out < MAX_HOST_FORCE * 0.5f + 0.01f, "host force is limited: %g", out);
        e.setForce(0, 50);
        for (int i = 0; i < 100; i++) e.update(0, 0, dt);

        Trigger tr[2] = {{0.5f, 0, 0.3f, 4, TF_AGAINST | TF_ONE_SIDED, 0}, {0, 0.2f, 0.2f, 4, TF_CW_ONLY, 0}};
        e.setTriggers(tr, 2);
        e.update(0.05f, 0, dt);
        int fired = 0;
        uint8_t last = e.triggers();
        float th = 0.05f, peak = 0;
        for (int i = 0; i < 1000; i++) {  // 0.05 -> 1.05 at 1 rad/s: crosses 0.2..1.0 (5) and 0.5 (1)
            th += 1.0f * dt;
            float o = e.update(th, 1, dt);
            if (fabsf(th - 0.5f) < 0.006f) peak = fminf(peak, o);
            if (e.triggers() != last) { fired++; last = e.triggers(); }
        }
        CHECK(fired == 6, "triggers fire once per crossing: %d", fired);
        CHECK(peak < -0.1f, "the bump at 0.5 opposes the motion: %g", peak);
        fired = 0;
        for (int i = 0; i < 1000; i++) {  // back: only the single one fires
            th -= 1.0f * dt;
            e.update(th, -1, dt);
            if (e.triggers() != last) { fired++; last = e.triggers(); }
        }
        CHECK(fired == 1, "direction filter: %d", fired);
        fired = 0;
        for (int i = 0; i < 2000; i++) {  // resting on a trigger with sensor noise
            e.update(0.2f + ((i * 7919) % 13 - 6) * 0.0004f, 0, dt);
            if (e.triggers() != last) { fired++; last = e.triggers(); }
        }
        CHECK(fired <= 1, "no chatter at rest on a trigger: %d", fired);
    }
    // --- backlash
    {
        Engine e;
        Profile p = sine(0.1f, 0);
        p.h.backlash = 0.1f;
        e.setProfile(p, 0);
        e.update(0.2f, 0, dt);
        float a = e.angle();
        e.update(0.15f, 0, dt);
        CHECK(fabsf(a - 0.15f) < 1e-5f && fabsf(e.angle() - a) < 1e-6f, "play absorbs reversal: %g %g", a, e.angle());
    }
    // --- backlash lets go inside the play (sine, 0.5 rad period, 0.2 rad play)
    {
        Engine e, bare;
        e.setGlobal(G_IDLE_CORRECTION, 0);
        bare.setGlobal(G_IDLE_CORRECTION, 0);
        Profile p = sine(0.5f, 0.5f);
        p.h.initial_angle = 0;
        bare.setProfile(p, 0);
        p.h.backlash = 0.2f;
        e.setProfile(p, 0);
        float t = 0;
        for (int i = 0; i <= 250; i++) t = e.update(i * 0.001f, 0, 0.001f);
        float contact = bare.update(0.15f, 0, 0.001f);
        CHECK(fabsf(t - contact) < 0.01f && t < -0.1f, "backlash in contact: %g vs %g", t, contact);
        float prev = t, step = 0, mid = 1;
        for (int i = 500; i >= 0; i--) {
            float a = i * 0.0005f;
            float x = e.update(a, 0, 0.001f);
            step = fmaxf(step, fabsf(x - prev));
            prev = x;
            if (i == 300) mid = x;
        }
        CHECK(fabsf(mid) < 1e-6f, "backlash lets go inside the play: %g", mid);
        CHECK(step < 0.01f, "backlash takes hold without a jump: %g", step);
    }
    // --- drive: left just inside the far end it still pulls out of it, and not into the near one
    {
        Engine e;
        e.setGlobal(G_IDLE_CORRECTION, 0);
        Profile p = sine(0, 0);
        p.h.initial_angle = 0;
        p.h.flags |= PF_BOUNDED;
        p.h.min_angle = 0;
        p.h.max_angle = 5;
        p.h.end_stiffness = 5;
        p.h.drive_speed = -5;
        p.h.drive_torque = 0.1f;
        p.h.fly_coupling = 0.1f;
        e.setProfile(p, 0);
        for (int i = 0; i <= 5000; i++) e.update(i * 0.001f, 1, 0.001f);
        float t = 0;
        for (int i = 0; i < 300; i++) t = e.update(5.0005f, 0, 0.001f);
        CHECK(t < -0.08f, "the drive pulls out of the far end: %.3f", t);
    }
    // --- a profile that comes while the knob is pushed past a stop both have: the angle stays
    {
        static Engine e;
        Profile p = {};
        p.h.initial_angle = 0;
        p.h.flags |= PF_BOUNDED;
        p.h.min_angle = -2;
        p.h.max_angle = 0;
        p.h.end_stiffness = 5;
        e.setProfile(p, 0);
        for (int i = 0; i <= 2300; i++) e.update(-i * 0.001f, -1, 0.001f);
        p.h.initial_angle = NAN;
        p.h.strength = 0.1f;
        e.setProfile(p, -2.3f);
        e.update(-1.5f, 0, 0.001f);
        CHECK(fabsf(e.angle() + 1.5f) < 0.01f, "a swap past the stop keeps the angle: %.3f", e.angle());
    }
    // --- loose gear: turned back and forth it is free between the teeth and knocks once at each turn
    {
        Engine e;
        e.setGlobal(G_IDLE_CORRECTION, 0);
        Profile p = sine(0, 0);
        p.h.initial_angle = 0;
        p.h.backlash = 0.24f;
        p.h.coulomb = 0.06f;
        p.h.end_impact = 0.6f;
        e.setProfile(p, 0);
        int free_ms = 0, knocks = 0;
        float prev = 0;
        for (int i = 0; i < 2000; i++) {
            bool on = i % 1000 < 500;
            float t = e.update((on ? i % 1000 : 1000 - i % 1000) * 0.001f, on ? 1 : -1, 0.001f);
            if (fabsf(t) < 0.005f) free_ms++;
            if (fabsf(t) > fabsf(prev) + 0.15f) knocks++;
            prev = t;
        }
        CHECK(free_ms > 600 && free_ms < 1000, "loose gear is free between the teeth: %d of 2000", free_ms);
        CHECK(knocks == 4, "loose gear knocks once at each turn: %d", knocks);
    }
    // --- jog: one to one when slow, much more when fast
    {
        Engine e;
        e.setGlobal(G_IDLE_CORRECTION, 0);
        Profile p = sine(6.2831853f / 36, 0.3f);
        p.h.initial_angle = 0;
        p.h.jog_gain = 10;
        p.h.jog_speed = 4;
        e.setProfile(p, 0);
        float raw = 0;
        for (int i = 0; i < 2000; i++) e.update(raw += 0.5f * 0.001f, 0.5f, 0.001f);
        CHECK(fabsf(e.rawAngle() - 1.0f) < 0.05f, "jog slow is one to one: %g", e.rawAngle());
        float before = e.rawAngle();
        for (int i = 0; i < 500; i++) e.update(raw += 12 * 0.001f, 12, 0.001f);
        CHECK(e.rawAngle() - before > 36 && e.rawAngle() - before < 60, "jog fast covers more: %g", e.rawAngle() - before);
    }
    // --- speed curve: full detents when slow, none when fast
    {
        Profile p = sine(6.2831853f / 36, 0.3f);
        p.h.initial_angle = 0;
        p.h.fade_curve_speed = FADE_CURVE_POINTS - 1;  // a point every rad/s
        memset(p.h.fade_curve, 0, FADE_CURVE_POINTS);
        p.h.fade_curve[0] = p.h.fade_curve[1] = 255;  // 1 up to 1 rad/s, 0 from 2 rad/s
        auto peakAt = [](const Profile& q, float v) {
            Engine e;
            e.setGlobal(G_IDLE_CORRECTION, 0);
            e.setProfile(q, 0);
            float raw = 0, peak = 0;
            for (int i = 0; i < 3000; i++) {
                float t = e.update(raw += v * 0.001f, v, 0.001f);
                if (i > 1000) peak = fmaxf(peak, fabsf(t));
            }
            return peak;
        };
        Profile plain = p;
        plain.h.fade_curve_speed = 0;
        float base = peakAt(plain, 0.5f), slow = peakAt(p, 0.5f), fast = peakAt(p, 5);
        CHECK(slow > 0.9f * base, "speed curve keeps the detents when slow: %g of %g", slow, base);
        CHECK(fast < 0.1f * peakAt(plain, 5), "speed curve takes the detents away when fast: %g", fast);
        Profile bad = p;
        bad.h.fade_curve_speed = -1;
        Engine e;
        CHECK(!e.setProfile(bad, 0), "negative speed curve is rejected");
    }
    // --- friction assist
    {
        Engine e;
        e.setGlobal(G_IDLE_CORRECTION, 0);
        Profile p;
        memset(&p, 0, sizeof(p));
        p.h.initial_angle = 0;
        p.h.assist = 0.75f;
        e.setProfile(p, 0);
        float t = 0;
        for (int i = 0; i < 100; i++) t = e.update(i * 0.003f, 3, 0.001f);
        float want = 0.75f * e.rotorDrag(3) * e.global(G_TORQUE_LIMIT);
        CHECK(fabsf(t - want) < 0.002f, "assist pushes along: %g vs %g", t, want);
        // Let go: the assist from rest lets go 0.15 s after the knob last moved on.
        for (int i = 0; i < 200; i++) t = e.update(0.3f, 0.2f, 0.001f);
        CHECK(t == 0, "assist leaves a knob at rest alone: %g", t);
        // Moved 0.4 deg from rest, slower than any speed shows: the assist is on.
        float a = 0.3f, sum = 0;
        for (int i = 0; i < 500; i++) {
            t = e.update(a += 0.1f * 0.001f, 0.1f, 0.001f);
            if (i > 100) sum += t;
        }
        float still = 0.75f * e.rotorDrag(0) * e.global(G_TORQUE_LIMIT);
        CHECK(sum / 399 > 0.8f * still, "assist from rest on a slow turn: %g vs %g", sum / 399, still);
    }
    // --- heavy virtual inertia: spun and let go, then left alone, it does not shake
    // (a torque against the measured acceleration rang at about 30 Hz, 2026-12-09)
    for (float inertia : {0.005f, 0.05f, 0.5f}) {
        Engine e;
        Profile p;
        memset(&p, 0, sizeof(p));
        p.h.initial_angle = NAN;
        p.h.inertia = inertia;
        CHECK(e.setProfile(p, 0), "set");
        Rotor r;
        const float dt = 0.00025f;
        // A hand (a spring on the knob) spins it up to 15 rad/s.
        float target = 0;
        auto hand = [&](float to) { return fmaxf(-0.05f, fminf(0.05f, 0.2f * (to - r.th) - 0.002f * r.w)); };
        for (int i = 0; i < 4000; i++) {
            target += 15 * fminf(1.0f, i / 2000.0f) * dt;
            r.step(e, hand(target), dt);
        }
        // Let go: it coasts without the torque slamming back and forth.
        int flips = 0, last = 0;
        for (int i = 0; i < 8000; i++) {
            float out = r.step(e, 0, dt);
            int sign = out > 0.02f ? 1 : (out < -0.02f ? -1 : 0);
            if (sign != 0 && sign != last) {
                if (last != 0) flips++;
                last = sign;
            }
        }
        CHECK(flips < 4, "inertia %g: no shaking while it coasts: %d flips", inertia, flips);
        // Held still for a while, then left alone: it rests and the motor is quiet.
        float hold = r.th;
        for (int i = 0; i < 8000; i++) r.step(e, hand(hold), dt);
        // (this rotor's friction has no sticking, so a heavy wheel may still creep a little)
        float peak = 0, wmax = 0;
        for (int i = 0; i < 16000; i++) {
            float out = r.step(e, 0, dt);
            if (i > 12000) {
                peak = fmaxf(peak, fabsf(out));
                wmax = fmaxf(wmax, fabsf(r.w));
            }
        }
        CHECK(peak < 0.03f && wmax < 0.1f, "inertia %g: quiet when left alone: torque %g, speed %g", inertia, peak, wmax);
    }
    // --- stiffness cap and invalid profiles
    {
        Engine e;
        Profile p = sine(0.02f, 1);
        e.setProfile(p, 0);
        float t = e.update(0.004f, 0, dt);
        CHECK(fabsf(t) < e.global(G_MAX_SLOPE) * 0.004f * 1.6f, "slope capped: %g", t);
        Profile bad = sine(0.1f, 1);
        bad.h.strength = NAN;
        CHECK(!e.setProfile(bad, 0), "NaN rejected");
        bad = sine(0.1f, 1);
        bad.h.flags = PF_TABLE_SPAN;
        CHECK(!e.setProfile(bad, 0), "span without bounds rejected");
        CHECK(e.profile().h.period == 0.02f, "previous profile kept");
    }
    // --- span table: two magnets at 25% and 75%
    {
        Engine e;
        Profile p;
        memset(&p, 0, sizeof(p));
        p.h.flags = PF_BOUNDED | PF_TABLE_SPAN;
        p.h.max_angle = 2.0f;
        p.h.strength = 0.8f;
        p.h.table_len = 128;
        p.h.initial_angle = 0.65f;
        p.h.end_stiffness = 4;
        for (int i = 0; i < 128; i++) {
            float x = i / 127.0f * 2.0f, t = 0;
            for (float c : {0.5f, 1.5f}) { float d = x - c; t += -d / 0.15f * expf(-d * d / (2 * 0.15f * 0.15f)); }
            p.table[i] = (int8_t)lroundf(127 * fmaxf(-1, fminf(1, t * 1.6f)));
        }
        e.setProfile(p, 0);
        Rotor r;
        r.th = 0;  // maps to 0.65
        for (int i = 0; i < 3000; i++) r.step(e, 0, dt);
        CHECK(fabsf(e.angle() - 0.5f) < 0.05f, "pulled into the magnet: %g", e.angle());
    }
    // --- flywheel: a flick keeps coasting far longer than without it, and then stops
    {
        float dist[2];
        for (int k = 0; k < 2; k++) {
            Engine e;
            Profile p = sine(0.1f, 0);
            p.h.table_len = 0;
            if (k) { p.h.fly_engage = 6; p.h.fly_coupling = 0.05f; p.h.fly_decay = 0.4f; }
            e.setProfile(p, 0);
            Rotor r;
            r.tc = 2e-3f;  // a rotor with real friction: stops quickly on its own
            float at_release = 0;
            for (int i = 0; i < 6000; i++) {
                if (i < 500) r.w = 15;  // the hand turns it at a steady speed, then lets go
                if (i == 500) at_release = r.th;
                r.step(e, 0, dt);
            }
            dist[k] = r.th - at_release;
            CHECK(fabsf(r.w) < 0.3f, "flywheel %d comes to rest: %g", k, r.w);
        }
        CHECK(dist[1] > dist[0] * 4 && dist[1] > 10, "free-wheel coasts much further: %g vs %g", dist[1], dist[0]);
        // held back: the wheel lets go within a few tens of ms
        Engine e;
        Profile p = sine(0.1f, 0);
        p.h.table_len = 0;
        p.h.fly_engage = 6; p.h.fly_coupling = 0.05f; p.h.fly_decay = 0.4f;
        e.setProfile(p, 0);
        float th = 0, t = 0;
        for (int i = 0; i < 300; i++) { th += 20 * dt; e.update(th, 20, dt); }
        for (int i = 0; i < 100; i++) t = e.update(th, 0, dt);
        CHECK(fabsf(t) < 1e-4f, "free-wheel releases a held knob: %g", t);
        // and while the knob is being stopped it never pulls hard
        e.setProfile(p, 0);
        th = 0;
        float worst = 0;
        for (int i = 0; i < 300; i++) { th += 20 * dt; e.update(th, 20, dt); }
        for (int i = 0; i < 400; i++) { float v = 20 - i * 0.05f; th += v * dt; worst = fmaxf(worst, fabsf(e.update(th, v, dt))); }
        CHECK(worst < 0.5f * 0.3f, "free-wheel pulls gently against a finger: %g", worst);
    }
    // --- coming to rest with a flat bottom: nothing on the flat, the edge of it from a slope
    {
        const float period = 0.5f;
        const int n = 64;
        Profile p = sine(period, 0.05f, n);
        for (int i = 0; i < n; i++) {  // flat from -0.25 to 0.25 of the period, a half cosine up to the top
            float f = (float)i / n, d = f < 0.5f ? f : 1 - f, u = (d - 0.25f) / 0.25f;
            float t = u <= 0 ? 0 : -sinf((float)M_PI * u) * (f < 0.5f ? 1 : -1);
            p.table[i] = (int8_t)lroundf(127 * t);
        }
        p.h.initial_angle = 0;
        auto settle = [&](float at) {
            Engine e;
            e.setProfile(p, 0);
            for (int i = 0; i < 3000; i++) e.update(at, 0, dt);
            return e.angle();
        };
        float sample = period / n;
        CHECK(fabsf(settle(0.1f * period) - 0.1f * period) < 1e-4f, "on the flat it stays: %g", settle(0.1f * period) / period);
        CHECK(fabsf(settle(0.3f * period) - 0.25f * period) <= sample, "from a slope to the edge: %g", settle(0.3f * period) / period);
        CHECK(fabsf(settle(-0.3f * period) + 0.25f * period) <= sample, "from the other slope to its edge: %g", settle(-0.3f * period) / period);
    }
    // --- supply budget: a push held against a wall comes down to G_SUPPLY_RMS
    {
        Profile p;
        memset(&p, 0, sizeof(p));
        p.h.flags = PF_BOUNDED;
        p.h.min_angle = 0;
        p.h.max_angle = 1;
        p.h.end_stiffness = 12;
        p.h.initial_angle = 0.5f;
        Engine e;
        CHECK(e.setProfile(p, 0), "wall profile");
        float t = 0;
        for (int i = 0; i < 30; i++) t = e.update(1.3f, 0, dt);  // 30 ms
        CHECK(fabsf(t) > 0.45f && !(e.flags() & SF_SUPPLY), "a short push stays whole: %g", t);
        for (int i = 0; i < 5000; i++) t = e.update(1.3f, 0, dt);  // 5 s more
        CHECK(fabsf(fabsf(t) - 0.2f) < 0.005f && (e.flags() & SF_SUPPLY), "held down to the budget: %g", t);
        e.setGlobal(G_SUPPLY_RMS, 0);
        for (int i = 0; i < 100; i++) t = e.update(1.3f, 0, dt);
        CHECK(fabsf(t) > 0.45f, "0 turns it off: %g", t);
    }
    // --- value play: with angle noise and a hand on the knob (never at rest) the reported
    // angle stays the one the profile gave, bit for bit; a real turn moves it.
    {
        Engine e;
        Profile p = sine(0, 0, 0);
        p.h.flags = PF_BOUNDED;
        p.h.min_angle = 0;
        p.h.max_angle = 2.094f;
        p.h.initial_angle = 0.1291f;
        const float raw = 517.3f;
        e.setProfile(p, raw);
        uint32_t r = 1;
        bool same = true;
        for (int i = 0; i < 3000; i++) {
            r = r * 1664525u + 1013904223u;
            float n = (r / 4294967296.0f - 0.5f) * 0.0042f;
            e.update(raw + n, 0.6f, dt);
            if (e.angle() != 0.1291f) same = false;
        }
        CHECK(same && !e.resting(), "held knob with noise keeps the given angle: %.7g", e.angle());
        for (int i = 0; i < 50; i++) e.update(raw + 0.05f, 0.6f, dt);
        CHECK(fabsf(e.angle() - (0.1291f + 0.05f - 0.004f)) < 1e-4f, "a real turn moves it, half the play behind: %g", e.angle());
        float a = e.angle();
        for (int i = 0; i < 500; i++) e.update(raw + 0.05f, 0, dt);
        CHECK(e.resting() && e.angle() == a, "coming to rest does not move it: %g %g", a, e.angle());
    }
    printf(fails ? "%d FAILED\n" : "all passed\n", fails);
    return fails != 0;
}
