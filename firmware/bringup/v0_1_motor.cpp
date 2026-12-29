// Motor test for the Detent Dial v0.1 board (ESP32-S3, DRV8311H in 3x PWM mode, MT6826S).
// Copyright 2026 Baku Hashimoto, MIT.
//
// The motor stays off until 'g' arrives over USB. Then a weak voltage vector turns open loop, 7
// electrical turns one way and 7 back, and the motor is switched off. Any other byte stops it.
// The run is kept in memory and printed at the end.
#include <Arduino.h>
#include <SPI.h>

static const int PIN_IMOT = 4, PIN_SO[3] = {5, 6, 7}, PIN_INH[3] = {8, 9, 10}, PIN_INL_EN = 11;
static const int PIN_MOT_EN = 12, PIN_MOT_FAULT = 13, PIN_LED = 14;
static const int PIN_ENC_CS = 15, PIN_ENC_SCK = 16, PIN_ENC_MOSI = 17, PIN_ENC_MISO = 18, PIN_ENC_CAL_EN = 21;

static const float VMOT = 5.0f, V_AMP = 1.0f;  // [V] supply, peak phase voltage
static const float TURNS = 7;                  // electrical turns each way
static const int IMOT_LIMIT_MV = 1000;         // 0.4 A at 2.5 V/A
static const uint32_t T_RAMP = 500, T_TURN = 3000, T_HOLD = 300, HARD_LIMIT_MS = 8500;

static SPIClass encSpi(HSPI);
static esp_timer_handle_t cutoff;

struct Row { uint16_t ms; float elec, mech; int16_t imot, so[3]; };
static Row rows[900];
static int rowCount = 0;

static void motorOff(void* = nullptr) {
    digitalWrite(PIN_INL_EN, LOW);
    digitalWrite(PIN_MOT_EN, LOW);
}

// Burst read of 0x003 to 0x006. False on a CRC error or a dead line.
static bool encRead(float& deg, uint8_t& status) {
    uint8_t raw[4], crc = 0;
    encSpi.beginTransaction(SPISettings(4000000, MSBFIRST, SPI_MODE3));
    digitalWrite(PIN_ENC_CS, LOW);
    delayMicroseconds(1);
    encSpi.transfer(0xA0);
    encSpi.transfer(0x03);
    for (uint8_t& b : raw) b = encSpi.transfer(0);
    delayMicroseconds(1);
    digitalWrite(PIN_ENC_CS, HIGH);
    encSpi.endTransaction();
    for (int i = 0; i < 3; i++) {
        crc ^= raw[i];
        for (int b = 0; b < 8; b++) crc = crc & 0x80 ? (crc << 1) ^ 0x07 : crc << 1;
    }
    deg = ((raw[0] << 8 | raw[1]) >> 1) * 360.0f / 32768.0f;
    status = raw[2] & 7;
    return crc == raw[3] && (raw[0] | raw[1] | raw[2] | raw[3]);
}

static void setVector(float elecDeg, float amp) {
    for (int i = 0; i < 3; i++) {
        float v = amp * cosf((elecDeg - 120.0f * i) * DEG_TO_RAD);
        ledcWrite(i * 2, (uint32_t)((0.5f + v / VMOT) * 1023));
    }
}

