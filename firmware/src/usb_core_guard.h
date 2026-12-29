#pragma once
#include <stdint.h>

// Call every 100 ms or so. Restarts USB endpoints left waiting for data that nobody puts in, and
// returns their bits (bit 3 = the HID reports), 0 when there was nothing to do.
uint32_t usbTxRecover();
