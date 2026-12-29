// Copyright 2026 Baku Hashimoto. MIT.
#if DD_HARDWARE == 1
#include "hid_link.h"

static const uint8_t DESCRIPTOR[] = {
    0x06, 0x44, 0xFF,              // Usage page: vendor 0xFF44
    0x09, 0x01,                    // Usage 1
    0xA1, 0x01,                    // Collection (application)
    0x85, HidLink::REPORT_ID,      //   Report id
    0x15, 0x00, 0x26, 0xFF, 0x00,  //   Logical 0..255
    0x75, 0x08, 0x95, 0x3F,        //   63 bytes
    0x09, 0x02, 0x81, 0x02,        //   Input
    0x09, 0x03, 0x91, 0x02,        //   Output
    0xC0,
};

HidLink::HidLink() {
    rx_ = xStreamBufferCreate(4096, 1);
    USBHID::addDevice(this, sizeof(DESCRIPTOR));
}

uint16_t HidLink::_onGetDescriptor(uint8_t* buffer) {
    memcpy(buffer, DESCRIPTOR, sizeof(DESCRIPTOR));
    return sizeof(DESCRIPTOR);
}

void HidLink::_onOutput(uint8_t report_id, const uint8_t* buffer, uint16_t len) {
    if (report_id != REPORT_ID || len < 1) return;
    size_t n = buffer[0];
    if (n > CHUNK || n > (size_t)len - 1) return;
    xStreamBufferSend(rx_, buffer + 1, n, 0);
}

int HidLink::read() {
    uint8_t b;
    return xStreamBufferReceive(rx_, &b, 1, 0) == 1 ? b : -1;
}

bool HidLink::write(const uint8_t* buffer, size_t size) {
    while (size > 0) {
        uint8_t report[CHUNK + 1] = {};
        size_t n = size < CHUNK ? size : CHUNK;
        report[0] = n;
        memcpy(report + 1, buffer, n);
        if (!hid_.SendReport(REPORT_ID, report, sizeof(report), 10)) return false;
        buffer += n;
        size -= n;
    }
    return true;
}
#endif
