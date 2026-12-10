## 概要

筑波大学情報学群情報メディア創成学類開講の授業「ディジタルコンテンツ表現実習」の2026年度制作展のWebサイトです。

## 技術スタック

| 役割 | 使うもの |
| --- | --- |
| フレームワーク | Astro |
| UIコンポーネント | React |
| スタイル | Tailwind CSS |
| 3D表現 | React Three Fiber（Three.js） |
| 2D物理（吊る・落ちる・ぶつかる） | planck.js（Box2D） |
| スクロール | Lenis |
| 作品の埋め込み | iframe |

## レイアウト自動テスト

最初の画面（ヒーロー）が PC・タブレット・スマホの各画面サイズで破綻していないか（横スクロール、棚の収まり、タイトルと札・ペグの重なり、画面端からのはみ出し）を Playwright（Chromium）で検証します。

### 初回準備

```bash
npm install
npx playwright install chromium
```

### 実行方法

```bash
npm run test:layout
```

- 実行すると `astro build` の結果を `astro preview`（既定ポート `4322`、環境変数 `PLAYWRIGHT_PORT` で変更可能）で配信し、全画面サイズを自動で検証します。開発サーバー（`4321`）は停止・干渉しません。
- 各画面のスクリーンショットは `test-results/hero-screenshots/` に保存されます（モーダルは閉じずに見た目だけ非表示にして撮影します）。
- 対象画面の定義は `tests/viewports.ts`、検証本体は `tests/hero-layout.spec.ts` にあります。

