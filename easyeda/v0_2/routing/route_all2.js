// v0.2 54 mm board, pass 2: only the nets left open by pass 1 (route_all1.js). Existing copper stays.
stack({ boardThicknessMm: 1.2, fallbackCopperThicknessOz: 1, layers: [{ kind: "copper", name: "TOP" }, { kind: "copper", name: "BOTTOM" }] });
onlyNets("MID_N", "EXC_P", "3V3", "ENC_CS", "ENC_SCK", "ENC_MOSI", "ENC_MISO", "ENC_CAL_EN", "VSYS", "LED_DIN", "DRV_AVDD", "MOT_FAULT",
  "ADC_CS1", "USB_DP", "USB_DN", "EN", "SOC", "BOOT", "SOC_RAW", "INHB", "ADC_SCLK", "ADC_MOSI", "CC1_SENSE");
runAll();
