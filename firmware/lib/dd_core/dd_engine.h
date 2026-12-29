// Detent Dial haptic engine: turns (angle, velocity) into a torque command.
// Portable C++ (no Arduino dependency) so it can be unit-tested on the host.
// web/src/engine.ts is a line-by-line port used by the browser simulator.
// Copyright 2026 Baku Hashimoto. MIT.
#pragma once
#include "dd_protocol.h"

namespace dd {

struct Profile {
    ProfileHeader h;
    int8_t table[MAX_TABLE];
};

class Engine {
   public:
    Engine();

    void setGlobal(uint8_t id, float value);
    float global(uint8_t id) const { return id < G_COUNT ? g_[id] : 0; }

    // raw_angle: current absolute angle in the user frame. Returns false (and keeps the
    // previous profile) when the profile is invalid.
    bool setProfile(const Profile& p, float raw_angle);
    const Profile& profile() const { return p_; }

    // Biphasic: +amp for the first half, -amp for the second. Monophasic: amp throughout.
    void pulse(float amp, float ms, bool biphasic = true);
    void setForce(float torque, float hold_ms);
    void setTriggers(const Trigger* list, size_t count);
    uint8_t triggers() const { return trigger_byte_; }
    void setPress(float press) { press_ = press; }

    // One control tick. Returns the torque ratio (-1..1), already scaled by G_TORQUE_LIMIT.
    float update(float raw_angle, float velocity, float dt);

    float angle() const { return value_angle_; }
    bool resting() const { return resting_; }
    // Estimated torque from the hand, signed like the motor torque (a finger braking a
    // knob that turns in + reads negative). Output units, i.e. after torque_limit.
    float hand() const { return hand_; }  // the reported angle is being held still
    float rawAngle() const { return theta_; }
    int32_t index() const { return index_; }
    uint8_t flags() const { return flags_; }

    // Landscape torque at a value angle, before strength limiting (for tests and plots).
    float tableTorque(float angle, float* slope = nullptr) const;
    float rotorDrag(float w) const;

   private:
    Profile p_;
    float g_[G_COUNT];
    float origin_ = 0;       // raw angle that maps to 0
    float theta_ = 0;        // raw - origin
    float theta_e_ = 0;      // theta after backlash
    float value_angle_ = 0;
    bool resting_ = false;
    float rest_time_ = 0, rest_value_ = 0, rest_band_ = 0, rest_offset_ = 0;
    float rest_tv_ = 0, rest_target_ = 0, rest_ease_ = 0.06f;
    bool wall_armed_ = true;
    float hand_ = 0, last_out_ = 0;
    float wall_cooldown_ = 0;
    int end_latch_ = 0;
    bool end_rested_ = false;
    float end_latch_t_ = 0;
    int32_t index_ = 0;
    uint8_t flags_ = 0;
    float max_table_slope_ = 0;
    // The table as torque ratios, its steep restoring stretches cut down to the stiffness cap (see limitTable).
    float lim_[MAX_TABLE] = {};
    // Rest map (see restMap): from each sample, how far downhill the landscape stops pushing, in samples, right and left.
    float stop_right_[MAX_TABLE] = {};
    float stop_left_[MAX_TABLE] = {};
    void limitTable();
    void restMap();
    bool restPoint(float from, float* out) const;
    bool has_origin_ = false;

    int wall_ = 0;           // -1 at min, +1 at max, 0 free
    float entry_speed_ = 0;

    static const int PULSES = 3;
    struct Pulse {
        float amp = 0, total = 0, t = 0;
        bool biphasic = true;
    } pulses_[PULSES];

    float force_ = 0, force_target_ = 0, force_time_ = 0;
    Trigger triggers_[MAX_TRIGGERS];
    int32_t trigger_k_[MAX_TRIGGERS];
    uint8_t trigger_count_ = 0, trigger_byte_ = 0;
    bool trigger_init_ = false;

    float last_velocity_ = 0, accel_ = 0, feel_velocity_ = 0;
    float friction_anchor_ = 0;
    float assist_anchor_ = 0;  // where the knob rested, for the assist from rest
    float assist_dir_ = 0;
    float assist_hold_ = 0;    // s the assist from rest stays on
    float fly_w_ = 0;        // free-wheel speed, rad/s
    float fly_lag_ = 0;      // time the knob has been held back
    float fly_land_ = 0;     // s the wheel has crawled on to a detent (0: not landing)
    float fly_land_target_ = 0;  // index of the detent it lands on
    float mass_x_ = 0, mass_w_ = 0;  // virtual inertia: the wheel's angle (raw) and speed
    bool mass_on_ = false;
    float jog_v_ = 0;        // smoothed speed of the knob that sets the jog gain
    float jog_g_ = 1;        // value per knob angle now
    float last_raw_ = 0;
    bool tooth_armed_ = false;  // loose gear: the teeth were apart, so the next touch knocks
    bool engaged_ = true;    // the backlash play is taken up (the landscape pushes in full)
    float press_ = 0;        // normalized press from the strain gauge
    float drive_i_ = 0;      // integral of the drive
    float buzz_phase_ = 0;
    float idle_ewma_ = 0, idle_time_ = 0;

    float guard_scale_ = 1, guard_t_ = 0;
    float supply_ms_ = 0;  // mean square of the motor current the torque asks for (supply budget)
    int guard_dir_ = 0, guard_count_ = 0;
};

}  // namespace dd
