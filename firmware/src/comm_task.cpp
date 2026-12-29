// Copyright 2026 Baku Hashimoto. MIT.
#include "comm_task.h"

#include <Preferences.h>
#if DD_HARDWARE == 1

#include "strain_ads.h"
#include "usb_core_guard.h"
#else
#include <FastLED.h>
#include <HX711.h>
#endif

#include "dd_engine.h"

using namespace dd;

static const uint8_t FW_MAJOR = 0, FW_MINOR = 1;
static const float TILT_TF = 0.02f;              // s, smoothing of the tilt
static const float TILT_NOT_PRESS = 0.7f;        // tilt over press above which it does not count as a press
static const float STRAIN_ZERO_TAU = 4.0f;       // s, baseline tracking while idle
static const float STRAIN_IDLE_BAND = 0.25f;     // fraction of a press treated as "not touched"
// The zero of the tilt follows drift only this close to it, or a light tilt that is held would
// fade away.
static const float TILT_IDLE_BAND = 0.03f;       // fraction of a press
// Further out the zero jumps to the reading once it has been steadier than a hand for this long
// (dd_still.h), however far off it is. Longer while it counts as pressed.
static const float STILL_S = 4.0f, STILL_PRESSED_S = 10.0f;
static const float STILL_TORQUE = 0.05f;         // not while the motor pushes: that loads the beams too
// A profile that the motor task never acks (its queue was full) stops holding back MSG_PERSIST after this.
static const uint32_t PROFILE_ACK_WAIT_MS = 500;

#if DD_HARDWARE == 1
static StrainAds strain_ads;
static HidLink hid_link;
// The sum of the four beams is kept in counts of 0.01 uV/V, so the stored calibration stays an integer.
static const float STRAIN_COUNTS = 100.0f;
// The motor's supply current shifts the reference of all four beams alike, which reads as a press: this
// much for the four together at full output on a knob held still, uV/V. Measured 2026-12-28 with the knob
// not turning: it follows the output squared, the same both ways (890 and 960 in two runs).
static const float MOTOR_STRAIN = 920.0f;
// The LED sits on the island and shares its ground with the beams: its current lifts all four against
// the reference bridge on the frame. Measured 2026-12-28: straight in r + g + b, the same for each color.
static const float LED_STRAIN = 1.01f * STRAIN_COUNTS;
// What little is left of it in the two tilt axes.
static const float LED_TILT[2] = {0.0015f * STRAIN_COUNTS, 0.0035f * STRAIN_COUNTS};
// The readings around a change of the LED are a mix of before and after (and the median holds two more).
static const int LED_SETTLE = 5;
// On the first v0.1 unit a light press reads 90 to 100 uV/V, a firm one 200 to 220, and a hand that
// only turns the knob up to 120. Usable before any press calibration.
static const float STRAIN_DEFAULT_PRESS = 180.0f * STRAIN_COUNTS;
#else
static CRGB leds[NUM_LEDS];
static HX711 scale;
#endif

struct LogLine {
    char text[120];
};

CommTask::CommTask(const uint8_t task_core, MotorTask& motor_task, Configuration& configuration, DisplayTask* display)
    : Task("Comm", 6000, 1, task_core), motor_task_(motor_task), configuration_(configuration), display_(display) {
    tx_mutex_ = xSemaphoreCreateMutex();
    log_queue_ = xQueueCreate(16, sizeof(LogLine));
    assert(tx_mutex_ != NULL && log_queue_ != NULL);
    static Engine defaults;  // static: too big for a stack
    for (uint8_t i = 0; i < G_COUNT; i++) globals_[i] = defaults.global(i);
    // memset, not assignment: the structs are compared and checksummed byte by byte, padding included.
    memset(&feel_, 0, sizeof(feel_));
    memset(&stored_, 0, sizeof(stored_));
    memset(&pending_, 0, sizeof(pending_));
    for (uint8_t i = 0; i < FEEL_GLOBALS; i++) feel_.globals[i] = globals_[i];
    for (uint8_t i = 0; i < NUM_LEDS; i++) led_rgb_[i][0] = led_rgb_[i][1] = led_rgb_[i][2] = 40;
}

