# ロゴ

20×20の塗りの円に、リング幅2、線幅2、内側のR 1。線は中心から2離れたところから右上45°のリングまで。寸法の取り方はTweeqとGlispのロゴに合わせている。

- `logo.svg`: OSのダークモードで自動的に反転する版（Webサイトやドキュメント用）
- `logo-black.svg`、`logo-white.svg`: 色を固定した版（READMEの`<picture>`、印刷、シルク用）
- `logo-black-512.png`、`logo-white-512.png`: 背景が透明のPNG
- `gen.py`: パスを生成するスクリプト。採用したのは`pointer(u0=2)`
- `candidates/`: 検討した候補

Webのデモは`web/public/icon.svg`（黒の単色）と`web/index.html`のファビコン（アプリの配色）に同じパスを入れている。
