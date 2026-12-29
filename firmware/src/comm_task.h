// Detent Dial host link, strain gauge and LEDs. Copyright 2026 Baku Hashimoto. MIT.
#pragma once

#include <Arduino.h>

#include "dd_protocol.h"
#include "dd_still.h"
#include "dd_press.h"
#include "dd_tilt.h"
#include "display_task.h"
#include "feel_store.h"
#include "motor_task.h"
#include "upstream/configuration.h"
#include "upstream/logger.h"
#if DD_HARDWARE == 1
#include "hid_link.h"
#include "usb_stream.h"
#else
#include "upstream/serial/uart_stream.h"
#endif
#include "upstream/task.h"

/** The LED lights up at power on and when a host connects: its brightest channel then (of 255). */
constexpr uint8_t GREET_LIGHT = 160;
/** Its brightest channel is at least this until a host connects, whatever color is stored. */
constexpr uint8_t BOOT_LIGHT = 50;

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
#if DD_HARDWARE == 1
    UsbStream stream_;
#else
    UartStream stream_;
#endif
    SemaphoreHandle_t tx_mutex_;
    QueueHandle_t log_queue_;
    // Ways a host can reach the knob: serial, and HID on the Detent Dial board. Each streams at
    // its own rate; acks, logs and infos go to every link a host has spoken on.
    static const int LINKS = DD_HARDWARE == 1 ? 2 : 1;
    struct Link {
        dd::FrameReader reader;
        bool active = DD_HARDWARE != 1;
        uint16_t hz = 0;
        uint32_t last_us = 0;
        uint8_t failed = 0;
    };
    Link links_[LINKS];
    int rx_link_ = 0;  // the link the frame being handled came from
    int readLink(int i);
    bool writeLink(int i, const uint8_t* buffer, size_t size);
    float globals_[dd::G_COUNT];

    // strain
    bool strain_found_ = false;
    bool strain_has_baseline_ = false;
    float strain_baseline_ = 0;
    float strain_delta_ = 0;  // counts for a "calibrated press"; 0 = not calibrated
    float tilt_[2] = {0, 0}, tilt_zero_[2] = {0, 0}, tilt_last_[2] = {0, 0};  // tilt_: in units of a press
    dd::StillWatch still_;
    dd::PressFilter press_out_;
    int led_load_ = 0;    // r + g + b as sent to the LED
    int led_settle_ = 0;  // readings to leave out after the LED changed
    struct BeamNoise {
        int left = 0, n = 0;
        double sum[7] = {}, sq[7] = {};
        float lo[7] = {}, hi[7] = {}, zero[7] = {};
    } beams_;
    dd::TiltFilter stick_;
    float tilt_gain_stored_ = 0;
    float strain_last_ = 0;   // feedforward-corrected reading
    float press_ = 0;
    bool pressed_ = false;
    uint8_t press_count_ = 0;
    dd::PressDetector detector_{2};
    dd::TwistGuard guard_;
    float twist_hist_[4] = {0, 0, 0, 0};  // |torque| at the last strain samples
    uint8_t twist_i_ = 0;
    struct PressClick {
        float amp = 0, ms = 6, release_amp = 0, release_ms = 6;
        bool one_sided = false;
        PressClick() {}
        PressClick(const dd::ProfileHeader& h)
            : amp(h.press_click_amp), ms(h.press_click_ms), release_amp(h.release_click_amp), release_ms(h.release_click_ms),
              one_sided(h.flags & dd::PF_PRESS_ONE_SIDED) {}
    };
    PressClick press_click_;
    PressClick pending_press_click_;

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
    bool host_seen_ = false;  // until then the LED is never dark
    void pollPower();
    uint32_t greet_ms_ = 0;   // when the LED began to light up (0 = it does not)
    void greet() { greet_ms_ = millis() | 1; }

    void send(uint8_t type, const void* payload, size_t len, int link = -1);  // -1: every active link
    void handleFrame(uint8_t type, const uint8_t* p, size_t len);
    void sendState(int link);
    void sendInfo();
    void pollStrain();
    void showLeds();
};