void CommTask::restore(const FeelFile& feel) {
    memcpy(&feel_, &feel, sizeof(feel_));
    memcpy(&stored_, &feel, sizeof(stored_));
    for (uint8_t i = 0; i < FEEL_GLOBALS; i++)
        if (feel.globals_set & (1u << i)) globals_[i] = feel.globals[i];
    if (feel.has_profile) {
        press_click_ = PressClick(feel.profile.h);
        takeColor(feel.profile);
    }
    log(feel.has_profile ? "Feel: restoring the profile and settings stored before power off"
                         : "Feel: restoring the settings stored before power off");
}

void CommTask::takeColor(const dd::Profile& p) {
    if (!(p.h.flags & PF_COLOR)) return;
    for (uint8_t i = 0; i < NUM_LEDS; i++)
        for (int k = 0; k < 3; k++) led_rgb_[i][k] = p.h.color[k];
    leds_dirty_ = true;
    if (display_) display_->setColor(p.h.color[0], p.h.color[1], p.h.color[2]);
}

bool CommTask::profileOpen() const { return profile_open_ && millis() - profile_sent_ms_ < PROFILE_ACK_WAIT_MS; }

// The host decides what is worth keeping (MSG_PERSIST): the flash is written only then,
// and only when the content changed, so a page that changes the profile all the time
// does not wear it.
void CommTask::persist(uint8_t nonce) {
    persist_nonce_ = -1;
    bool ok = true;
    if (memcmp(&feel_, &stored_, offsetof(FeelFile, checksum)) != 0) {
        ok = saveFeel(feel_);
        if (ok) memcpy(&stored_, &feel_, sizeof(stored_));
        log(ok ? "Feel: stored, it stays after power off" : "Feel: NOT stored (FFat)");
    }
    if (globals_[G_TILT_GAIN] != tilt_gain_stored_) {  // newer than the feel file: kept in NVS
        Preferences prefs;
        bool kept = prefs.begin("detentdial") && prefs.putFloat("tilt_gain", globals_[G_TILT_GAIN]) == sizeof(float);
        prefs.end();
        if (kept) tilt_gain_stored_ = globals_[G_TILT_GAIN];
        ok = ok && kept;
    }
    Ack a = {nonce, (uint8_t)(ok ? 0 : 1)};
    send(MSG_ACK, &a, sizeof(a));
}

// Any task may log; lines are queued and written by the comm task.
void CommTask::log(const char* msg) {
    LogLine line;
    strlcpy(line.text, msg, sizeof(line.text));
    xQueueSend(log_queue_, &line, 0);
}

int CommTask::readLink(int i) {
#if DD_HARDWARE == 1
    if (i == 1) return hid_link.read();
#endif
    return stream_.read();
}

bool CommTask::writeLink(int i, const uint8_t* buffer, size_t size) {
#if DD_HARDWARE == 1
    if (i == 1) return hid_link.write(buffer, size);
#endif
    return stream_.write(buffer, size) == size;
}

void CommTask::send(uint8_t type, const void* payload, size_t len, int link) {
    uint8_t frame[MAX_FRAME + MAX_FRAME / 254 + 3];
    size_t n = buildFrame(type, payload, len, frame);
    if (n == 0) return;
    xSemaphoreTake(tx_mutex_, portMAX_DELAY);
    for (int i = 0; i < LINKS; i++) {
        Link& l = links_[i];
        if (!l.active || (link >= 0 && link != i)) continue;
        if (writeLink(i, frame, n)) {
            l.failed = 0;
        } else if (DD_HARDWARE == 1 && ++l.failed >= 10) {  // the host is gone: stop until it speaks again
            l.active = false;
            l.hz = 0;
        }
    }
    xSemaphoreGive(tx_mutex_);
}

