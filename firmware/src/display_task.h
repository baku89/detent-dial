// Round display of the SmartKnob View base: dial, value and feel name.
// Loosely based on SmartKnob display_task (Copyright 2022 Scott Bezek, Apache 2.0).
// Copyright 2026 Baku Hashimoto. MIT.
#pragma once

#if DD_DISPLAY
#include <Arduino.h>
#include <TFT_eSPI.h>

#include "motor_task.h"
#include "upstream/logger.h"
#include "upstream/task.h"

class DisplayTask : public Task<DisplayTask> {
    friend class Task<DisplayTask>;

   public:
    DisplayTask(const uint8_t task_core, MotorTask& motor_task);
    // kind 0 = feel name, 1 = value text. Any task may call this.
    void setText(uint8_t kind, const char* text, size_t len);
    // Body color of the feel: the face is filled with it, the same as the LEDs. Any task may call this.
    void setColor(uint8_t r, uint8_t g, uint8_t b);
    void setLogger(Logger* logger) { logger_ = logger; }
    void setPressSource(bool (*fn)()) { pressed_fn_ = fn; }

   protected:
    void run();

   private:
    MotorTask& motor_task_;
    TFT_eSPI tft_ = TFT_eSPI();
    TFT_eSprite spr_ = TFT_eSprite(&tft_);
    SemaphoreHandle_t mutex_;
    Logger* logger_ = nullptr;
    bool (*pressed_fn_)() = nullptr;
    char name_[32] = "Detent Dial";
    char value_[32] = "";
    uint32_t value_millis_ = 0;
    uint8_t face_[3] = {40, 40, 40};
};
#else
class DisplayTask {
   public:
    void setText(uint8_t, const char*, size_t) {}
    void setColor(uint8_t, uint8_t, uint8_t) {}
};
#endif
