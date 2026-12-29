// Detent Dial motor task: SimpleFOC torque control driven by dd::Engine.
// Derived from SmartKnob motor_task.cpp (Copyright 2022 Scott Bezek, Apache 2.0);
// calibrate() is upstream code. Modifications Copyright 2026 Baku Hashimoto, MIT.
#include "motor_task.h"

#include "rotor_store.h"

#include "upstream/motors/motor_config.h"
#if DD_HARDWARE == 1
#include "mt6826_sensor.h"
#else
#include "upstream/mt6701_sensor.h"
#endif
#include "upstream/util.h"

#if DD_HARDWARE == 1
static MT6826Sensor encoder;
#else
static MT6701Sensor encoder = MT6701Sensor();
#endif
static const uint32_t LOOP_PERIOD_US = 250;

// Open-loop drive for calibration and diagnosis. Upstream used the full FOC_VOLTAGE_LIMIT,
// which holds the full stall current for seconds and browns out the USB supply here.
// Normal operation never goes above torque_limit 0.5 of it either.
static const float CALIBRATION_VOLTAGE = FOC_VOLTAGE_LIMIT * 0.4f;

MotorTask::MotorTask(const uint8_t task_core, Configuration& configuration)
    : Task("Motor", 6000, 1, task_core), configuration_(configuration) {
    queue_ = xQueueCreate(8, sizeof(Command));
    snapshot_queue_ = xQueueCreate(1, sizeof(MotorSnapshot));
    ack_queue_ = xQueueCreate(8, sizeof(MotorAck));
    assert(queue_ != NULL && snapshot_queue_ != NULL && ack_queue_ != NULL);
}

// Simple FOC 2.3 takes the calibration from the fields, 2.2 from the arguments.
void MotorTask::initFOC(float zero_offset, Direction direction) {
#if DD_HARDWARE == 1
    motor.zero_electric_angle = zero_offset;
    motor.sensor_direction = direction;
    motor.initFOC();
#else
    motor.initFOC(zero_offset, direction);
#endif
}

bool MotorTask::powerOk() {
#if DD_HARDWARE == 1
    // The line is shared by the driver and the supply switch, which pulls it while it limits the current.
    static const uint32_t FAULT_MS = 3, RETRY_MS = 500;
    static uint32_t good_ms = 0, bad_ms = 0;
    static bool off = false;
    uint32_t ms = millis();
    bool encoder_ok = encoder.ok();
    if (digitalRead(PIN_MOT_FAULT) && encoder_ok) good_ms = ms;
    else bad_ms = ms;
    if (!off && (!encoder_ok || ms - good_ms >= FAULT_MS)) {
        off = true;
        log(encoder_ok ? "Motor: driver fault or supply over the limit, torque off" : "Motor: encoder lost, torque off");
    } else if (off && ms - bad_ms >= RETRY_MS) {
        off = false;
        log("Motor: torque is back");
    }
    return !off;
#else
    return true;
#endif
}

