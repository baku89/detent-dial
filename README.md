# Detent Dial

A haptic knob whose feel is defined in software: detents, end stops, friction, inertia, free-spinning scroll and a motor-driven turntable, all improvised from the browser. It is a modified version of [SmartKnob](https://github.com/scottbez1/smartknob) by Scott Bezek (Copyright 2022 Scott Bezek, Apache 2.0 / CC BY 4.0).

Demo: https://baku89.github.io/detent-dial/ (runs with a built-in simulator; Chrome or Edge on desktop can connect to a real knob over Web Serial)

ソフトウェアで触り心地を決めるハプティックノブ。[SmartKnob](https://github.com/scottbez1/smartknob)（Scott Bezek）を元に、ディスプレイをなくして小さくし、触り心地をブラウザからその場で作れるようにしている。

## 状態（2026-12-08）

作っている途中のもので、まだ製品ではない。

- ファームウェア、ブラウザのライブラリとデモ: 元のSmartKnob Viewの基板（`view_base`）で動いている
- 新しい基板（ESP32-S3、DRV8311、MT6835、ADS1220が2個）: 設計データはあるが、まだ製造も動作確認もしていない。ファームウェアも未対応
- 機構: 初稿

## 中身

| フォルダ | 内容 |
|---|---|
| `firmware/` | ファームウェア（PlatformIO）。触覚エンジン、通信、ディスプレイ。[README](firmware/README.md) |
| `web/` | ブラウザのライブラリとデモ（TypeScript、Vue、[Tweeq](https://github.com/baku89/tweeq)）。[README](web/README.md) |
| `easyeda/` | 新しい基板の回路と配置、配線（EasyEDA Pro）と、それを作ったスクリプト |
| `fab/` | 基板の製造用ファイル（ガーバー、BOM、CPL） |
| `cad/` | 機構（Fusion、STEP）。[README](cad/README.md) |
| `docs/` | 部品と寸法の検討 |

## 触り心地の作り方

ノブに渡すのは「プロファイル」1つで、エネルギーの地形（デテントの形）、粘性、摩擦、慣性、端の壁、クリック、空転、駆動などをまとめたもの。デモでは、値の種類（数、選択肢、オンオフ、角度など）と触り心地を選ぶか、項目を直接いじって作る。通信の定義は`firmware/lib/dd_core/dd_protocol.h`、エンジンは`firmware/lib/dd_core/dd_engine.cpp`で、ブラウザのシミュレーターも同じ計算をしている。

## ライセンス

元のSmartKnobは、ソフトウェアと回路、ドキュメントがApache License 2.0、機構がCC BY 4.0（Copyright 2022 Scott Bezek）。

Detent Dialで加えた部分（Copyright 2026 baku89）は次のとおり。

- ファームウェアとブラウザのコード: GPL-3.0-or-later
- 基板: CERN-OHL-S-2.0
- 機構とドキュメント: CC BY-SA 4.0

SmartKnob本家に取り込む目的であれば、本家と同じライセンスで使える（追加の許諾）。全文と詳細は[LICENSE.md](LICENSE.md)と`LICENSES/`にある。
