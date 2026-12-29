// Host link over a vendor-defined HID report, so a browser (WebHID) or an app can talk to the knob
// without a serial port. Copyright 2026 Baku Hashimoto. MIT.
//
// It carries the same byte stream as the serial link (dd_protocol.h). Each report, both ways, has
// id 1 and 63 bytes: how many bytes count (0 to 62), then those bytes.
#pragma once

#include <USBHID.h>

#include "freertos/stream_buffer.h"

class HidLink : public USBHIDDevice {
   public:
    static const uint8_t REPORT_ID = 1;
    static const size_t CHUNK = 62;

    HidLink();  // has to exist before USB starts, so make it a global
    void begin() { hid_.begin(); }
    int read();                                      // next byte, -1 if none
    bool write(const uint8_t* buffer, size_t size);  // false when nobody takes the reports

    uint16_t _onGetDescriptor(uint8_t* buffer) override;
    void _onOutput(uint8_t report_id, const uint8_t* buffer, uint16_t len) override;

   private:
    USBHID hid_;
    StreamBufferHandle_t rx_;
};