void MotorTask::run() {
#if DD_HARDWARE == 1
    pinMode(PIN_MOT_FAULT, INPUT);
    digitalWrite(PIN_ENC_CAL_EN, LOW);
    pinMode(PIN_ENC_CAL_EN, OUTPUT);
    digitalWrite(PIN_INL_EN, LOW);  // outputs off while the supply comes up
    pinMode(PIN_INL_EN, OUTPUT);
    digitalWrite(PIN_MOT_EN, HIGH);
    pinMode(PIN_MOT_EN, OUTPUT);
    delay(50);
#endif
    driver.voltage_power_supply = 5;
    driver.init();
    encoder.init();

    motor.linkDriver(&driver);
    motor.controller = MotionControlType::torque;
    motor.voltage_limit = FOC_VOLTAGE_LIMIT;
    motor.velocity_limit = 10000;
    motor.linkSensor(&encoder);
    motor.LPF_velocity.Tf = 0.002f;
    motor.init();

    encoder.update();
    delay(10);

    PB_PersistentConfiguration c = configuration_.get();
    calibrated_ = c.motor.calibrated;
    motor.pole_pairs = c.motor.calibrated ? c.motor.pole_pairs : 7;
    initFOC(c.motor.zero_electrical_offset, c.motor.direction_cw ? Direction::CW : Direction::CCW);
    {
        RotorModel rm;
        if (loadRotor(rm, nullptr)) {
            engine_.setGlobal(dd::G_ROTOR_INERTIA, rm.inertia);
            engine_.setGlobal(dd::G_ROTOR_DRAG, rm.drag);
            engine_.setGlobal(dd::G_ROTOR_DRAG_SPEED, rm.drag_speed);
            snprintf(buf_, sizeof(buf_), "Rotor: inertia %.5f, drag %.4f + %.5f per rad/s (stored)", rm.inertia, rm.drag, rm.drag_speed);
        } else {
            snprintf(buf_, sizeof(buf_), "Rotor: no stored measurement, using defaults");
        }
        log(buf_);
        publishRotor();
    }
    if (calibrated_) {
        snprintf(buf_, sizeof(buf_), "Motor calibration: pole pairs %d, offset %.2f, %s", (int)motor.pole_pairs,
                 c.motor.zero_electrical_offset, c.motor.direction_cw ? "CW" : "CCW");
        log(buf_);
    } else {
        log("Motor is not calibrated: torque is off until calibration runs");
    }

    if (restore_) {  // the feel a host set last, stored on FFat (see feel_store.h)
        for (uint8_t i = 0; i < FEEL_GLOBALS; i++)
            if (restore_->globals_set & (1u << i)) engine_.setGlobal(i, restore_->globals[i]);
    }
    bool restored = false;
    if (restore_ && restore_->has_profile) {
#if SK_INVERT_ROTATION
        restored = engine_.setProfile(restore_->profile, -motor.shaft_angle);
#else
        restored = engine_.setProfile(restore_->profile, motor.shaft_angle);
#endif
        log(restored ? "Feel: the last profile is back" : "Feel: the stored profile was rejected");
    }
    if (!restored) {
        // Something to feel before a host connects: 24 soft detents per turn.
        dd::Profile* p = new dd::Profile();
        memset(p, 0, sizeof(*p));
        p->h.initial_angle = 0;
        p->h.period = _2PI / 24;
        p->h.strength = 0.35f;
        p->h.click_amp = 0.15f;
        p->h.click_ms = 4;
        p->h.viscous = 0.004f;
        p->h.table_len = 64;
        for (int i = 0; i < 64; i++) p->table[i] = (int8_t)lroundf(-127 * sinf(_2PI * i / 64));
#if SK_INVERT_ROTATION
        engine_.setProfile(*p, -motor.shaft_angle);
#else
        engine_.setProfile(*p, motor.shaft_angle);
#endif
        delete p;
    }

    uint32_t last_micros = micros();
    uint32_t last_publish = 0;
    uint32_t last_yield = 0;
    uint32_t rate_window_start = millis();
    uint32_t rate_count = 0;
    uint16_t loop_hz = 0;

    while (1) {
        motor.loopFOC();

        Command command;
        if (xQueueReceive(queue_, &command, 0) == pdTRUE) {
#if SK_INVERT_ROTATION
            float user_angle = -motor.shaft_angle;
#else
            float user_angle = motor.shaft_angle;
#endif
            switch (command.type) {
                case CommandType::PROFILE: {
                    bool ok = engine_.setProfile(*command.profile, user_angle);
                    MotorAck ack = {command.profile->h.nonce, (uint8_t)(ok ? 0 : 1)};
                    delete command.profile;
                    xQueueSend(ack_queue_, &ack, 0);
                    if (!ok) log("Rejected invalid profile");
                    break;
                }
                case CommandType::PULSE:
                    engine_.pulse(command.a, command.b, command.id != 0);
                    break;
                case CommandType::FORCE:
                    engine_.setForce(command.a, command.b);
                    break;
                case CommandType::TRIGGERS:
                    engine_.setTriggers(command.triggers, command.id);
                    delete[] command.triggers;
                    break;
                case CommandType::GLOBAL:
                    engine_.setGlobal(command.id, command.a);
                    publishRotor();
                    break;
                case CommandType::ROTOR:
                    if (calibrated_) measureRotor();
                    else log("Rotor: calibrate the motor first");
                    last_micros = micros();
                    break;
                case CommandType::ROTOR_SAVE:
                    storeRotor();
                    last_micros = micros();
                    break;
                case CommandType::DIAGNOSE:
                    diagnose();
                    last_micros = micros();
                    break;
                case CommandType::CALIBRATE:
                    calibrate();
                    if (motor.controller != MotionControlType::torque) {
                        // calibrate() bailed out half way: go back to the stored calibration
                        PB_PersistentConfiguration pc = configuration_.get();
                        motor.controller = MotionControlType::torque;
                        motor.voltage_limit = FOC_VOLTAGE_LIMIT;
                        motor.pole_pairs = pc.motor.calibrated ? pc.motor.pole_pairs : 7;
                        initFOC(pc.motor.zero_electrical_offset, pc.motor.direction_cw ? Direction::CW : Direction::CCW);
                        log("Calibration failed; previous calibration restored");
                    }
                    last_micros = micros();
                    break;
            }
        }

        uint32_t now = micros();
        float dt = (now - last_micros) * 1e-6f;
        last_micros = now;
        if (dt <= 0 || dt > 0.02f) dt = 0.001f;

#if SK_INVERT_ROTATION
        float angle = -motor.shaft_angle;
        float velocity = -motor.shaft_velocity;
#else
        float angle = motor.shaft_angle;
        float velocity = motor.shaft_velocity;
#endif
        engine_.setPress(press_);
        float torque = engine_.update(angle, velocity, dt);
        if (!calibrated_ || !powerOk()) torque = 0;
        float volts = torque * FOC_VOLTAGE_LIMIT;
#if SK_INVERT_ROTATION
        volts = -volts;
#endif
        motor.move(volts);
        load_.add(torque, velocity, now);

        rate_count++;
        uint32_t ms = millis();
        if (ms - rate_window_start >= 1000) {
            loop_hz = rate_count * 1000 / (ms - rate_window_start);
            rate_count = 0;
            rate_window_start = ms;
        }
        if (ms - last_publish >= 2) {
            MotorSnapshot s = {
                engine_.angle(),
                engine_.rawAngle(),
                engine_.resting() ? 0.0f : velocity,
                torque,
                engine_.index(),
                (uint8_t)(engine_.flags() | (calibrated_ ? dd::SF_CALIBRATED : 0) | (engine_.resting() ? dd::SF_RESTING : 0)),
                engine_.profile().h.profile_id,
                loop_hz,
                engine_.profile().h.flags,
                engine_.profile().h.period,
                engine_.profile().h.min_angle,
                engine_.profile().h.max_angle,
                engine_.hand(),
                engine_.triggers(),
            };
            xQueueOverwrite(snapshot_queue_, &s);
            last_publish = ms;
        }

        // Run at about 4 kHz: the shorter the loop delay, the stiffer the detents can be
        // before they start to oscillate. Core 1 is dedicated to this task.
        while (micros() - now < LOOP_PERIOD_US) {}
        if (ms != last_yield) {  // let the idle task run once per tick
            last_yield = ms;
            if ((ms & 0x3F) == 0) delay(1);
        }
    }
}