void CommTask::run() {
    stream_.begin();
#if DD_HARDWARE == 1
    hid_link.begin();
    static MotorTask* motor;
    motor = &motor_task_;
    strain_ads.shift = [](uint32_t from, uint32_t to) { return MOTOR_STRAIN / 4 * motor->loadBetween(from, to); };
#endif
#if DD_HARDWARE == 1
    strain_ads.begin();
    {
        Preferences prefs;
        if (prefs.begin("detentdial")) globals_[G_TILT_GAIN] = prefs.getFloat("tilt_gain", globals_[G_TILT_GAIN]);
        prefs.end();
        tilt_gain_stored_ = globals_[G_TILT_GAIN];
    }
    strain_delta_ = STRAIN_DEFAULT_PRESS;
#else
    FastLED.addLeds<SK6812, PIN_LED_DATA, GRB>(leds, NUM_LEDS);
    scale.begin(PIN_STRAIN_DO, PIN_STRAIN_SCK);
#endif

    PB_PersistentConfiguration c = configuration_.get();
    if (c.has_strain && c.strain.press_delta != 0) strain_delta_ = c.strain.press_delta;

    {   // Why did we boot? A brownout here means the motor pulled the supply down.
        static const char* const reasons[] = {"unknown", "power on", "external pin", "software", "panic", "interrupt watchdog",
                                              "task watchdog", "other watchdog", "deep sleep", "BROWNOUT", "sdio"};
        int r = (int)esp_reset_reason();
        char buf[64];
        snprintf(buf, sizeof(buf), "Reset reason: %s", r >= 0 && r <= 10 ? reasons[r] : "?");
        log(buf);
    }
    log("Detent Dial firmware started");
    greet();
    sendInfo();

    uint32_t last_leds = 0;
    while (1) {
        // Host -> device
        bool heard = false;
        for (rx_link_ = 0; rx_link_ < LINKS; rx_link_++) {
            FrameReader& reader = links_[rx_link_].reader;
            for (int budget = 2048; budget > 0; budget--) {
                int b = readLink(rx_link_);
                if (b < 0) break;
                if (!reader.feed((uint8_t)b)) continue;
                if (!links_[rx_link_].active) greet();
                links_[rx_link_].active = true;
                links_[rx_link_].failed = 0;
                handleFrame(reader.type(), reader.payload(), reader.size());
            }
            heard = heard || links_[rx_link_].active;
            host_seen_ = host_seen_ || heard;
        }

#if DD_HARDWARE == 1
        static uint32_t usb_checked = 0;
        if (millis() - usb_checked >= 100) {
            usb_checked = millis();
            uint32_t stuck = usbTxRecover();
            if (stuck) {
                char line[60];
                snprintf(line, sizeof(line), "USB: endpoints %lx were stuck, restarted", (unsigned long)stuck);
                log(line);
            }
        }
#endif

        MotorAck ack;
        while (motor_task_.takeAck(ack)) {
            Ack a = {ack.nonce, ack.status};
            send(MSG_ACK, &a, sizeof(a));
            if (ack.status == 0) press_click_ = pending_press_click_;
            if (ack.nonce == pending_.h.nonce) profile_open_ = false;
            if (ack.status == 0 && ack.nonce == pending_.h.nonce) {
                memcpy(&feel_.profile, &pending_, sizeof(pending_));
                feel_.profile.h.nonce = 0;  // the same profile sent again is not a change
                feel_.has_profile = 1;
                takeColor(pending_);
            }
        }
        // A persist that came right behind a profile stores that profile, once it is in.
        if (persist_nonce_ >= 0 && !profileOpen()) persist((uint8_t)persist_nonce_);

        LogLine line;
        while (heard && xQueueReceive(log_queue_, &line, 0) == pdTRUE) send(MSG_LOG, line.text, strlen(line.text));

        pollStrain();
        pollPower();

        for (int i = 0; i < LINKS; i++) {
            Link& l = links_[i];
            if (l.hz == 0) continue;
            uint32_t now = micros();
            if (now - l.last_us >= 1000000UL / l.hz) {
                l.last_us = now;
                sendState(i);
            }
        }

        if ((leds_dirty_ || greet_ms_) && millis() - last_leds > (greet_ms_ ? 20 : DD_HARDWARE == 1 ? 120 : 30)) {
            showLeds();
            last_leds = millis();
        }

        delay(1);
    }
}

