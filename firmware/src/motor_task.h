// Detent Dial motor task: SimpleFOC torque control driven by dd::Engine.
// Derived from SmartKnob motor_task.h (Copyright 2022 Scott Bezek, Apache 2.0).
// Modifications Copyright 2026 Baku Hashimoto, MIT.
#pragma once

#include <Arduino.h>
#include <SimpleFOC.h>

#include "dd_engine.h"
#include "dd_load.h"
#include "feel_store.h"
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
    float hand;
    uint8_t triggers;
};

struct MotorAck {
    uint8_t nonce;
    uint8_t status;
};

class MotorTask : public Task<MotorTask> {
    friend class Task<MotorTask>;

   public:
    MotorTask(const uint8_t task_core, Configuration& configuration);

    void restore(const FeelFile& feel) { restore_ = &feel; }  // before begin(): start with a stored feel
    void setProfile(const dd::Profile& profile);  // acked through takeAck()
    void pulse(float amp, float ms, bool biphasic);
    void setForce(float torque, float hold_ms);
    void setTriggers(const dd::Trigger* list, size_t count);
    void setGlobal(uint8_t id, float value);
    void runCalibration();
    void runDiagnosis();
    void runRotorCalibration();   // spins the knob to measure inertia and drag, then stores them
    void saveRotorGlobals();
    float rotorGlobal(uint8_t i) const { return rotor_pub_[i < 3 ? i : 0]; }  // inertia, drag, drag per speed as the engine has them      // stores the rotor globals as they are set now
    void setPress(float press) { press_ = press; }  // normalized press, from the comm task

    float loadBetween(uint32_t from_us, uint32_t to_us) const { return load_.mean(from_us, to_us); }
    bool getSnapshot(MotorSnapshot& out);
    bool takeAck(MotorAck& out);
    void setLogger(Logger* logger) { logger_ = logger; }

   protected:
    void run();

   private:
    enum class CommandType : uint8_t { PROFILE, PULSE, FORCE, TRIGGERS, GLOBAL, CALIBRATE, DIAGNOSE, ROTOR, ROTOR_SAVE };
    struct Command {
        CommandType type;
        uint8_t id;
        float a, b;
        dd::Profile* profile;  // heap copy, freed by the motor task
        dd::Trigger* triggers; // heap copy of id items, freed by the motor task
    };

    Configuration& configuration_;
    dd::MotorLoad load_;
    QueueHandle_t queue_;
    QueueHandle_t snapshot_queue_;
    QueueHandle_t ack_queue_;
    Logger* logger_ = nullptr;
    char buf_[96];
    bool calibrated_ = false;
    const FeelFile* restore_ = nullptr;
    volatile float press_ = 0;
    volatile float rotor_pub_[3] = {0, 0, 0};
    void publishRotor();

    dd::Engine engine_;
    BLDCMotor motor = BLDCMotor(1);
#if DD_HARDWARE == 1
    BLDCDriver3PWM driver = BLDCDriver3PWM(PIN_INHA, PIN_INHB, PIN_INHC, PIN_INL_EN);
#else
    BLDCDriver6PWM driver = BLDCDriver6PWM(PIN_UH, PIN_UL, PIN_VH, PIN_VL, PIN_WH, PIN_WL);
#endif

    void initFOC(float zero_offset, Direction direction);
    bool powerOk();  // false while the torque has to stay off (driver fault, encoder lost)
    void calibrate();
    void diagnose();
    void measureRotor();
    bool spinAt(float target, float secs, float& mean_torque);
    void storeRotor();
    void log(const char* msg);
};
