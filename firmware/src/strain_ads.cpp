// Copyright 2026 Baku Hashimoto. MIT.
#if DD_HARDWARE == 1
#include "strain_ads.h"

static const uint8_t GAIN_32 = 0x5 << 1;
// AIN0-AIN1: opposite beams against each other, then AIN0-AIN2: a beam against the reference bridge.
// The reference moves and trembles with the LED (37 uV/V at full brightness, 2026-12-28), and the
// beams all look off by the same: the tilt comes from the first pair alone, which never sees it.
static const uint8_t MUX[2] = {0x0 << 4, 0x1 << 4};
// Normal mode, single shot. The pairs at 330 SPS. Against the reference at 175 SPS: that evens out the
// LED's PWM, which leaves 9 times less noise than 330 SPS (3.8 instead of 34 uV/V at half brightness).
static const uint8_t REG1[2] = {0x80, 0x60};
static const uint32_t CONVERSION_US = 5800;          // of the second
static const uint8_t REG2 = 0x40;                    // ratiometric: REFP0/REFN0 = excitation

const StrainAds::Adc StrainAds::ADCS[2] = {{PIN_ADC_CS1, PIN_ADC_DRDY1}, {PIN_ADC_CS2, PIN_ADC_DRDY2}};

void StrainAds::transfer(const Adc& a, uint8_t* data, size_t len) {
    spi_.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE1));
    digitalWrite(a.cs, LOW);
    delayMicroseconds(1);
    spi_.transfer(data, len);
    delayMicroseconds(1);
    digitalWrite(a.cs, HIGH);
    spi_.endTransaction();
}

void StrainAds::writeReg(const Adc& a, uint8_t reg, uint8_t value) {
    uint8_t d[2] = {(uint8_t)(0x40 | reg << 2), value};
    transfer(a, d, 2);
}

uint8_t StrainAds::readReg(const Adc& a, uint8_t reg) {
    uint8_t d[2] = {(uint8_t)(0x20 | reg << 2), 0};
    transfer(a, d, 2);
    return d[1];
}

void StrainAds::begin() {
    for (const Adc& a : ADCS) {
        digitalWrite(a.cs, HIGH);
        pinMode(a.cs, OUTPUT);
        pinMode(a.drdy, INPUT_PULLUP);
    }
    spi_.begin(PIN_ADC_SCLK, PIN_ADC_MISO, PIN_ADC_MOSI, -1);
    ok_ = configure();
    if (ok_) start(0);
}

bool StrainAds::configure() {
    bool ok = true;
    for (const Adc& a : ADCS) {
        uint8_t reset = 0x06;
        transfer(a, &reset, 1);
        delay(1);
        writeReg(a, 1, REG1[0]);
        writeReg(a, 2, REG2);
        writeReg(a, 3, 0);
        ok = ok && readReg(a, 1) == REG1[0] && readReg(a, 2) == REG2;
    }
    return ok;
}

void StrainAds::start(uint8_t phase) {
    phase_ = phase;
    started_ms_ = millis();
    for (const Adc& a : ADCS) {
        writeReg(a, 0, MUX[phase] | GAIN_32);
        writeReg(a, 1, REG1[phase]);
        uint8_t go = 0x08;  // START/SYNC
        transfer(a, &go, 1);
    }
    started_us_ = micros();
}

float StrainAds::read(const Adc& a) {
    uint8_t d[3] = {0, 0, 0};
    transfer(a, d, 3);
    int32_t code = (int32_t)((uint32_t)d[0] << 24 | (uint32_t)d[1] << 16 | (uint32_t)d[2] << 8) >> 8;
    return code / 8388608.0f / 32.0f * 1e6f;
}

// Median of the last three readings: a motor pulse throws a single reading off by most of a press.
float StrainAds::median(int beam, float v) {
    float* p = past_[beam];
    if (!primed_) p[0] = p[1] = v;
    float m = fmaxf(fminf(p[0], p[1]), fminf(fmaxf(p[0], p[1]), v));
    p[0] = p[1];
    p[1] = v;
    return m;
}

bool StrainAds::poll() {
    uint32_t now = millis();
    if (!ok_) {
        if (now - retry_ms_ < 1000) return false;
        retry_ms_ = now;
        ok_ = configure();
        if (ok_) start(0);
        return false;
    }
    if (digitalRead(ADCS[0].drdy) || digitalRead(ADCS[1].drdy)) {
        if (now - started_ms_ > 50) {  // set up again
            ok_ = false;
            resets++;
        }
        return false;
    }
    float a = read(ADCS[0]), b = read(ADCS[1]);
    if (phase_ == 0) {
        first_[0] = a;
        first_[1] = b;
        start(1);
        return false;
    }
    raw[0] = a;
    raw[1] = b;
    raw[2] = a - first_[0];
    raw[3] = b - first_[1];
    float ns = median(0, first_[0]);
    float ew = median(1, first_[1]);
    load = shift ? shift(started_us_, started_us_ + CONVERSION_US) : 0;
    n = median(2, a - load);
    e = median(3, b - load);
    s = n - ns;
    w = e - ew;
    primed_ = true;
    start(0);
    return true;
}
#endif
