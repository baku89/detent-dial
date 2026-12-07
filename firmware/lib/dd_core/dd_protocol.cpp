// Copyright 2026 Baku Hashimoto. GPL-3.0-or-later.
#include "dd_protocol.h"

#include <string.h>

namespace dd {

uint16_t crc16(const uint8_t* data, size_t len) {  // CRC-16/CCITT-FALSE
    uint16_t crc = 0xFFFF;
    for (size_t i = 0; i < len; i++) {
        crc ^= (uint16_t)data[i] << 8;
        for (int b = 0; b < 8; b++) crc = (crc & 0x8000) ? (crc << 1) ^ 0x1021 : crc << 1;
    }
    return crc;
}

size_t cobsEncode(const uint8_t* src, size_t len, uint8_t* dst) {
    size_t out = 1, code_at = 0;
    uint8_t code = 1;
    for (size_t i = 0; i < len; i++) {
        if (src[i] == 0) {
            dst[code_at] = code;
            code_at = out++;
            code = 1;
        } else {
            dst[out++] = src[i];
            if (++code == 0xFF) {
                dst[code_at] = code;
                code_at = out++;
                code = 1;
            }
        }
    }
    dst[code_at] = code;
    return out;
}

size_t cobsDecode(const uint8_t* src, size_t len, uint8_t* dst) {
    size_t in = 0, out = 0;
    while (in < len) {
        uint8_t code = src[in++];
        if (code == 0 || in + code - 1 > len) return 0;
        for (uint8_t i = 1; i < code; i++) dst[out++] = src[in++];
        if (code != 0xFF && in < len) dst[out++] = 0;
    }
    return out;
}

size_t buildFrame(uint8_t type, const void* payload, size_t len, uint8_t* out) {
    uint8_t tmp[MAX_FRAME];
    if (len + 3 > MAX_FRAME) return 0;
    tmp[0] = type;
    if (len) memcpy(tmp + 1, payload, len);
    uint16_t crc = crc16(tmp, len + 1);
    tmp[len + 1] = crc & 0xFF;
    tmp[len + 2] = crc >> 8;
    size_t n = cobsEncode(tmp, len + 3, out);
    out[n++] = 0;
    return n;
}

bool FrameReader::feed(uint8_t b) {
    if (b != 0) {
        if (raw_len_ < sizeof(raw_)) raw_[raw_len_++] = b;
        else overflow_ = true;
        return false;
    }
    size_t n = raw_len_;
    bool bad = overflow_;
    raw_len_ = 0;
    overflow_ = false;
    if (bad || n < 4) return false;
    size_t d = cobsDecode(raw_, n, decoded_);
    if (d < 3) return false;
    uint16_t crc = decoded_[d - 2] | ((uint16_t)decoded_[d - 1] << 8);
    if (crc != crc16(decoded_, d - 2)) return false;
    size_ = d - 3;
    return true;
}

}  // namespace dd
