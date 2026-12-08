// The feel last set by a host (profile and globals), kept on FFat so the knob comes
// back with it after a power cycle. Copyright 2026 Baku Hashimoto. GPL-3.0-or-later.
#pragma once
#include <FFat.h>

#include "dd_engine.h"
#include "upstream/configuration.h"

// Globals below the rotor model are stored here; the rotor model has its own file. Only
// the ones a host has set are restored: the rest follow the firmware defaults, so a
// better default in a new firmware is not hidden by a value that was never chosen.
static const uint8_t FEEL_GLOBALS = dd::G_ROTOR_INERTIA;

struct FeelFile {
    uint32_t magic;          // FEEL_MAGIC
    uint16_t header_size;    // sizeof(ProfileHeader): a file from another layout is ignored
    uint8_t globals_count;   // FEEL_GLOBALS
    uint8_t has_profile;     // 0: only globals were set, keep the built-in profile
    uint32_t globals_set;    // bit i: globals[i] was set by a host
    float globals[FEEL_GLOBALS];
    dd::Profile profile;
    uint32_t checksum;       // of everything above: a write cut by a power loss is ignored
};
static const uint32_t FEEL_MAGIC = 0x324C4546;  // 'FEL2'
static const char* const FEEL_PATH = "/feel.bin";

inline uint32_t feelChecksum(const FeelFile& f) {
    const uint8_t* b = (const uint8_t*)&f;
    uint32_t h = 2166136261u;  // FNV-1a
    for (size_t i = 0; i < offsetof(FeelFile, checksum); i++) h = (h ^ b[i]) * 16777619u;
    return h;
}

inline bool loadFeel(FeelFile& out) {
    FatGuard guard(nullptr);
    if (!guard.mounted_) return false;
    File f = FFat.open(FEEL_PATH);
    if (!f) return false;
    size_t n = f.read((uint8_t*)&out, sizeof(out));
    f.close();
    return n == sizeof(out) && out.magic == FEEL_MAGIC && out.header_size == sizeof(dd::ProfileHeader) &&
           out.globals_count == FEEL_GLOBALS && out.checksum == feelChecksum(out);
}

inline bool saveFeel(FeelFile& feel) {
    feel.magic = FEEL_MAGIC;
    feel.header_size = sizeof(dd::ProfileHeader);
    feel.globals_count = FEEL_GLOBALS;
    feel.checksum = feelChecksum(feel);
    FatGuard guard(nullptr);
    if (!guard.mounted_) return false;
    File f = FFat.open(FEEL_PATH, FILE_WRITE);
    if (!f) return false;
    size_t n = f.write((const uint8_t*)&feel, sizeof(feel));
    f.close();
    return n == sizeof(feel);
}
