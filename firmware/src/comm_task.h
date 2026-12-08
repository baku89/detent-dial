// Detent Dial host link, strain gauge and LEDs. Copyright 2026 Baku Hashimoto. GPL-3.0-or-later.
#pragma once

#include <Arduino.h>

#include "dd_protocol.h"
#include "display_task.h"
#include "feel_store.h"
#include "motor_task.h"
#include "upstream/configuration.h"
#include "upstream/logger.h"
#include "upstream/serial/uart_stream.h"
#include "upstream/task.h"

class CommTask : public Task<CommTask>, public Logger {
    friend class Task<CommTask>;

   public:
    CommTask(const uint8_t task_core, MotorTask& motor_task, Configuration& configuration, DisplayTask* display);
    void log(const char* msg) override;
    bool pressed() const;
    void restore(const FeelFile& feel);  // before begin(): the feel stored on FFat

   protected:
    void run();

   private:
    MotorTask& motor_task_;
    Configuration& configuration_;
    DisplayTask* display_;
    UartStream stream_;
    SemaphoreHandle_t tx_mutex_;
    QueueHandle_t log_queue_;
    dd::FrameReader reader_;
    float globals_[dd::G_COUNT];

    uint16_t stream_hz_ = 0;
    uint32_t last_state_us_ = 0;

    // strain
    bool strain_found_ = false;
    bool strain_has_baseline_ = false;
    float strain_baseline_ = 0;
    float strain_delta_ = 0;  // counts for a "calibrated press"; 0 = not calibrated
    float strain_last_ = 0;   // feedforward-corrected reading
    float press_ = 0;
    bool pressed_ = false;
    uint8_t press_count_ = 0;
    uint8_t press_debounce_ = 0;
    float twist_hist_[4] = {0, 0, 0, 0};  // |torque| at the last strain samples
    uint8_t twist_i_ = 0;
    float press_click_amp_ = 0;
    float pending_press_click_ = 0;

    // feel kept across power cycles (feel_store.h)
    FeelFile feel_;           // as the host set it last
    FeelFile stored_;         // as it is on FFat
    dd::Profile pending_;     // last profile handed to the motor task, kept once it is acked
    bool profile_open_ = false;  // pending_ is with the motor task, not acked yet
    uint32_t profile_sent_ms_ = 0;
    int16_t persist_nonce_ = -1;  // a MSG_PERSIST waiting for that ack
    bool profileOpen() const;
    void persist(uint8_t nonce);
    void takeColor(const dd::Profile& p);  // LEDs follow the body color of a profile

    // leds
    uint8_t led_rgb_[NUM_LEDS][3];
    bool leds_dirty_ = true;

    void send(uint8_t type, const void* payload, size_t len);
    void handleFrame(uint8_t type, const uint8_t* p, size_t len);
    void sendState();
    void sendInfo();
    void pollStrain();
    void showLeds();
};
