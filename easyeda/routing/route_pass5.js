// Pass 5: only the nets left open after pass 4. The GND fence along the slits has been removed first
// (the router treated it as dead-end copper and discarded its KRT stage). The beam/island keepouts stay.
stack({ boardThicknessMm: 1.6, fallbackCopperThicknessOz: 1, layers: [{ kind: "copper", name: "TOP" }, { kind: "copper", name: "BOTTOM" }] });
onlyNets("ADC_CS1", "ADC_DRDY2", "ADC_MISO", "ADC_MOSI", "ADC_SCLK", "DRV_CP", "ENC_CAL_EN", "ENC_CS", "EXC_P",
  "LED_D2", "LED_D3", "LED_DATA", "MOT_EN", "MOT_FAULT", "SOA_RAW", "SOB_RAW");
signalNet("EXC_P", { viaPreference: "avoid" });
runAll();
