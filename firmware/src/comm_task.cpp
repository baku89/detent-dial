// Copyright 2026 Baku Hashimoto. MIT.
#include "comm_task.h"

#include <FastLED.h>
#include <HX711.h>

#include "dd_engine.h"

using namespace dd;

static const uint8_t FW_MAJOR = 0, FW_MINOR = 1;
static const float STRAIN_ZERO_TAU = 4.0f;       // s, baseline tracking while idle
static const float STRAIN_IDLE_BAND = 0.25f;     // fraction of a press treated as "not touched"
// A profile that the motor task never acks (its queue was full) stops holding back MSG_PERSIST after this.
static const uint32_t PROFILE_ACK_WAIT_MS = 500;

static CRGB leds[NUM_LEDS];
static HX711 scale;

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
        press_click_amp_ = feel.profile.h.press_click_amp;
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
    Ack a = {nonce, (uint8_t)(ok ? 0 : 1)};
    send(MSG_ACK, &a, sizeof(a));
}

// Any task may log; lines are queued and written by the comm task.
void CommTask::log(const char* msg) {
    LogLine line;
    strlcpy(line.text, msg, sizeof(line.text));
    xQueueSend(log_queue_, &line, 0);
}

void CommTask::send(uint8_t type, const void* payload, size_t len) {
    uint8_t frame[MAX_FRAME + MAX_FRAME / 254 + 3];
    size_t n = buildFrame(type, payload, len, frame);
    if (n == 0) return;
    xSemaphoreTake(tx_mutex_, portMAX_DELAY);
    stream_.write(frame, n);
    xSemaphoreGive(tx_mutex_);
}

void CommTask::run() {
    stream_.begin();
    FastLED.addLeds<SK6812, PIN_LED_DATA, GRB>(leds, NUM_LEDS);
    scale.begin(PIN_STRAIN_DO, PIN_STRAIN_SCK);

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
    sendInfo();

    uint32_t last_leds = 0;
    while (1) {
        // Host -> device
        int budget = 2048;
        while (budget-- > 0) {
            int b = stream_.read();
            if (b < 0) break;
            if (reader_.feed((uint8_t)b)) handleFrame(reader_.type(), reader_.payload(), reader_.size());
        }

        MotorAck ack;
        while (motor_task_.takeAck(ack)) {
            Ack a = {ack.nonce, ack.status};
            send(MSG_ACK, &a, sizeof(a));
            if (ack.status == 0) press_click_amp_ = pending_press_click_;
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
        while (xQueueReceive(log_queue_, &line, 0) == pdTRUE) send(MSG_LOG, line.text, strlen(line.text));

        pollStrain();

        if (stream_hz_ > 0) {
            uint32_t now = micros();
            uint32_t interval = 1000000UL / stream_hz_;
            if (now - last_state_us_ >= interval) {
                last_state_us_ = now;
                sendState();
            }
        }

        if (leds_dirty_ && millis() - last_leds > 30) {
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
            pending_press_click_ = profile->h.press_click_amp;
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
            stream_hz_ = hz > 400 ? 400 : hz;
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
            } else if (p[0] == 1) {
                strain_baseline_ = strain_last_;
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

void CommTask::pollStrain() {
    if (!scale.is_ready()) return;
    strain_found_ = true;
    MotorSnapshot m = {};
    // No state until the motor runs: the host takes the first state as the sign that a profile will be acked.
    if (!motor_task_.getSnapshot(m)) return;
    float reading = (float)scale.read();

    static uint32_t last_us = 0;
    uint32_t now = micros();
    float dt = last_us ? (now - last_us) * 1e-6f : 0.0125f;
    last_us = now;
    strain_last_ = reading;

    if (!strain_has_baseline_) {  // assume nobody is pressing at boot
        strain_baseline_ = reading;
        strain_has_baseline_ = true;
    }
    if (strain_delta_ == 0) {
        press_ = 0;
        // No press calibration yet: still follow slow drift so the tare stays meaningful.
        strain_baseline_ += (reading - strain_baseline_) * fminf(1.0f, dt / 30.0f);
        return;
    }
    float raw_press = (reading - strain_baseline_) / strain_delta_;
    // Twisting the knob against the motor shows up on the gauge as a press, the same in
    // both directions: take out what the torque explains (never below zero). The gauge
    // lags the torque by about one sample, so when a twist is let go the reading is still
    // up while the torque is already 0: use the largest torque of the last 4 samples (50 ms).
    twist_hist_[twist_i_++ % 4] = fabsf(m.torque);
    float twist = globals_[G_STRAIN_TWIST] * fmaxf(fmaxf(twist_hist_[0], twist_hist_[1]), fmaxf(twist_hist_[2], twist_hist_[3]));
    press_ = raw_press > 0 ? fmaxf(0, raw_press - twist) : raw_press;
    motor_task_.setPress(press_);

    // Automatic zero: follow the reading slowly while it stays near the baseline. The raw
    // press decides, or a long twist would drag the baseline up.
    if (!pressed_ && fabsf(raw_press) < STRAIN_IDLE_BAND)
        strain_baseline_ += (reading - strain_baseline_) * fminf(1.0f, dt / STRAIN_ZERO_TAU);

    float threshold = globals_[G_PRESS_THRESHOLD];
    bool want = pressed_ ? press_ > threshold * 0.5f : press_ > threshold;
    if (want != pressed_ && press_ > -1 && press_ < 4) {
        if (++press_debounce_ >= 2) {
            pressed_ = want;
            press_debounce_ = 0;
            if (pressed_) press_count_++;
            if (press_click_amp_ > 0) motor_task_.pulse(pressed_ ? press_click_amp_ : press_click_amp_ * 0.4f, 6, true);
        }
    } else {
        press_debounce_ = 0;
    }
}

void CommTask::sendState() {
    MotorSnapshot m = {};
    // No state until the motor runs: the host takes the first state as the sign that a profile will be acked.
    if (!motor_task_.getSnapshot(m)) return;
    State s = {};
    s.millis = millis();
    s.angle = m.angle;
    s.raw_angle = m.raw_angle;
    s.velocity = m.velocity;
    s.torque = m.torque;
    s.press = press_;
    s.hand = m.hand;
    s.index = m.index;
    s.flags = m.flags | (pressed_ ? SF_PRESSED : 0) | (strain_found_ && strain_delta_ != 0 ? SF_STRAIN_OK : 0);
    s.press_count = press_count_;
    s.profile_id = m.profile_id;
    s.triggers = m.triggers;
    send(MSG_STATE, &s, sizeof(s));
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
    for (uint8_t i = 0; i < NUM_LEDS; i++) {
        leds[i] = CRGB(led_rgb_[i][0], led_rgb_[i][1], led_rgb_[i][2]);
        leds[i].nscale8_video(scale8v);
    }
    FastLED.show();
    leds_dirty_ = false;
}