void MotorTask::setProfile(const dd::Profile& profile) {
    Command command = {CommandType::PROFILE, 0, 0, 0, new dd::Profile(profile)};
    if (xQueueSend(queue_, &command, pdMS_TO_TICKS(50)) != pdTRUE) delete command.profile;
}

void MotorTask::pulse(float amp, float ms, bool biphasic) {
    Command command = {CommandType::PULSE, (uint8_t)biphasic, amp, ms, nullptr};
    xQueueSend(queue_, &command, 0);
}

void MotorTask::setForce(float torque, float hold_ms) {
    Command command = {CommandType::FORCE, 0, torque, hold_ms, nullptr};
    xQueueSend(queue_, &command, 0);
}

void MotorTask::setTriggers(const dd::Trigger* list, size_t count) {
    if (count > dd::MAX_TRIGGERS) count = dd::MAX_TRIGGERS;
    dd::Trigger* copy = new dd::Trigger[count ? count : 1];
    memcpy(copy, list, count * sizeof(dd::Trigger));
    Command command = {CommandType::TRIGGERS, (uint8_t)count, 0, 0, nullptr, copy};
    if (xQueueSend(queue_, &command, pdMS_TO_TICKS(50)) != pdTRUE) delete[] copy;
}

void MotorTask::setGlobal(uint8_t id, float value) {
    Command command = {CommandType::GLOBAL, id, value, 0, nullptr};
    xQueueSend(queue_, &command, pdMS_TO_TICKS(50));
}

