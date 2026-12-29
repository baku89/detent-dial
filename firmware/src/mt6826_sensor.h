// MT6826S magnetic encoder (15 bits, SPI) for the Detent Dial board.
// Copyright 2026 Baku Hashimoto. MIT.
#pragma once

#include <SimpleFOC.h>

#include "driver/spi_master.h"

class MT6826Sensor : public Sensor {
   public:
    void init() override;
    float getSensorAngle() override;  // rad. The sign the host sees comes from SK_INVERT_ROTATION, not from here
    bool ok() const { return errors_in_row_ < 20; }  // false after about 5 ms without a valid reading
    uint32_t errors() const { return errors_; }
    uint8_t status() const { return status_; }  // 1 too fast, 2 weak field, 4 low supply

   private:
    spi_device_handle_t device_ = nullptr;
    float angle_ = 0;
    uint8_t status_ = 0;
    uint32_t errors_ = 0, errors_in_row_ = 0;
};
