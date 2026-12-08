// Detent Dial firmware entry point. Based on SmartKnob (Copyright 2022 Scott Bezek, Apache 2.0).
// Modifications Copyright 2026 Baku Hashimoto, GPL-3.0-or-later.
#include <Arduino.h>

#include "comm_task.h"
#include "display_task.h"
#include "feel_store.h"
#include "motor_task.h"
#include "upstream/configuration.h"

static Configuration config;
static FeelFile feel;  // read once at boot, kept for the tasks
static MotorTask motor_task(1, config);
#if DD_DISPLAY
static DisplayTask display_task(0, motor_task);
static CommTask comm_task(0, motor_task, config, &display_task);
#else
static CommTask comm_task(0, motor_task, config, nullptr);
#endif

void setup() {
#if DD_DISPLAY
    display_task.setLogger(&comm_task);
    display_task.setPressSource([]() { return comm_task.pressed(); });
    display_task.begin();
#elif defined(PIN_LCD_BACKLIGHT)
    pinMode(PIN_LCD_BACKLIGHT, OUTPUT);
    digitalWrite(PIN_LCD_BACKLIGHT, LOW);
#endif
    config.setLogger(&comm_task);
    config.loadFromDisk();
    if (loadFeel(feel)) {
        motor_task.restore(feel);
        comm_task.restore(feel);
    }

    motor_task.setLogger(&comm_task);
    comm_task.begin();
    motor_task.begin();

    vTaskDelete(NULL);
}

void loop() {}
