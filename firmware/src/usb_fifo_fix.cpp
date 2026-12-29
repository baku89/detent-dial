// Puts the USB transmit FIFOs where they belong. Copyright 2026 Baku Hashimoto. MIT.
//
// The TinyUSB in this Arduino core gives each IN endpoint the next free FIFO (1, 2, ...) but writes that
// FIFO's place and size into the register numbered after the endpoint. The HID endpoint 0x83 sends from
// FIFO 1, while FIFO 3 was set up; FIFO 1 kept its reset value, word 512 of a 256-word memory, which
// seems to wrap onto the receive FIFO. A message from the host then broke the report being sent, the
// endpoint answered with errors and the host reset the device: "the knob disconnects".
// The linker puts this in front of the library's function (-Wl,--wrap=dcd_edpt_open).
#if DD_HARDWARE == 1
#include <Arduino.h>

#include "device/dcd.h"
#include "soc/usb_struct.h"

static const uint32_t FIRST = 68;  // words: 52 to receive and 16 for endpoint 0 come first
static const uint32_t WORDS = 47;  // four of them end at word 256, the end of the memory
static const int FIFOS = 4;

extern "C" bool __real_dcd_edpt_open(uint8_t rhport, tusb_desc_endpoint_t const* desc);
extern "C" bool __wrap_dcd_edpt_open(uint8_t rhport, tusb_desc_endpoint_t const* desc) {
    int ep = desc->bEndpointAddress & 0x0F;
    bool in = desc->bEndpointAddress & 0x80;
    // The library ORs the FIFO number in, so one left from an earlier connection would mix with it.
    if (in) USB0.in_ep_reg[ep].diepctl &= ~(0xFu << 22);
    bool ok = __real_dcd_edpt_open(rhport, desc);
    if (in) {
        for (int i = 0; i < FIFOS; i++) USB0.dieptxf[i] = (WORDS << 16) | (FIRST + WORDS * i);
        uint32_t fifo = (USB0.in_ep_reg[ep].diepctl >> 22) & 0xF;
        USB0.grstctl = (fifo << 6) | (1u << 5);  // empty it, so that it starts from its new place
        for (int i = 0; i < 1000 && (USB0.grstctl & (1u << 5)); i++) {
        }
    }
    return ok;
}
#endif
