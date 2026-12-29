// Bring-up firmware for the Detent Dial v0.1 board (ESP32-S3-MINI-1U-N8).
// Copyright 2026 Baku Hashimoto, MIT.
//
// The motor supply and the driver outputs are held off the whole time. The LED lights as soon as
// the board has power, and shifts from warm white to blue
// as the island is pressed, and the supply sense pins, both strain ADCs and the encoder are printed
// over USB.
#include <Arduino.h>
#include <SPI.h>

// Pins from the MCU sheet of easyeda/v0_1
static const int PIN_CC1 = 1, PIN_CC2 = 2, PIN_IMOT = 4;
static const int PIN_INHA = 8, PIN_INHB = 9, PIN_INHC = 10, PIN_INL_EN = 11;
static const int PIN_MOT_EN = 12, PIN_MOT_FAULT = 13, PIN_LED = 14;
static const int PIN_ENC_CS = 15, PIN_ENC_SCK = 16, PIN_ENC_MOSI = 17, PIN_ENC_MISO = 18, PIN_ENC_CAL_EN = 21;
static const int PIN_ADC_SCLK = 38, PIN_ADC_MOSI = 39, PIN_ADC_MISO = 40;

struct Adc { const char* name; int cs; int drdy; bool ok; };
static Adc adcs[2] = {{"U9 ", 41, 47, false}, {"U10", 42, 48, false}};

static SPIClass spi(FSPI);
static const SPISettings ADS_SPI(1000000, MSBFIRST, SPI_MODE1);

// ADS1220 register 0: input mux (AIN0-AIN1, AIN0-AIN2, AIN1-AIN2) and PGA gain 32
static const uint8_t GAIN_32 = 0x5 << 1;
static const uint8_t MUX_01 = 0x0 << 4, MUX_02 = 0x1 << 4, MUX_12 = 0x3 << 4;

static void adsBegin(const Adc& a) {
    spi.beginTransaction(ADS_SPI);
    digitalWrite(a.cs, LOW);
    delayMicroseconds(1);
}

static void adsEnd(const Adc& a) {
    delayMicroseconds(1);
    digitalWrite(a.cs, HIGH);
    spi.endTransaction();
}

static void adsCommand(const Adc& a, uint8_t cmd) {
    adsBegin(a);
    spi.transfer(cmd);
    adsEnd(a);
}

static void adsWriteReg(const Adc& a, uint8_t reg, uint8_t value) {
    adsBegin(a);
    spi.transfer(0x40 | (reg << 2));
    spi.transfer(value);
    adsEnd(a);
}

static uint8_t adsReadReg(const Adc& a, uint8_t reg) {
    adsBegin(a);
    spi.transfer(0x20 | (reg << 2));
    uint8_t v = spi.transfer(0);
    adsEnd(a);
    return v;
}

// Result of the conversion started before. NAN when DRDY does not fall or the input is out of range.
static float adsRead(const Adc& a) {
    uint32_t t0 = millis();
    while (digitalRead(a.drdy) == HIGH) {
        if (millis() - t0 > 50) return NAN;
        delayMicroseconds(100);
    }
    adsBegin(a);
    uint32_t v = spi.transfer(0);
    v = (v << 8) | spi.transfer(0);
    v = (v << 8) | spi.transfer(0);
    adsEnd(a);
    int32_t code = (int32_t)(v << 8) >> 8;
    if (code == 0x7FFFFF || code == -0x800000) return NAN;
    return code / 8388608.0f / 32.0f * 1e6f;  // uV per V of excitation
}

static void adsSetup(Adc& a) {
    adsCommand(a, 0x06);  // RESET
    delay(2);
    const uint8_t reg1 = 0x60;  // 175 SPS, normal mode, single shot
    const uint8_t reg2 = 0x40;  // reference = REFP0/REFN0 (EXC_P and GND)
    adsWriteReg(a, 0, MUX_01 | GAIN_32);
    adsWriteReg(a, 1, reg1);
    adsWriteReg(a, 2, reg2);
    adsWriteReg(a, 3, 0);
    a.ok = adsReadReg(a, 0) == (MUX_01 | GAIN_32) && adsReadReg(a, 1) == reg1 && adsReadReg(a, 2) == reg2;
}

// Both ADCs convert at the same time
static void readPair(uint8_t mux, float& first, float& second) {
    for (const Adc& a : adcs) {
        adsWriteReg(a, 0, mux | GAIN_32);
        adsCommand(a, 0x08);  // START/SYNC
    }
    first = adsRead(adcs[0]);
    second = adsRead(adcs[1]);
}

// MT6826S on its own bus. Burst read of 0x003 to 0x006: angle (15 bits), status, CRC
static SPIClass encSpi(HSPI);
static const SPISettings ENC_SPI(1000000, MSBFIRST, SPI_MODE3);

struct Enc { uint8_t raw[4]; bool crcOk; float deg; uint8_t status; };  // status: 1 too fast, 2 weak field, 4 low supply