void CommTask::handleFrame(uint8_t type, const uint8_t* p, size_t len) {
    switch (type) {
        case MSG_SET_PROFILE: {
            if (len < sizeof(ProfileHeader)) break;
            Profile* profile = new Profile();
            memcpy(&profile->h, p, sizeof(ProfileHeader));
            size_t n = len - sizeof(ProfileHeader);
            if (profile->h.table_len > MAX_TABLE || n != profile->h.table_len) {
                Ack a = {profile->h.nonce, 2};
                send(MSG_ACK, &a, sizeof(a));
                delete profile;
                break;
            }
            memcpy(profile->table, p + sizeof(ProfileHeader), n);
            pending_press_click_ = PressClick(profile->h);
            memcpy(&pending_, profile, sizeof(pending_));
            profile_open_ = true;
            profile_sent_ms_ = millis();
            motor_task_.setProfile(*profile);
            delete profile;
            break;
        }
        case MSG_GET_INFO:
            sendInfo();
            break;
        case MSG_SET_STREAM: {
            if (len < 2) break;
            uint16_t hz = p[0] | (p[1] << 8);
            links_[rx_link_].hz = hz > 400 ? 400 : hz;
            break;
        }
        case MSG_PULSE: {
            if (len < 8) break;
            float amp, ms;
            memcpy(&amp, p, 4);
            memcpy(&ms, p + 4, 4);
            motor_task_.pulse(amp, ms, !(len >= 9 && p[8] == 1));
            break;
        }
        case MSG_SET_FORCE: {
            if (len < 4) break;
            float torque, ms = 100;
            memcpy(&torque, p, 4);
            if (len >= 8) memcpy(&ms, p + 4, 4);
            motor_task_.setForce(torque, ms);
            break;
        }
        case MSG_SET_TRIGGERS: {
            if (len < 1 || p[0] > MAX_TRIGGERS || len < 1 + (size_t)p[0] * sizeof(Trigger)) break;
            Trigger list[MAX_TRIGGERS];
            memcpy(list, p + 1, p[0] * sizeof(Trigger));
            motor_task_.setTriggers(list, p[0]);
            break;
        }
        case MSG_SET_LEDS: {
            if (len < 1) break;
            uint8_t count = p[0];
            if (len < 1 + (size_t)count * 3) break;
            for (uint8_t i = 0; i < NUM_LEDS; i++) {
                // Fewer colors than LEDs: repeat them around the ring.
                const uint8_t* rgb = count ? p + 1 + (i % count) * 3 : nullptr;
                for (int k = 0; k < 3; k++) led_rgb_[i][k] = rgb ? rgb[k] : 0;
            }
            leds_dirty_ = true;
            break;
        }
        case MSG_CALIBRATE: {
            if (len < 1) break;
            if (p[0] == 0) {
                motor_task_.runCalibration();
            } else if (p[0] == 3) {
                motor_task_.runDiagnosis();
            } else if (p[0] == 4) {
                motor_task_.runRotorCalibration();
            } else if (p[0] == 5) {
                motor_task_.saveRotorGlobals();
            } else if (p[0] == 6) {
                beams_ = BeamNoise();
                beams_.left = 160;
            } else if (p[0] == 1) {
                strain_baseline_ = strain_last_;
                for (int i = 0; i < 2; i++) tilt_zero_[i] = tilt_last_[i];
                strain_has_baseline_ = strain_found_;
                log("Strain: zero set");
            } else if (p[0] == 2) {
                float delta = strain_last_ - strain_baseline_;
                if (!strain_found_ || fabsf(delta) < 1000) {
                    log("Strain: press level too small, hold the knob down and retry");
                    break;
                }
                strain_delta_ = delta;
                PB_StrainCalibration sc = {(int32_t)strain_baseline_, (int32_t)delta};
                bool ok = configuration_.setStrainCalibrationAndSave(sc);
                char buf[80];
                snprintf(buf, sizeof(buf), "Strain: press level %d %s", (int)delta, ok ? "saved" : "NOT saved");
                log(buf);
            }
            break;
        }
        case MSG_SET_LABEL: {
            if (len < 1 || display_ == nullptr) break;
            display_->setText(p[0], (const char*)p + 1, len - 1);
            break;
        }
        case MSG_PERSIST: {
            if (len < 1) break;
            if (profileOpen()) persist_nonce_ = p[0];
            else persist(p[0]);
            break;
        }
        case MSG_SET_GLOBAL: {
            if (len < 6) break;
            uint8_t id = p[1];
            float v;
            memcpy(&v, p + 2, 4);
            uint8_t status = 1;
            if (id < G_COUNT && std::isfinite(v)) {
                // Reuse the engine's clamping rules. Static: an Engine (tables and all) is too big for this task's stack.
                static Engine check;
                check.setGlobal(id, v);
                globals_[id] = check.global(id);
                motor_task_.setGlobal(id, v);
                if (id == G_LED_BRIGHTNESS) leds_dirty_ = true;
                if (id < FEEL_GLOBALS && (feel_.globals[id] != globals_[id] || !(feel_.globals_set & (1u << id)))) {
                    feel_.globals[id] = globals_[id];
                    feel_.globals_set |= 1u << id;
                }
                status = 0;
            }
            Ack a = {p[0], status};
            send(MSG_ACK, &a, sizeof(a));
            break;
        }
    }
}

