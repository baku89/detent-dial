// The knob pushed over sideways, as a stick: smoothing and a small dead zone.
// Copyright 2026 Baku Hashimoto. MIT.
#pragma once
#include <math.h>

namespace dd {

// A 1 euro filter (Casiez, Roussel, Vogel, CHI 2012) over both axes at once: held still it
// smooths hard, so the reading does not tremble; moved fast it lets go, so it does not lag.
class TiltFilter {
   public:
    float out[2] = {0, 0};  // -1..1, never longer than 1

    // x, y: 1 = pushed all the way over. dt in seconds.
    void update(float x, float y, float dt) {
        if (!(dt > 0)) return;
        const float in[2] = {x, y};
        float kd = gain(SPEED_HZ, dt);
        for (int i = 0; i < 2; i++) {
            speed_[i] += ((in[i] - last_[i]) / dt - speed_[i]) * kd;
            last_[i] = in[i];
        }
        float k = gain(REST_HZ + HZ_PER_SPEED * hypotf(speed_[0], speed_[1]), dt);
        for (int i = 0; i < 2; i++) smooth_[i] += (in[i] - smooth_[i]) * k;
        // The dead zone is a circle, and the reading starts from 0 at its edge.
        float r = hypotf(smooth_[0], smooth_[1]);
        float len = r > DEAD ? fminf(1, (r - DEAD) / (1 - DEAD)) : 0;
        for (int i = 0; i < 2; i++) out[i] = len > 0 ? smooth_[i] / r * len : 0;
    }

   private:
    static constexpr float REST_HZ = 1.5f;       // cutoff when held still
    static constexpr float HZ_PER_SPEED = 3.0f;  // more cutoff per full tilt a second
    static constexpr float SPEED_HZ = 2.0f;      // cutoff of the speed itself
    static constexpr float DEAD = 0.06f;
    static float gain(float hz, float dt) { return dt / (dt + 1 / (6.2831853f * hz)); }
    float last_[2] = {0, 0}, speed_[2] = {0, 0}, smooth_[2] = {0, 0};
};

// The same kind of filter for the press that is reported to the host: a bright LED puts noise on it.
// The press itself is decided on the unfiltered value, so its click comes no later.
class PressFilter {
   public:
    float out = 0;
    void update(float x, float dt) {
        if (!(dt > 0)) return;
        speed_ += ((x - last_) / dt - speed_) * gain(2, dt);
        last_ = x;
        out += (x - out) * gain(2.5f + fabsf(speed_), dt);
    }

   private:
    static float gain(float hz, float dt) { return dt / (dt + 1 / (6.2831853f * hz)); }
    float last_ = 0, speed_ = 0;
};

}  // namespace dd
