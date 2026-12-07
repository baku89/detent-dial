// Rotor model (inertia and drag) kept in its own small file on FFat, next to the
// upstream configuration. Copyright 2026 Baku Hashimoto. GPL-3.0-or-later.
#pragma once
#include <FFat.h>

#include "upstream/configuration.h"

struct RotorModel {
    uint32_t magic;  // 'ROT1'
    float inertia, drag, drag_speed;
};
static const uint32_t ROTOR_MAGIC = 0x31544F52;
static const char* const ROTOR_PATH = "/rotor.bin";

inline bool loadRotor(RotorModel& out, Logger* logger) {
    FatGuard guard(logger);
    if (!guard.mounted_) return false;
    File f = FFat.open(ROTOR_PATH);
    if (!f) return false;
    RotorModel m = {};
    size_t n = f.read((uint8_t*)&m, sizeof(m));
    f.close();
    if (n != sizeof(m) || m.magic != ROTOR_MAGIC) return false;
    out = m;
    return true;
}

inline bool saveRotor(float inertia, float drag, float drag_speed, Logger* logger) {
    FatGuard guard(logger);
    if (!guard.mounted_) return false;
    File f = FFat.open(ROTOR_PATH, FILE_WRITE);
    if (!f) return false;
    RotorModel m = {ROTOR_MAGIC, inertia, drag, drag_speed};
    size_t n = f.write((const uint8_t*)&m, sizeof(m));
    f.close();
    return n == sizeof(m);
}