static Enc encRead() {
    Enc r;
    encSpi.beginTransaction(ENC_SPI);
    digitalWrite(PIN_ENC_CS, LOW);
    delayMicroseconds(1);
    encSpi.transfer(0xA0);
    encSpi.transfer(0x03);
    for (uint8_t& b : r.raw) b = encSpi.transfer(0);
    delayMicroseconds(1);
    digitalWrite(PIN_ENC_CS, HIGH);
    encSpi.endTransaction();

    uint8_t crc = 0;  // X8+X2+X+1
    for (int i = 0; i < 3; i++) {
        crc ^= r.raw[i];
        for (int b = 0; b < 8; b++) crc = crc & 0x80 ? (crc << 1) ^ 0x07 : crc << 1;
    }
    // All zeros passes the CRC, but is also what a dead MISO line gives
    r.crcOk = crc == r.raw[3] && (r.raw[0] | r.raw[1] | r.raw[2] | r.raw[3]);
    r.deg = ((r.raw[0] << 8 | r.raw[1]) >> 1) * 360.0f / 32768.0f;
    r.status = r.raw[2] & 7;
    return r;
}

static volatile float pressLevel = 0;  // 0..1, for the LED

static const char* hostSupply(int mv) {
    if (mv < 200) return "none";
    if (mv < 660) return "default";
    if (mv < 1230) return "1.5A";
    return "3A";
}

// Fades in at power-up. A press moves the color and keeps the sum of the channels, because the LED
// current shows up in the strain readings.
static void ledTask(void*) {
    for (;;) {
        float fade = min(millis() / 800.0f, 1.0f), k = pressLevel;
        neopixelWrite(PIN_LED, fade * (50 - 50 * k), fade * (30 - 20 * k), fade * (12 + 70 * k));
        delay(20);
    }
}

void setup() {
    // Motor off before anything else: supply switch, driver sleep, outputs Hi-Z
    for (int pin : {PIN_MOT_EN, PIN_INL_EN, PIN_INHA, PIN_INHB, PIN_INHC, PIN_ENC_CAL_EN}) {
        digitalWrite(pin, LOW);
        pinMode(pin, OUTPUT);
    }
    pinMode(PIN_MOT_FAULT, INPUT);
    for (int pin : {PIN_ENC_CS, adcs[0].cs, adcs[1].cs}) {
        digitalWrite(pin, HIGH);
        pinMode(pin, OUTPUT);
    }
    for (Adc& a : adcs) pinMode(a.drdy, INPUT_PULLUP);

    xTaskCreate(ledTask, "led", 3072, nullptr, 1, nullptr);

    Serial.begin(115200);
    Serial.setTxTimeoutMs(0);  // do not stall when no terminal is open

    spi.begin(PIN_ADC_SCLK, PIN_ADC_MISO, PIN_ADC_MOSI, -1);
    encSpi.begin(PIN_ENC_SCK, PIN_ENC_MISO, PIN_ENC_MOSI, -1);
    delay(50);
    for (Adc& a : adcs) adsSetup(a);
}

void loop() {
    static float zero = 0, fullScale = 100;
    static int zeroCount = 0;
    static uint32_t lastStatus = 0, encBad = 0;

    Enc enc = encRead();
    if (!enc.crcOk) encBad++;

    if (millis() - lastStatus > 1000) {
        lastStatus = millis();
        int cc1 = analogReadMilliVolts(PIN_CC1), cc2 = analogReadMilliVolts(PIN_CC2);
        Serial.printf("# up=%lus CC1=%dmV CC2=%dmV host=%s IMOT=%dmV FAULT=%s U9=%s U10=%s\n", millis() / 1000, cc1, cc2,
                      hostSupply(max(cc1, cc2)), (int)analogReadMilliVolts(PIN_IMOT),
                      digitalRead(PIN_MOT_FAULT) ? "no" : "YES", adcs[0].ok ? "ok" : "NO REPLY",
                      adcs[1].ok ? "ok" : "NO REPLY");
        Serial.printf("# ENC=%s raw=%02X %02X %02X %02X bad=%lu%s%s%s\n", enc.crcOk ? "ok" : "NO REPLY", enc.raw[0],
                      enc.raw[1], enc.raw[2], enc.raw[3], encBad, enc.status & 1 ? " TOO_FAST" : "",
                      enc.status & 2 ? " WEAK_FIELD" : "", enc.status & 4 ? " LOW_SUPPLY" : "");
        for (Adc& a : adcs)
            if (!a.ok) adsSetup(a);
    }

    float ns, ew, n, e, s, w;
    readPair(MUX_01, ns, ew);
    readPair(MUX_02, n, e);
    readPair(MUX_12, s, w);
    float sum = n + e + s + w;
    if (!isnan(sum) && millis() > 1500) {
        if (zeroCount < 50) {
            zero += sum / 50;  // hands off for the first second or so
            zeroCount++;
        } else {
            float press = fabsf(sum - zero);
            fullScale = max(fullScale, press);
            pressLevel = min(press / fullScale, 1.0f);
        }
    }
    // ms, N-S, E-W, N-ref, E-ref, S-ref, W-ref [uV/V], press (sum less the zero at boot),
    // encoder angle [deg] (nan on a CRC error)
    Serial.printf("%lu,%.1f,%.1f,%.1f,%.1f,%.1f,%.1f,%.1f,%.2f\n", millis(), ns, ew, n, e, s, w,
                  zeroCount < 50 ? 0.0f : sum - zero, enc.crcOk ? enc.deg : NAN);
}