void MotorTask::runDiagnosis() {
    Command command = {CommandType::DIAGNOSE, 0, 0, 0, nullptr};
    xQueueSend(queue_, &command, pdMS_TO_TICKS(50));
}

// Drives the motor open loop through electrical revolutions and logs what the encoder
// sees, to tell apart a dead phase, a slipping rotor and a bad magnet reading.
void MotorTask::diagnose() {
    log("Diagnosis: do not touch the knob");
    Direction saved_dir = (Direction)motor.sensor_direction;
    float saved_zero = motor.zero_electric_angle;
    int saved_pp = motor.pole_pairs;
    motor.controller = MotionControlType::angle_openloop;
    motor.pole_pairs = 1;
    motor.zero_electric_angle = 0;
    motor.sensor_direction = Direction::CW;
    motor.voltage_limit = CALIBRATION_VOLTAGE;
    float a = 0;
    for (int i = 0; i < 500; i++) { encoder.update(); motor.move(a); delay(1); }
    float prev = encoder.getAngle();
    float start = prev;
    for (int step = 1; step <= 28; step++) {  // 7 electrical revolutions in quarter turns
        float target = step * _PI_2;
        for (; a < target; a += 0.01f) { encoder.update(); motor.move(a); delay(1); }
        for (int i = 0; i < 150; i++) { encoder.update(); motor.move(a); delay(1); }
        float now = encoder.getAngle();
        snprintf(buf_, sizeof(buf_), "e=%5.0fdeg enc=%8.2fdeg step=%+7.2fdeg", degrees(a), degrees(now - start), degrees(now - prev));
        log(buf_);
        prev = now;
        delay(15);
    }
    snprintf(buf_, sizeof(buf_), "Total %.1f deg for 7 electrical turns (7 pole pairs would give 360)", degrees(prev - start));
    log(buf_);
    motor.voltage_limit = 0;
    motor.move(a);
    motor.controller = MotionControlType::torque;
    motor.voltage_limit = FOC_VOLTAGE_LIMIT;
    motor.pole_pairs = saved_pp;
    motor.zero_electric_angle = saved_zero;
    motor.sensor_direction = saved_dir;
}

void MotorTask::runRotorCalibration() {
    Command command = {CommandType::ROTOR, 0, 0, 0, nullptr};
    xQueueSend(queue_, &command, pdMS_TO_TICKS(50));
}

void MotorTask::saveRotorGlobals() {
    Command command = {CommandType::ROTOR_SAVE, 0, 0, 0, nullptr};
    xQueueSend(queue_, &command, pdMS_TO_TICKS(50));
}

void MotorTask::publishRotor() {
    rotor_pub_[0] = engine_.global(dd::G_ROTOR_INERTIA);
    rotor_pub_[1] = engine_.global(dd::G_ROTOR_DRAG);
    rotor_pub_[2] = engine_.global(dd::G_ROTOR_DRAG_SPEED);
}

void MotorTask::storeRotor() {
    publishRotor();
    bool ok = saveRotor(engine_.global(dd::G_ROTOR_INERTIA), engine_.global(dd::G_ROTOR_DRAG), engine_.global(dd::G_ROTOR_DRAG_SPEED), nullptr);
    snprintf(buf_, sizeof(buf_), "Rotor: inertia %.5f, drag %.4f + %.5f per rad/s %s", engine_.global(dd::G_ROTOR_INERTIA),
             engine_.global(dd::G_ROTOR_DRAG), engine_.global(dd::G_ROTOR_DRAG_SPEED), ok ? "stored" : "NOT stored");
    log(buf_);
}