void CommTask::pollPower() {
#ifdef PIN_IMOT
    static uint32_t sum = 0, n = 0, sent = 0, read = 0;
    // Read every millisecond, the ADC slowed the control loop on the other core from 3.0 to 2.3 kHz.
    if (millis() - read < 8) return;
    read = millis();
    sum += analogReadMilliVolts(PIN_IMOT);  // INA180A2 (gain 50) on 50 mOhm: 2.5 V per A
    n++;
    if (millis() - sent < 250) return;
    sent = millis();
    Power p = {{(uint16_t)analogReadMilliVolts(PIN_CC1), (uint16_t)analogReadMilliVolts(PIN_CC2)}, (uint16_t)(sum / (n * 2.5f) + 0.5f)};
    sum = n = 0;
    send(MSG_POWER, &p, sizeof(p));
#endif
}

void CommTask::pollStrain() {
#if DD_HARDWARE == 1
    if (!strain_ads.poll()) return;
#else
    if (!scale.is_ready()) return;
#endif
    strain_found_ = true;
    MotorSnapshot m = {};
    // No state until the motor runs: the host takes the first state as the sign that a profile will be acked.
    if (!motor_task_.getSnapshot(m)) return;
#if DD_HARDWARE == 1
    const StrainAds& b = strain_ads;
    if (beams_.left > 0) {
        BeamNoise& q = beams_;
        const float* r = b.raw;
        const float now[7] = {r[0], r[1], r[2], r[3], r[0] + r[1] + r[2] + r[3], r[0] - r[2], r[1] - r[3]};
        for (int i = 0; i < 7; i++) {
            if (q.n == 0) q.zero[i] = q.lo[i] = q.hi[i] = now[i];
            float v = now[i] - q.zero[i];
            q.sum[i] += v;
            q.sq[i] += v * v;
            q.lo[i] = fminf(q.lo[i], now[i]);
            q.hi[i] = fmaxf(q.hi[i], now[i]);
        }
        q.n++;
        if (--q.left == 0) {
            const char* name[7] = {"N", "E", "S", "W", "sum", "N-S", "E-W"};
            for (int i = 0; i < 7; i++) {
                double mean = q.sum[i] / q.n;
                char buf[110];
                snprintf(buf, sizeof(buf), "Beam %s: mean %.1f sd %.2f min %.1f max %.1f uV/V, ADC resets %u", name[i],
                         q.zero[i] + mean, sqrt(fmax(0, q.sq[i] / q.n - mean * mean)), q.lo[i], q.hi[i], (unsigned)strain_ads.resets);
                log(buf);
            }
        }
    }
    if (led_settle_ > 0) {
        led_settle_--;
        return;
    }
    float reading = (b.n + b.e + b.s + b.w) * STRAIN_COUNTS - LED_STRAIN * led_load_;
    // The beams sit on the diagonals: right = N and E, away from USB = N and W. Pushed over to the
    // right, the beams on the left read higher (recorded on the v0.1 unit).
    tilt_last_[0] = (b.s + b.w - b.n - b.e) * STRAIN_COUNTS + LED_TILT[0] * led_load_;
    tilt_last_[1] = (b.s + b.e - b.n - b.w) * STRAIN_COUNTS + LED_TILT[1] * led_load_;
#else
    float reading = (float)scale.read();
#endif

    static uint32_t last_us = 0;
    uint32_t now = micros();
    float dt = last_us ? (now - last_us) * 1e-6f : 0.0125f;
    last_us = now;
    strain_last_ = reading;

    if (!strain_has_baseline_) {  // assume nobody is pressing at boot
        strain_baseline_ = reading;
        for (int i = 0; i < 2; i++) tilt_zero_[i] = tilt_last_[i];
        strain_has_baseline_ = true;
    }
    if (strain_delta_ == 0) {
        press_ = 0;
        // No press calibration yet: still follow slow drift so the tare stays meaningful.
        strain_baseline_ += (reading - strain_baseline_) * fminf(1.0f, dt / 30.0f);
        return;
    }
    float side = 0, tilt[2];
    for (int i = 0; i < 2; i++) {
        float t = tilt[i] = (tilt_last_[i] - tilt_zero_[i]) / fabsf(strain_delta_);  // stays 0 on view_base
        tilt_[i] += (t - tilt_[i]) * dt / (dt + TILT_TF);
        side = fmaxf(side, fabsf(tilt_[i]));
    }
    stick_.update(tilt[0] * globals_[G_TILT_GAIN], tilt[1] * globals_[G_TILT_GAIN], dt);
    float raw_press = (reading - strain_baseline_) / strain_delta_;
    still_.update(raw_press, tilt[0], tilt[1], dt);
    if (fabsf(m.torque) > STILL_TORQUE) still_.restart();
    if (DD_HARDWARE == 1 && still_.seconds > (pressed_ ? STILL_PRESSED_S : STILL_S)) {
        const float* off = still_.smooth;
        if (fabsf(off[0]) > STRAIN_IDLE_BAND || hypotf(off[1], off[2]) > TILT_IDLE_BAND) {
            char buf[100];
            snprintf(buf, sizeof(buf), "Strain: untouched but off, zero set again (press %.2f, tilt %.2f %.2f)", off[0], off[1], off[2]);
            log(buf);
            strain_baseline_ += off[0] * strain_delta_;
            for (int i = 0; i < 2; i++) tilt_zero_[i] += off[i + 1] * fabsf(strain_delta_);
            raw_press -= off[0];
            still_.zeroed();
        }
    }
    // Twisting the knob against the motor shows up on the gauge as a press, the same in
    // both directions: take out what the torque explains (never below zero). The gauge
    // lags the torque by about one sample, so when a twist is let go the reading is still
    // up while the torque is already 0: use the largest torque of the last 4 samples (50 ms).
    twist_hist_[twist_i_++ % 4] = fabsf(m.torque);
    float twist = globals_[G_STRAIN_TWIST] * fmaxf(fmaxf(twist_hist_[0], twist_hist_[1]), fmaxf(twist_hist_[2], twist_hist_[3]));
    press_ = raw_press > 0 ? fmaxf(0, raw_press - twist) : raw_press;
    press_out_.update(press_, dt);
    motor_task_.setPress(press_);

    // Automatic zero: follow the reading slowly while it stays near the baseline. The raw
    // press decides, or a long twist would drag the baseline up.
    if (!pressed_ && fabsf(raw_press) < STRAIN_IDLE_BAND && side < STRAIN_IDLE_BAND) {
        float k = fminf(1.0f, dt / STRAIN_ZERO_TAU);
        strain_baseline_ += (reading - strain_baseline_) * k;
        if (side < TILT_IDLE_BAND)
            for (int i = 0; i < 2; i++) tilt_zero_[i] += (tilt_last_[i] - tilt_zero_[i]) * k;
    }

    float threshold = globals_[G_PRESS_THRESHOLD];
    // Pushing the knob over also loads the beams downward: a tilt is not a press.
    bool tilted = hypotf(tilt_[0], tilt_[1]) > TILT_NOT_PRESS * press_;
    // Far outside of what a hand does the reading is broken. Calibrated with a light push, a firm one reads 6.
    guard_.update(m.torque, m.velocity, dt);
    if (press_ < -1 || press_ > 12) return;
    PressDetector::Event e = detector_.update(press_, threshold, tilted, dt, guard_.factor);
    if (e == PressDetector::NONE) return;
    pressed_ = detector_.pressed;
    if (pressed_) press_count_++;
    float amp = pressed_ ? press_click_.amp : press_click_.release_amp;
    if (amp > 0) motor_task_.pulse(amp, pressed_ ? press_click_.ms : press_click_.release_ms, !press_click_.one_sided);
}

