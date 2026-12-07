// Detent Dial motor task: SimpleFOC torque control driven by dd::Engine.
// Derived from SmartKnob motor_task.h (Copyright 2022 Scott Bezek, Apache 2.0).
// Modifications Copyright 2026 Baku Hashimoto, GPL-3.0-or-later.
#pragma once

#include <Arduino.h>
#include <SimpleFOC.h>

#include "dd_engine.h"
#include "upstream/configuration.h"
#include "upstream/logger.h"
#include "upstream/task.h"

struct MotorSnapshot {
    float angle, raw_angle, velocity, torque;
    int32_t index;
    uint8_t flags;
    uint8_t profile_id;
    uint16_t loop_hz;
    // For the display
    uint8_t profile_flags;
    float period, min_angle, max_angle;
};

struct MotorAck {
    uint8_t nonce;
    uint8_t status;
};

class MotorTask : public Task<MotorTask> {
    friend class Task<MotorTask>;

   public:
    MotorTask(const uint8_t task_core, Configuration& configuration);

    void setProfile(const dd::Profile& profile);  // acked through takeAck()
    void pulse(float amp, float ms, bool biphasic);
    void setGlobal(uint8_t id, float value);
    void runCalibration();
    void runDiagnosis();
    void setPress(float press) { press_ = press; }  // normalized press, from the comm task

    bool getSnapshot(MotorSnapshot& out);
    bool takeAck(MotorAck& out);
    void setLogger(Logger* logger) { logger_ = logger; }

   protected:
    void run();

   private:
    enum class CommandType : uint8_t { PROFILE, PULSE, GLOBAL, CALIBRATE, DIAGNOSE };
    struct Command {
        CommandType type;
        uint8_t id;
        float a, b;
        dd::Profile* profile;  // heap copy, freed by the motor task
    };

    Configuration& configuration_;
    QueueHandle_t queue_;
    QueueHandle_t snapshot_queue_;
    QueueHandle_t ack_queue_;
    Logger* logger_ = nullptr;
    char buf_[96];
    bool calibrated_ = false;
    volatile float press_ = 0;

    dd::Engine engine_;
    BLDCMotor motor = BLDCMotor(1);
    BLDCDriver6PWM driver = BLDCDriver6PWM(PIN_UH, PIN_UL, PIN_VH, PIN_VL, PIN_WH, PIN_WL);

    void calibrate();
    void diagnose();
    void log(const char* msg);
};
