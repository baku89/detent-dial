// When the knob counts as pressed. Copyright 2026 Baku Hashimoto. MIT.
// PressDetector is the same in web/src/lib/press.ts: change both. (No TwistGuard there: the simulated hand does not lean.)
#pragma once
#include <math.h>
#include <stdint.h>

namespace dd {

// How much harder a press has to be while the hand turns the knob. Twisting against a detent leans on the
// knob: recorded by hand, it reads 0.7 to 1.2 of a press, where a real one reads 1.3 to 4. So the threshold
// goes up with the torque the hand works against and with the speed, at once, and comes back over
// RELEASE_S once the detent is passed: the hand is still leaning then. A click of the motor is too short to count.
class TwistGuard {
   public:
    float factor = 1;  // on the threshold

    // torque: motor output, ratio. speed: rad/s. dt in seconds.
    void update(float torque, float speed, float dt) {
        if (!(dt > 0)) return;
        torque_ += (torque - torque_) * dt / (dt + SMOOTH_S);
        speed_ += (speed - speed_) * dt / (dt + SMOOTH_S);
        float want = 1 + fminf(MOST, PER_TORQUE * fabsf(torque_) + PER_SPEED * fabsf(speed_));
        factor = fmaxf(want, factor + (want - factor) * dt / (dt + RELEASE_S));
    }

   private:
    static constexpr float SMOOTH_S = 0.03f, RELEASE_S = 0.25f;
    static constexpr float PER_TORQUE = 6, PER_SPEED = 0.15f, MOST = 1.5f;
    float torque_ = 0, speed_ = 0;
};

// Down above the threshold, up below half of it. A finger that taps fast does not come up that
// far, so a quick dip and push while it is down counts as another press (AGAIN), and so does
// a quick push short of the threshold right after it came up. The dip is relative to how
// hard the finger was pushing, and whatever is slow is only the finger settling: the knob stays
// pressed, so a long press is not cut in two.
class PressDetector {
   public:
    enum Event : uint8_t { NONE, DOWN, UP, AGAIN };
    bool pressed = false;

    // confirm: readings in a row that have to agree.
    explicit PressDetector(uint8_t confirm) : confirm_(confirm) {}

    // guard: TwistGuard::factor, for what starts a press and not for what ends it.
    // p: 1 = a calibrated press. tilted: pushed over to a side, which does not start a press. dt in seconds.
    Event update(float p, float threshold, bool tilted, float dt, float guard = 1) {
        if (!(dt > 0)) return NONE;
        since_ += dt;
        float settle = dt / (dt + SETTLE_S);
        Event want = NONE;
        if (pressed) {
            if (!dipped_) {
                peak_ = fmaxf(p, peak_ + (p - peak_) * settle);
                if (peak_ - p > fmaxf(LEAST, DIP * peak_)) {
                    dipped_ = true;
                    dip_s_ = 0;
                    low_ = p;
                }
            } else {
                dip_s_ += dt;
                low_ = fminf(p, low_);
            }
            if (p < threshold * 0.5f) want = UP;
            else if (dipped_ && p > low_ + rise() * guard && !tilted) want = AGAIN;
            else if (dipped_ && dip_s_ > QUICK_S) {
                dipped_ = false;
                peak_ = p;
            }
        } else {
            low_ = fminf(p, low_);
            bool quick = since_ < QUICK_S && p > low_ + rise() * guard && p > threshold * guard * 0.6f;
            if ((p > threshold * guard || quick) && !tilted) want = DOWN;
        }
        if (want == NONE) {
            agreed_ = 0;
            return NONE;
        }
        if (++agreed_ < confirm_) return NONE;
        agreed_ = 0;
        since_ = 0;
        if (want == UP) low_ = p;
        else {
            peak_ = p;
            dipped_ = false;
        }
        pressed = want != UP;
        return want;
    }

   private:
    static constexpr float DIP = 0.35f;      // of the push: this much less is a finger on its way up
    static constexpr float RISE = 0.25f;     // of the push: this much more again is the next press
    static constexpr float LEAST = 0.35f;    // of a calibrated press, for both: a hand that holds the knob down wavers by 0.2
    static constexpr float QUICK_S = 0.4f;   // longer than this between dip and push is not tapping
    static constexpr float SETTLE_S = 0.4f;  // how fast the push it is measured against follows a finger that eases
    float rise() const { return fmaxf(LEAST, RISE * peak_); }

    uint8_t confirm_, agreed_ = 0;
    bool dipped_ = false;
    float peak_ = 0, low_ = 0, dip_s_ = 0;
    float since_ = 1;  // s since the last event
};

}  // namespace dd