void CommTask::sendState(int link) {
    MotorSnapshot m = {};
    // No state until the motor runs: the host takes the first state as the sign that a profile will be acked.
    if (!motor_task_.getSnapshot(m)) return;
    State s = {};
    s.millis = millis();
    s.angle = m.angle;
    s.raw_angle = m.raw_angle;
    s.velocity = m.velocity;
    s.torque = m.torque;
#if DD_HARDWARE == 1
    s.press = press_out_.out;
#else
    s.press = press_;
#endif
    s.hand = m.hand;
    s.index = m.index;
    s.flags = m.flags | (pressed_ ? SF_PRESSED : 0) | (strain_found_ && strain_delta_ != 0 ? SF_STRAIN_OK : 0);
    s.press_count = press_count_;
    s.profile_id = m.profile_id;
    s.triggers = m.triggers;
    s.tilt_x = stick_.out[0];
    s.tilt_y = stick_.out[1];
    send(MSG_STATE, &s, sizeof(s), link);
}

bool CommTask::pressed() const { return pressed_; }

void CommTask::sendInfo() {
    MotorSnapshot m = {};
    // No state until the motor runs: the host takes the first state as the sign that a profile will be acked.
    if (!motor_task_.getSnapshot(m)) return;
    Info info = {};
    info.protocol_version = PROTOCOL_VERSION;
    info.hardware = DD_HARDWARE;
    info.fw_major = FW_MAJOR;
    info.fw_minor = FW_MINOR;
    info.flags = (m.flags & SF_CALIBRATED) | (strain_found_ && strain_delta_ != 0 ? SF_STRAIN_OK : 0) | (display_ ? SF_DISPLAY : 0);
    info.num_leds = NUM_LEDS;
    info.loop_hz = m.loop_hz;
    for (uint8_t i = 0; i < 3; i++) globals_[G_ROTOR_INERTIA + i] = motor_task_.rotorGlobal(i);  // measured on the device
    memcpy(info.globals, globals_, sizeof(globals_));
    send(MSG_INFO, &info, sizeof(info));
}

