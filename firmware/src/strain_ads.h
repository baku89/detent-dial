// The four strain beams of the Detent Dial board, read by two ADS1220 (U9: N and S, U10: E and W).
// Copyright 2026 Baku Hashimoto. MIT.
#pragma once

#include <Arduino.h>
#include <SPI.h>

class StrainAds {
   public:
    void begin();
    // Call often; never waits. True when all four beams have a new reading.
    bool poll();
    // Beam less the reference bridge, uV per V of excitation, positive = pressed down.
    // Seen from above with USB at the bottom: N = upper right, E = lower right, S = lower left, W = upper left.
    float n = 0, e = 0, s = 0, w = 0;
    float raw[4] = {0, 0, 0, 0};  // the same (n, e, s, w) before the median
    // How far the motor shifts one beam against the reference between two micros(), uV/V.
    float (*shift)(uint32_t from, uint32_t to) = nullptr;
    float load = 0;               // the shift taken out of the last reading
    uint32_t resets = 0;          // times the ADCs stopped answering and were set up again

   private:
    struct Adc { int cs, drdy; };
    static const Adc ADCS[2];
    SPIClass spi_{FSPI};
    bool ok_ = false;
    uint8_t phase_ = 0;  // 0: N less S and E less W converting, 1: N and E against the reference bridge
    uint32_t started_us_ = 0;
    uint32_t started_ms_ = 0, retry_ms_ = 0;
    float first_[2] = {0, 0};
    float past_[4][2] = {};
    bool primed_ = false;
    float median(int beam, float v);

    void transfer(const Adc& a, uint8_t* data, size_t len);
    void writeReg(const Adc& a, uint8_t reg, uint8_t value);
    uint8_t readReg(const Adc& a, uint8_t reg);
    bool configure();
    void start(uint8_t phase);
    float read(const Adc& a);
};
