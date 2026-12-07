# Detent Dialのファームウェア

SmartKnob（Copyright 2022 Scott Bezek、Apache 2.0、https://github.com/scottbez1/smartknob ）のファームウェアを元にしている。`src/upstream/`は元のファイルのコピーで、Apache 2.0のまま。それ以外（Copyright 2026 baku89）はGPL-3.0-or-later。

## 構成

- `lib/dd_core/dd_protocol.h`: ホストとの通信の定義。ブラウザ側（`web/src/lib/protocol.ts`）と`tools/dd.py`はここに合わせる
- `lib/dd_core/dd_engine.cpp`: 触覚エンジン。角度と速度からトルクの指令を出す。Arduinoに依存しないので、PC上で試験できる
- `src/motor_task.cpp`: SimpleFOCでモーターを回し、毎周期エンジンを呼ぶ。キャリブレーションは元のコード
- `src/comm_task.cpp`: シリアル通信、ひずみ（HX711）、LED
- `src/display_task.cpp`: 丸いディスプレイ（ダイヤル、値、フィールの名前）。`platformio.ini`の`DD_DISPLAY`で切り替え、向きは`DD_DISPLAY_ROTATION`（2でUSBが上）
- `test/native/test_engine.cpp`: PC上の試験。ロータの簡単なモデルにエンジンをつないで、デテントに落ち着くか、壁で止まるかなどを見る
- `tools/dd.py`: シリアル越しに動作を確かめるコマンド

## 対応している基板

- `view_base`: 元のSmartKnob Viewの基板（ESP32-PICO、TMC6300、MT6701、HX711、LED 8個、GC9A01のディスプレイ）。CH340経由のシリアル、230400bps(macOSのCH340ドライバは460800以上でデータが化ける)
- 新しい基板（ESP32-S3、DRV8311、MT6835、ADS1220が2個、TinyUSBのHID）は未対応。エンジンとプロトコルは共通で使える

## ビルドと書き込み

```
~/.platformio/penv/bin/pio run                 # ビルド
~/.platformio/penv/bin/pio run -t upload       # 書き込み
c++ -std=c++17 -Ilib/dd_core test/native/test_engine.cpp lib/dd_core/*.cpp -o /tmp/t && /tmp/t   # PC上の試験
```

パーティションは元のファームと同じ（`default_ffat.csv`）なので、FFatに保存されたモーターとひずみのキャリブレーションは引き継がれる。

## 動作の確認

```
~/.platformio/penv/bin/python tools/dd.py info
~/.platformio/penv/bin/python tools/dd.py watch 5
~/.platformio/penv/bin/python tools/dd.py profile sine --period-deg 10 --strength 0.5 --click 0.2
~/.platformio/penv/bin/python tools/dd.py profile sine --period-deg 15 --min-deg 0 --max-deg 270 --initial-deg 0
~/.platformio/penv/bin/python tools/dd.py calibrate motor     # ノブに触れないこと
~/.platformio/penv/bin/python tools/dd.py global max_slope 5
~/.platformio/penv/bin/python tools/dd.py calibrate diagnose  # 開ループで回して、モーターの相が欠けていないか見る
~/.platformio/penv/bin/python tools/trace.py table=none strength=0 fly_engage=5 fly_coupling=0.05 fly_decay=0.13 kick=0.5 kick_ms=100 push=1 secs=6   # 空転の時系列
```

## プロファイルの考え方

- デテントは1周期ぶんのトルクの表（エネルギー地形E(θ)の傾きに負号を付けたもの）で渡す。表は`period`ごとに繰り返すか、`PF_TABLE_SPAN`で可動範囲全体に1回だけ張る
- トルクはすべて0〜1の比率。`torque_limit`（グローバル）を掛けてから出力する
- 速度に応じた項: 粘性、クーロン摩擦、仮想の慣性、ガタ（反転したとき地形が遅れてついてくる）
- デテントを越えたとき（`index`が変わったとき）と壁に当たったときに短いパルスを重ねる
- 端: 片側だけのばねと、押し込む向きだけのダンピング。`PF_END_SOFT`で両向きのダンピング（オーバースクロール）。`clutch_angle`を越えると壁がノブと一緒に滑る。`warn_range`で端の手前のデテントを重くする
- 安定性: 表の傾きが`max_slope`を越えるときは強さを自動で下げ、傾きに比例したダンピングを自動で足す。元基板での実測では、制御ループ4kHzで8までは落ち着き、12で発振した（初期値は8）
- 静止時の補正: 止まっているのにトルクが残る位置では、地形のほうをゆっくりノブの位置へずらす（モーターが摩擦に逆らって押し続けないように）
- 発振の保護: 速度の向きが短時間に何度も反転したら（手ではありえない速さ）、ばねのゲインを半分ずつ下げ、ゆっくり戻す。発振が続くとUSBの電源が落ちるため
- トルクの上限（`torque_limit`）の初期値は0.5。元基板をMacに直接つないだ状態でも、0.6の反転パルス（40msずつ）や発振が続いたときにUSBが切断された

- 空転（`fly_engage`、`fly_coupling`、`fly_decay`）: 手の速さが`fly_engage`を越えると仮想の輪がその速さを覚え、手を離したあともモーターがノブを回し続ける。ノブが輪より大きく遅れたら（手で止めたら）離す。空転中はデテントが消え、クリックだけ4割残る
- 駆動（`drive_speed`、`drive_torque`）: 滑るクラッチ越しに一定の速さで回す（ターンテーブル）。`drive_torque`がクラッチの伝える上限
- 押し込みのブレーキ: 空転か駆動のあるプロファイルでは、ノブを押し込む力（ひずみ）に応じて止める
- 速度で消えるデテント（`fade_speed`）、振動（`buzz_amp`、`buzz_hz`）
- 制動の制限（`brake_derate`）: 回転と逆向きのトルクは、速いほど上限を下げる。回っているモーターを制動すると逆起電力のぶん電流が増え、USBの電源が落ちるため。初期値0.006は仮の値
- 起動時に`Reset reason`をログに出す。`BROWNOUT`なら電源が落ちて再起動した

## 2台目の個体

2台目はキャリブレーションが「Unexpected calculated pole pairs」で失敗する。`calibrate diagnose`では、電気角の1/4回転ごとの動きが0°と25°を交互に繰り返し、モーターの1相が出ていない。配線、はんだ、TMC6300の出力を見ること。キャリブレーションでは直らない。

## 元のファームに戻す

`backup/view_base_stock_8MB.bin`が1台目の書き込み前の全領域のバックアップ（2026-12-07）。2台目のバックアップは取っていない。

```
~/.platformio/penv/bin/python ~/.platformio/packages/tool-esptoolpy/esptool.py -p /dev/cu.usbserial-410 -b 230400 write_flash 0 backup/view_base_stock_8MB.bin
```
