// Copyright 2026 Baku Hashimoto. MIT.
#if DD_DISPLAY
#include "display_task.h"

#include "dd_protocol.h"
#include "upstream/font/roboto_light_60.h"

static const uint8_t LEDC_CHANNEL_BACKLIGHT = 0;
static const int C = 120;          // center
static const int R = 118;          // rim
static const uint32_t VALUE_TIMEOUT_MS = 700;

DisplayTask::DisplayTask(const uint8_t task_core, MotorTask& motor_task)
    : Task("Display", 4096, 1, task_core), motor_task_(motor_task) {
    mutex_ = xSemaphoreCreateMutex();
    assert(mutex_ != NULL);
}

void DisplayTask::setText(uint8_t kind, const char* text, size_t len) {
    char* dst = kind == 0 ? name_ : value_;
    xSemaphoreTake(mutex_, portMAX_DELAY);
    size_t n = len < 31 ? len : 31;
    for (size_t i = 0; i < n; i++) dst[i] = (text[i] >= 32 && text[i] < 127) ? text[i] : '?';
    dst[n] = 0;
    if (kind == 1) value_millis_ = millis();
    xSemaphoreGive(mutex_);
}

void DisplayTask::setColor(uint8_t r, uint8_t g, uint8_t b) {
    xSemaphoreTake(mutex_, portMAX_DELAY);
    face_[0] = r;
    face_[1] = g;
    face_[2] = b;
    xSemaphoreGive(mutex_);
}

// Angle 0 is up, positive clockwise, like the dial on the web page.
static inline int px(float r, float a) { return C + (int)lroundf(r * sinf(a)); }
static inline int py(float r, float a) { return C - (int)lroundf(r * cosf(a)); }

// Thick radial stroke: parallel lines offset sideways.
static void radial(TFT_eSprite& spr, float r0, float r1, float a, int width, uint16_t color) {
    float nx = cosf(a), ny = sinf(a);  // perpendicular to the radius
    for (int i = 0; i < width; i++) {
        float o = i - (width - 1) * 0.5f;
        int dx = (int)lroundf(o * nx), dy = (int)lroundf(o * ny);
        spr.drawLine(px(r0, a) + dx, py(r0, a) + dy, px(r1, a) + dx, py(r1, a) + dy, color);
    }
}

void DisplayTask::run() {
    tft_.begin();
    tft_.invertDisplay(1);
    tft_.setRotation(DD_DISPLAY_ROTATION);
    tft_.fillScreen(TFT_BLACK);

    ledcSetup(LEDC_CHANNEL_BACKLIGHT, 5000, 12);
    ledcAttachPin(PIN_LCD_BACKLIGHT, LEDC_CHANNEL_BACKLIGHT);
    // The backlight shares the USB supply with the motor: full brightness leaves less
    // room before the port browns out.
    ledcWrite(LEDC_CHANNEL_BACKLIGHT, (uint32_t)(((1 << 12) - 1) * DD_BACKLIGHT));

    spr_.setColorDepth(8);
    if (spr_.createSprite(TFT_WIDTH, TFT_HEIGHT) == nullptr) {
        if (logger_) logger_->log("Display: sprite allocation failed");
        tft_.fillScreen(TFT_RED);
        vTaskDelete(NULL);
    }
    spr_.setTextDatum(CC_DATUM);

    const uint16_t ACCENT = spr_.color565(255, 176, 32);

    char name[32], value[32];
    while (1) {
        MotorSnapshot m = {};
        motor_task_.getSnapshot(m);
        xSemaphoreTake(mutex_, portMAX_DELAY);
        strlcpy(name, name_, sizeof(name));
        bool fresh = value_[0] && millis() - value_millis_ < VALUE_TIMEOUT_MS;
        if (fresh) strlcpy(value, value_, sizeof(value));
        uint8_t face[3] = {face_[0], face_[1], face_[2]};
        xSemaphoreGive(mutex_);
        // The face is the body color, flat, like the LEDs. Ink is black or white, whichever reads.
        float lum = (0.2126f * face[0] + 0.7152f * face[1] + 0.0722f * face[2]) / 255;
        uint8_t ink = lum > 0.5f ? 0 : 255;
        auto mix = [&](float t, int k) { return (uint8_t)lroundf(face[k] + (ink - face[k]) * t); };
        const uint16_t FACE = spr_.color565(face[0], face[1], face[2]);
        const uint16_t DIM = spr_.color565(mix(0.2f, 0), mix(0.2f, 1), mix(0.2f, 2));
        const uint16_t MID = spr_.color565(mix(0.55f, 0), mix(0.55f, 1), mix(0.55f, 2));
        const uint16_t INK = ink ? TFT_WHITE : TFT_BLACK;
        bool pressed = pressed_fn_ && pressed_fn_();
        bool bounded = m.profile_flags & dd::PF_BOUNDED;

        spr_.fillSprite(pressed ? DIM : FACE);

        // Detent ticks
        if (m.period > 0) {
            float first, last;
            if (bounded) {
                first = m.min_angle;
                last = m.max_angle;
            } else {
                first = 0;
                last = TWO_PI - m.period * 0.5f;
            }
            int count = (int)floorf((last - first) / m.period + 0.001f) + 1;
            if (count >= 1 && count <= 120) {
                for (int i = 0; i < count; i++) {
                    float a = first + i * m.period;
                    spr_.drawLine(px(R - 8, a), py(R - 8, a), px(R, a), py(R, a), MID);
                }
            }
        }
        // Walls
        if (bounded) {
            for (float a : {m.min_angle, m.max_angle}) {
                radial(spr_, R - 16, R, a, 3, INK);
            }
        }

        // Needle: raw angle, so pushing past a wall shows
        float a = m.raw_angle;
        radial(spr_, 99, R - 1, a, 4, ACCENT);
        spr_.fillCircle(px(88, a), py(88, a), 4, ACCENT);

        // Value
        if (!fresh) {
            if (m.period > 0) snprintf(value, sizeof(value), "%d", (int)m.index);
            else snprintf(value, sizeof(value), "%d", (int)lroundf(degrees(m.angle)));
        }
        spr_.setTextColor(INK);
        spr_.setFreeFont(&Roboto_Light_60);
        if (spr_.textWidth(value) > 170) spr_.setFreeFont(&Roboto_Thin_24);
        spr_.drawString(value, C, C - 14);

        // Feel name
        spr_.setTextColor(MID);
        spr_.setFreeFont(&Roboto_Thin_24);
        if (spr_.textWidth(name) > 160) {
            spr_.setTextFont(2);
            spr_.drawString(name, C, C + 46);
        } else {
            spr_.drawString(name, C, C + 44);
        }

        if (m.flags & dd::SF_RUNAWAY) spr_.fillCircle(C, C + 76, 4, TFT_RED);
        if (!(m.flags & dd::SF_CALIBRATED)) {
            spr_.setTextFont(2);
            spr_.setTextColor(ACCENT);
            spr_.drawString("not calibrated", C, C - 64);
        }

        spr_.pushSprite(0, 0);
        delay(10);
    }
}
#endif