// Holds a speed with a small PI loop for `secs` and returns the mean torque (output
// units) over the second half. False if the speed was not reached (a hand on the knob).
bool MotorTask::spinAt(float target, float secs, float& mean_torque) {
    float integ = 0, sum = 0, vsum = 0;
    int n = 0;
    uint32_t start = micros(), last = start;
    while (true) {
        motor.loopFOC();
        uint32_t now = micros();
        float dt = (now - last) * 1e-6f;
        last = now;
        float t = (now - start) * 1e-6f;
        if (t > secs) break;
        float err = target - motor.shaft_velocity;
        integ = constrain(integ + 0.4f * err * dt, -0.3f, 0.3f);
        float tq = constrain(0.03f * err + integ, -0.3f, 0.3f);
        motor.move(tq * FOC_VOLTAGE_LIMIT);
        if (t > secs * 0.5f) { sum += tq; vsum += motor.shaft_velocity; n++; }
        delayMicroseconds(250);
    }
    if (n == 0) return false;
    mean_torque = sum / n;
    return fabsf(vsum / n - target) < 0.15f * fabsf(target);
}

// Measures the rotor: the torque needed to hold two speeds in both directions gives the
// drag and how it grows with speed; the time to coast down from the faster speed, against
// that drag, gives the inertia. Everything is in output torque units.
void MotorTask::measureRotor() {
    log("Rotor: measuring, the knob spins by itself. Do not touch it");
    static const float V1 = 4, V2 = 12;
    float d1 = 0, d2 = 0, inertia_sum = 0;
    int inertia_n = 0;
    bool ok = true;
    for (int dir = 1; dir >= -1 && ok; dir -= 2) {
        float t1 = 0, t2 = 0;
        ok = spinAt(dir * V1, 1.6f, t1) && spinAt(dir * V2, 1.6f, t2);
        if (!ok) break;
        d1 += fabsf(t1) * 0.5f;
        d2 += fabsf(t2) * 0.5f;
        // Coast down with the motor off: from 0.75 V2 to 0.4 V2.
        float v_hi = 0.75f * V2, v_lo = 0.4f * V2;
        float t_hi = -1, t_lo = -1;
        uint32_t start = micros();
        while (micros() - start < 3000000) {
            motor.loopFOC();
            motor.move(0);
            float v = fabsf(motor.shaft_velocity);
            float t = (micros() - start) * 1e-6f;
            if (t_hi < 0 && v < v_hi) t_hi = t;
            if (t_hi >= 0 && v < v_lo) { t_lo = t; break; }
            delayMicroseconds(250);
        }
        if (t_lo > t_hi && t_hi >= 0) {
            // Filled in below once the drag is known: keep the time only.
            inertia_sum += t_lo - t_hi;
            inertia_n++;
        }
        for (int i = 0; i < 1200; i++) { motor.loopFOC(); motor.move(0); delayMicroseconds(250); }
    }
    motor.move(0);
    if (!ok || inertia_n == 0) {
        log("Rotor: FAILED, the knob did not reach the speed (is something touching it?). Nothing changed");
        return;
    }
    float slope = (d2 - d1) / (V2 - V1);
    if (slope < 0) slope = 0;
    float drag = d1 - slope * V1;
    if (drag < 0) drag = 0;
    // J dv/dt = -(drag + slope v)  =>  time from v_hi to v_lo = J/slope * ln((drag + slope v_hi) / (drag + slope v_lo))
    float t_coast = inertia_sum / inertia_n;
    float v_hi = 0.75f * V2, v_lo = 0.4f * V2;
    float inertia = slope > 1e-5f ? t_coast * slope / logf((drag + slope * v_hi) / (drag + slope * v_lo))
                                  : t_coast * drag / (v_hi - v_lo);
    snprintf(buf_, sizeof(buf_), "Rotor: hold %.0f rad/s %.4f, %.0f rad/s %.4f, coast %.3f s", V1, d1, V2, d2, t_coast);
    log(buf_);
    if (!(inertia > 1e-5f && inertia < 0.02f) || !(d1 > 0.002f && d1 < 0.3f)) {
        log("Rotor: FAILED, the result is out of range. Nothing changed");
        return;
    }
    engine_.setGlobal(dd::G_ROTOR_INERTIA, inertia);
    engine_.setGlobal(dd::G_ROTOR_DRAG, drag);
    engine_.setGlobal(dd::G_ROTOR_DRAG_SPEED, slope);
    storeRotor();
}

