// What the motor drew over the last few milliseconds. Copyright 2026 Baku Hashimoto. MIT.
//
// On the Detent Dial v0.1 board the supply current of the motor shifts the reference of the strain gauges:
// all four beams read off by the same, as if the knob were pressed. The current follows the output times
// the winding current, so for a knob that is held it grows with the square of the output.
#pragma once
#include <math.h>
#include <stdint.h>

namespace dd {

class MotorLoad {
   public:
    // The motor task, every loop. u: output -1..1, velocity: rad/s, us: micros().
    void add(float u, float velocity, uint32_t us) {
        uint32_t i = next_;
        load_[i % SIZE] = u * (u - BACK_EMF * velocity);
        at_[i % SIZE] = us;
        next_ = i + 1;
    }
    // The mean from one time to another, 1 = full output on a knob held still. Another task may call it.
    float mean(uint32_t from, uint32_t to) const {
        float sum = 0;
        int n = 0;
        for (int k = 0; k < SIZE; k++)
            if (at_[k] - from <= to - from) {
                sum += load_[k];
                n++;
            }
        return n ? sum / n : 0;
    }

    static constexpr float BACK_EMF = 0.007f;  // output per rad/s: 273 KV on 5 V

   private:
    static const int SIZE = 96;  // 24 ms at 4 kHz
    volatile float load_[SIZE] = {};
    volatile uint32_t at_[SIZE] = {};
    volatile uint32_t next_ = 0;
};

}  // namespace dd
