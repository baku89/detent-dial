// Serial host link over the USB CDC port of the ESP32-S3, with the calls CommTask makes on UartStream.
// Copyright 2026 Baku Hashimoto. MIT.
#pragma once

#include <Arduino.h>

class UsbStream {
   public:
    void begin() { Serial.setTxTimeoutMs(10); }  // the core has started Serial and USB before setup()
    int read() { return Serial.read(); }
    size_t write(const uint8_t* buffer, size_t size) { return Serial.write(buffer, size); }
};
