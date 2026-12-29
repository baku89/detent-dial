// Tells a knob nobody touches from one that is held: a hand never keeps its force this steady.
// Copyright 2026 Baku Hashimoto. MIT.
#pragma once
#include <math.h>

namespace dd {

// Recorded on the first v0.1 unit (2026-12-28): untouched, the press stays put for as long as it is
// left alone; with a hand on the knob never for more than about 1 s. The press band leaves room for
// the noise of a bright LED, the tilt has none of it.
class StillWatch {
   public:
    float smooth[3] = {0, 0, 0};  // press, tilt x, tilt y, in units of a press
    float seconds = 0;            // how long all three have stayed where they are

    void update(float press, float tilt_x, float tilt_y, float dt) {
        if (!(dt > 0)) return;
        const float in[3] = {press, tilt_x, tilt_y};
        const float band[3] = {PRESS_BAND, TILT_BAND, TILT_BAND};
        bool moved = false;
        for (int i = 0; i < 3; i++) {
            smooth[i] += (in[i] - smooth[i]) * dt / (dt + TF);
            moved = moved || fabsf(smooth[i] - from_[i]) > band[i];
        }
        seconds += dt;
        if (moved) restart();
    }
    void restart() {
        for (int i = 0; i < 3; i++) from_[i] = smooth[i];
        seconds = 0;
    }
    // The zero has moved to where the readings are now.
    void zeroed() {
        for (int i = 0; i < 3; i++) smooth[i] = 0;
        restart();
    }

   private:
    static constexpr float TF = 0.5f;  // s
    static constexpr float PRESS_BAND = 0.05f;
    static constexpr float TILT_BAND = 0.008f;
    float from_[3] = {0, 0, 0};
};

}  // namespace dd
