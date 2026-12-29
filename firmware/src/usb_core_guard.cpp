// Keeps the start of a USB transfer apart from the USB interrupt. Copyright 2026 Baku Hashimoto. MIT.
//
// The TinyUSB in this Arduino core starts a transfer (dcd_edpt_xfer) from whatever task and CPU core it is
// on. It sets the endpoint's bit in the "FIFO empty" mask by reading, changing and writing the register,
// without a lock, and the interrupt clears bits there the same way. When both do it at once the bit can get
// lost: the FIFO is never filled, the endpoint waits for good, and the knob hears the host but does not
// answer ("Connecting..."). So every transfer starts on the core that has the interrupt, with interrupts
// masked. usbTxRecover() looks for an endpoint left waiting like that and sets its bit again.
// The linker puts these in front of the library's functions (-Wl,--wrap).
#if DD_HARDWARE == 1
#include "usb_core_guard.h"

#include <Arduino.h>

#include "esp_ipc.h"
#include "soc/usb_struct.h"

extern "C" {
void __real_dcd_init(uint8_t rhport);
bool __real_dcd_edpt_xfer(uint8_t rhport, uint8_t ep_addr, uint8_t* buffer, uint16_t total_bytes);
}

static int usb_core = 0;  // where the interrupt is: the core that ran dcd_init
static portMUX_TYPE usb_mux = portMUX_INITIALIZER_UNLOCKED;

// Runs f on the core of the USB interrupt.
static void onUsbCore(void (*f)(void*), void* arg) {
    // Masked, so that the task is not moved to the other core between the check and the work.
    UBaseType_t masked = portSET_INTERRUPT_MASK_FROM_ISR();
    bool here = xPortGetCoreID() == usb_core;
    if (here) f(arg);
    portCLEAR_INTERRUPT_MASK_FROM_ISR(masked);
    if (!here) esp_ipc_call_blocking(usb_core, f, arg);
}

struct Xfer {
    uint8_t rhport, ep_addr;
    uint8_t* buffer;
    uint16_t total_bytes;
    bool ok;
};

static void start(void* arg) {
    Xfer& x = *(Xfer*)arg;
    portENTER_CRITICAL(&usb_mux);
    x.ok = __real_dcd_edpt_xfer(x.rhport, x.ep_addr, x.buffer, x.total_bytes);
    portEXIT_CRITICAL(&usb_mux);
}

extern "C" void __wrap_dcd_init(uint8_t rhport) {
    usb_core = xPortGetCoreID();
    __real_dcd_init(rhport);
}

extern "C" bool __wrap_dcd_edpt_xfer(uint8_t rhport, uint8_t ep_addr, uint8_t* buffer, uint16_t total_bytes) {
    Xfer x = {rhport, ep_addr, buffer, total_bytes, false};
    onUsbCore(start, &x);
    return x.ok;
}

// Bits of the IN endpoints that have a packet to send, an empty FIFO and nobody to fill it.
static uint32_t waiting() {
    uint32_t bits = 0;
    for (int ep = 1; ep < 5; ep++) {
        auto& in = USB0.in_ep_reg[ep];
        uint32_t fifo = (in.diepctl >> 22) & 0xF;
        if (!(in.diepctl & (1u << 31)) || fifo < 1 || fifo > 4) continue;
        bool data = in.dieptsiz & 0x7FFFF;
        bool empty = (in.dtxfsts & 0xFFFF) == (USB0.dieptxf[fifo - 1] >> 16);
        if (data && empty && !(USB0.dtknqr4_fifoemptymsk & (1u << ep))) bits |= 1u << ep;
    }
    return bits;
}

static void refill(void* arg) {
    portENTER_CRITICAL(&usb_mux);
    uint32_t bits = *(uint32_t*)arg & waiting();
    USB0.dtknqr4_fifoemptymsk |= bits;
    *(uint32_t*)arg = bits;
    portEXIT_CRITICAL(&usb_mux);
}

uint32_t usbTxRecover() {
    static uint32_t before = 0;
    uint32_t now = waiting(), stuck = now & before;
    before = now;
    if (stuck) onUsbCore(refill, &stuck);
    return stuck;
}
#endif