static const char* run() {
    float last, mech = 0;
    uint8_t st;
    rowCount = 0;
    if (!encRead(last, st)) return "encoder not readable, motor not started";
    if (st & 2) return "weak magnetic field, motor not started";

    esp_timer_start_once(cutoff, HARD_LIMIT_MS * 1000ULL);  // off even if this loop hangs
    setVector(0, 0);
    digitalWrite(PIN_MOT_EN, HIGH);
    delay(50);  // supply switch and driver wake-up
    if (!digitalRead(PIN_MOT_FAULT)) return "FAULT after power-up";
    digitalWrite(PIN_INL_EN, HIGH);

    const uint32_t t1 = T_RAMP, t2 = t1 + T_TURN, t3 = t2 + T_HOLD, t4 = t3 + T_TURN, t5 = t4 + T_RAMP;
    int faults = 0, over = 0, encBad = 0;
    float imot = 0;
    uint32_t t0 = millis(), lastRow = 0;
    for (;;) {
        uint32_t t = millis() - t0;
        if (t >= t5) return "done";
        float elec = 0, amp = V_AMP;
        if (t < t1) amp *= (float)t / T_RAMP;
        else if (t < t2) elec = 360 * TURNS * (t - t1) / T_TURN;
        else if (t < t3) elec = 360 * TURNS;
        else if (t < t4) elec = 360 * TURNS * (1 - (float)(t - t3) / T_TURN);
        else amp *= (float)(t5 - t) / T_RAMP;
        setVector(elec, amp);

        faults = digitalRead(PIN_MOT_FAULT) ? 0 : faults + 1;
        if (faults >= 3) return "FAULT";
        int mv = analogReadMilliVolts(PIN_IMOT);
        imot += (mv - imot) * 0.2f;
        over = mv > IMOT_LIMIT_MV ? over + 1 : 0;
        if (over >= 3) return "supply current over the limit";
        float deg;
        if (encRead(deg, st)) {
            encBad = 0;
            mech += fmodf(deg - last + 540, 360) - 180;
            last = deg;
        } else if (++encBad >= 3) return "encoder lost";
        if (Serial.available()) return "stopped by the host";

        if (t - lastRow >= 10 && rowCount < 900) {
            lastRow = t;
            Row& r = rows[rowCount++];
            r.ms = t, r.elec = elec, r.mech = mech, r.imot = imot;
            for (int i = 0; i < 3; i++) {
                int sum = 0;
                for (int k = 0; k < 4; k++) sum += analogReadMilliVolts(PIN_SO[i]);
                r.so[i] = sum / 4;
            }
        }
        delay(1);
    }
}

void setup() {
    for (int pin : {PIN_MOT_EN, PIN_INL_EN, PIN_INH[0], PIN_INH[1], PIN_INH[2], PIN_ENC_CAL_EN}) {
        digitalWrite(pin, LOW);
        pinMode(pin, OUTPUT);
    }
    pinMode(PIN_MOT_FAULT, INPUT);
    digitalWrite(PIN_ENC_CS, HIGH);
    pinMode(PIN_ENC_CS, OUTPUT);
    for (int i = 0; i < 3; i++) {  // even channels only: channels 2n and 2n+1 share a timer
        ledcSetup(i * 2, 25000, 10);
        ledcAttachPin(PIN_INH[i], i * 2);
    }
    esp_timer_create_args_t args = {};
    args.callback = motorOff;
    args.name = "cutoff";
    esp_timer_create(&args, &cutoff);
    encSpi.begin(PIN_ENC_SCK, PIN_ENC_MISO, PIN_ENC_MOSI, -1);
    Serial.begin(115200);
    neopixelWrite(PIN_LED, 50, 30, 12);
}

void loop() {
    if (Serial.available() && Serial.read() == 'g') {
        while (Serial.available()) Serial.read();
        neopixelWrite(PIN_LED, 0, 50, 20);
        const char* result = run();
        motorOff();
        esp_timer_stop(cutoff);
        setVector(0, 0);
        neopixelWrite(PIN_LED, 50, 30, 12);
        for (int i = 0; i < rowCount; i++) {
            const Row& r = rows[i];
            Serial.printf("%u,%.1f,%.2f,%d,%d,%d,%d\n", r.ms, r.elec, r.mech, r.imot, r.so[0], r.so[1], r.so[2]);
            if (i % 20 == 19) delay(5);
        }
        Serial.printf("# END %s\n", result);
    }
    static uint32_t last = 0;
    if (millis() - last > 1000) {
        last = millis();
        float deg;
        uint8_t st;
        bool ok = encRead(deg, st);
        Serial.printf("# idle enc=%s %.2f st=%u IMOT=%d FAULT=%s\n", ok ? "ok" : "NG", deg, st,
                      (int)analogReadMilliVolts(PIN_IMOT), digitalRead(PIN_MOT_FAULT) ? "no" : "YES");
    }
    delay(2);
}