void CommTask::showLeds() {
    uint8_t scale8v = (uint8_t)(globals_[G_LED_BRIGHTNESS] * 255);
#if DD_HARDWARE == 1
    auto level = [&](int k) { return (uint8_t)(led_rgb_[0][k] * scale8v / 255); };
    uint8_t rgb[3] = {level(0), level(1), level(2)};
    // The same hue with its brightest channel at `top`. Black has none: white.
    auto bright = [&](int k, int top) {
        int most = max(led_rgb_[0][0], max(led_rgb_[0][1], led_rgb_[0][2]));
        return most ? led_rgb_[0][k] * top / most : top;
    };
    bool dark = !host_seen_ && max(rgb[0], max(rgb[1], rgb[2])) < BOOT_LIGHT;
    // Lighting up: 0.2 s up, 0.4 s there, 0.6 s down to the color itself.
    float t = greet_ms_ ? (millis() - greet_ms_) * 0.001f : 2;
    float k = t < 0.2f ? t / 0.2f : t < 0.6f ? 1 : t < 1.2f ? (1.2f - t) / 0.6f : 0;
    if (t >= 1.2f) greet_ms_ = 0;
    for (int i = 0; i < 3; i++) {
        int rest = dark ? bright(i, BOOT_LIGHT) : rgb[i];
        rgb[i] = (uint8_t)(rest + (bright(i, GREET_LIGHT) - rest) * k);
    }
    neopixelWrite(PIN_LED_DATA, rgb[0], rgb[1], rgb[2]);
    led_load_ = rgb[0] + rgb[1] + rgb[2];
    led_settle_ = LED_SETTLE;
#else
    for (uint8_t i = 0; i < NUM_LEDS; i++) {
        leds[i] = CRGB(led_rgb_[i][0], led_rgb_[i][1], led_rgb_[i][2]);
        leds[i].nscale8_video(scale8v);
    }
    FastLED.show();
    greet_ms_ = 0;
#endif
    leds_dirty_ = false;
}