void MotorTask::runCalibration() {
    Command command = {CommandType::CALIBRATE, 0, 0, 0, nullptr};
    xQueueSend(queue_, &command, pdMS_TO_TICKS(50));
}

bool MotorTask::getSnapshot(MotorSnapshot& out) { return xQueuePeek(snapshot_queue_, &out, 0) == pdTRUE; }

bool MotorTask::takeAck(MotorAck& out) { return xQueueReceive(ack_queue_, &out, 0) == pdTRUE; }

void MotorTask::log(const char* msg) {
    if (logger_ != nullptr) logger_->log(msg);
}

void MotorTask::calibrate() {
    // SimpleFOC is supposed to be able to determine this automatically (if you omit params to initFOC), but
    // it seems to have a bug (or I've misconfigured it) that gets both the offset and direction very wrong!
    // So this value is based on experimentation.
    // TODO: dig into SimpleFOC calibration and find/fix the issue

    log("\n\n\nStarting calibration, please DO NOT TOUCH MOTOR until complete!");
    delay(1000);

    motor.controller = MotionControlType::angle_openloop;
    motor.pole_pairs = 1;
    initFOC(0, Direction::CW);

    float a = 0;

    motor.voltage_limit = CALIBRATION_VOLTAGE;
    motor.move(a);

    // #### Determine direction motor rotates relative to angle sensor
    for (uint8_t i = 0; i < 200; i++) {
        encoder.update();
        motor.move(a);
        delay(1);
    }
    float start_sensor = encoder.getAngle();

    for (; a < 3 * _2PI; a += 0.01) {
        encoder.update();
        motor.move(a);
        delay(1);
    }

    for (uint8_t i = 0; i < 200; i++) {
        encoder.update();
        delay(1);
    }
    float end_sensor = encoder.getAngle();


    motor.voltage_limit = 0;
    motor.move(a);

    log("");

    float movement_angle = fabsf(end_sensor - start_sensor);
    if (movement_angle < radians(30) || movement_angle > radians(180)) {
        snprintf(buf_, sizeof(buf_), "ERROR! Unexpected sensor change: start=%.2f end=%.2f", start_sensor, end_sensor);
        log(buf_);
        return;
    }

    log("Sensor measures positive for positive motor rotation:");
    if (end_sensor > start_sensor) {
        log("YES, Direction=CW");
        initFOC(0, Direction::CW);
    } else {
        log("NO, Direction=CCW");
        initFOC(0, Direction::CCW);
    }
    snprintf(buf_, sizeof(buf_), "  (start was %.1f, end was %.1f)", start_sensor, end_sensor);
    log(buf_);


    // #### Determine pole-pairs
    // Rotate 20 electrical revolutions and measure mechanical angle traveled, to calculate pole-pairs
    uint8_t electrical_revolutions = 20;
    snprintf(buf_, sizeof(buf_), "Going to measure %d electrical revolutions...", electrical_revolutions);
    log(buf_);
    motor.voltage_limit = CALIBRATION_VOLTAGE;
    motor.move(a);
    log("Going to electrical zero...");
    float destination = a + _2PI;
    for (; a < destination; a += 0.03) {
        encoder.update();
        motor.move(a);
        delay(1);
    }
    log("pause..."); // Let momentum settle...
    for (uint16_t i = 0; i < 1000; i++) {
        encoder.update();
        delay(1);
    }
    log("Measuring...");

    start_sensor = motor.sensor_direction * encoder.getAngle();
    destination = a + electrical_revolutions * _2PI;
    for (; a < destination; a += 0.03) {
        encoder.update();
        motor.move(a);
        delay(1);
    }
    for (uint16_t i = 0; i < 1000; i++) {
        encoder.update();
        motor.move(a);
        delay(1);
    }
    end_sensor = motor.sensor_direction * encoder.getAngle();
    motor.voltage_limit = 0;
    motor.move(a);

    if (fabsf(motor.shaft_angle - motor.target) > 1 * PI / 180) {
        log("ERROR: motor did not reach target!");
        return;
    }

    float electrical_per_mechanical = electrical_revolutions * _2PI / (end_sensor - start_sensor);
    snprintf(buf_, sizeof(buf_), "Electrical angle / mechanical angle (i.e. pole pairs) = %.2f", electrical_per_mechanical);
    log(buf_);

    if (electrical_per_mechanical < 3 || electrical_per_mechanical > 12) {
        snprintf(buf_, sizeof(buf_), "ERROR! Unexpected calculated pole pairs: %.2f", electrical_per_mechanical);
        log(buf_);
        return;
    }

    int measured_pole_pairs = (int)round(electrical_per_mechanical);
    snprintf(buf_, sizeof(buf_), "Pole pairs set to %d", measured_pole_pairs);
    log(buf_);

    delay(1000);


    // #### Determine mechanical offset to electrical zero
    // Measure mechanical angle at every electrical zero for several revolutions
    motor.voltage_limit = CALIBRATION_VOLTAGE;
    motor.move(a);
    float offset_x = 0;
    float offset_y = 0;
    float destination1 = (floor(a / _2PI) + measured_pole_pairs / 2.) * _2PI;
    float destination2 = (floor(a / _2PI)) * _2PI;
    for (; a < destination1; a += 0.4) {
        motor.move(a);
        delay(100);
        for (uint8_t i = 0; i < 100; i++) {
            encoder.update();
            delay(1);
        }
        float real_electrical_angle = _normalizeAngle(a);
        float measured_electrical_angle = _normalizeAngle( (float)(motor.sensor_direction * measured_pole_pairs) * encoder.getMechanicalAngle()  - 0);

        float offset_angle = measured_electrical_angle - real_electrical_angle;
        offset_x += cosf(offset_angle);
        offset_y += sinf(offset_angle);

        snprintf(buf_, sizeof(buf_), "%.2f, %.2f, %.2f", degrees(real_electrical_angle), degrees(measured_electrical_angle), degrees(_normalizeAngle(offset_angle)));
        log(buf_);
    }
    for (; a > destination2; a -= 0.4) {
        motor.move(a);
        delay(100);
        for (uint8_t i = 0; i < 100; i++) {
            encoder.update();
            delay(1);
        }
        float real_electrical_angle = _normalizeAngle(a);
        float measured_electrical_angle = _normalizeAngle( (float)(motor.sensor_direction * measured_pole_pairs) * encoder.getMechanicalAngle()  - 0);

        float offset_angle = measured_electrical_angle - real_electrical_angle;
        offset_x += cosf(offset_angle);
        offset_y += sinf(offset_angle);

        snprintf(buf_, sizeof(buf_), "%.2f, %.2f, %.2f", degrees(real_electrical_angle), degrees(measured_electrical_angle), degrees(_normalizeAngle(offset_angle)));
        log(buf_);
    }
    motor.voltage_limit = 0;
    motor.move(a);

    float avg_offset_angle = atan2f(offset_y, offset_x);


    // #### Apply settings
    motor.pole_pairs = measured_pole_pairs;
    motor.zero_electric_angle = avg_offset_angle + _3PI_2;
    motor.voltage_limit = FOC_VOLTAGE_LIMIT;
    motor.controller = MotionControlType::torque;

    log("");
    log("RESULTS:");
    snprintf(buf_, sizeof(buf_), "  ZERO_ELECTRICAL_OFFSET: %.2f", motor.zero_electric_angle);
    log(buf_);
    if (motor.sensor_direction == Direction::CW) {
        log("  FOC_DIRECTION: Direction::CW");
    } else {
        log("  FOC_DIRECTION: Direction::CCW");
    }
    snprintf(buf_, sizeof(buf_), "  MOTOR_POLE_PAIRS: %d", motor.pole_pairs);
    log(buf_);

    log("");
    log("Saving to persistent configuration...");
    PB_MotorCalibration calibration = {
        .calibrated = true,
        .zero_electrical_offset = motor.zero_electric_angle,
        .direction_cw = motor.sensor_direction == Direction::CW,
        .pole_pairs = motor.pole_pairs,
    };
    if (configuration_.setMotorCalibrationAndSave(calibration)) {
        log("Success!");
    }
    calibrated_ = true;
}
