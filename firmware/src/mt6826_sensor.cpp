// Copyright 2026 Baku Hashimoto. MIT.
#if DD_HARDWARE == 1
#include "mt6826_sensor.h"

void MT6826Sensor::init() {
    spi_bus_config_t bus = {};
    bus.mosi_io_num = PIN_ENC_MOSI;
    bus.miso_io_num = PIN_ENC_MISO;
    bus.sclk_io_num = PIN_ENC_SCK;
    bus.quadwp_io_num = -1;
    bus.quadhd_io_num = -1;
    ESP_ERROR_CHECK(spi_bus_initialize(SPI3_HOST, &bus, SPI_DMA_DISABLED));

    spi_device_interface_config_t dev = {};
    dev.mode = 3;
    dev.clock_speed_hz = 8000000;  // the chip takes 16 MHz; the lines run over a beam of the island
    dev.spics_io_num = PIN_ENC_CS;
    dev.cs_ena_pretrans = 2;
    dev.cs_ena_posttrans = 2;
    dev.queue_size = 1;
    ESP_ERROR_CHECK(spi_bus_add_device(SPI3_HOST, &dev, &device_));
    Sensor::init();
}

float MT6826Sensor::getSensorAngle() {
    // Burst read from 0x003: ANGLE[14:7], ANGLE[6:0] 0, 00000 STATUS[2:0], CRC (X8+X2+X+1)
    static const uint8_t tx[6] = {0xA0, 0x03, 0, 0, 0, 0};
    uint8_t rx[6] = {};
    spi_transaction_t t = {};
    t.length = 48;
    t.tx_buffer = tx;
    t.rx_buffer = rx;
    bool good = spi_device_polling_transmit(device_, &t) == ESP_OK;

    uint8_t crc = 0;
    for (int i = 2; i < 5; i++) {
        crc ^= rx[i];
        for (int b = 0; b < 8; b++) crc = crc & 0x80 ? (crc << 1) ^ 0x07 : crc << 1;
    }
    // All zeros passes the CRC, but is also what a dead line gives
    good = good && crc == rx[5] && (rx[2] | rx[3] | rx[4] | rx[5]);
    if (good) {
        // The chip counts up counterclockwise seen from above (ROT_DIR 0, the factory setting;
        // recorded on the v0.1 unit while the knob was turned clockwise by hand)
        uint32_t code = (uint32_t)(rx[2] << 8 | rx[3]) >> 1;
        angle_ = ((32768 - code) & 0x7FFF) * (_2PI / 32768.0f);
        status_ = rx[4] & 7;
        errors_in_row_ = 0;
    } else {
        errors_++;
        errors_in_row_++;
    }
    return angle_;
}
#endif
