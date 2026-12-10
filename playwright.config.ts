import { defineConfig, devices } from '@playwright/test';

// 開発サーバー（既定の 4321 番ポート）と競合させないため、テスト用の配信には別ポートを使う
const PORT = Number(process.env.PLAYWRIGHT_PORT ?? '4322');
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
	testDir: './tests',
	outputDir: './test-results',
	// 物理演算やフォント読み込み待ちを含むため、1 画面あたりの上限に余裕を持たせる
	timeout: 30_000,
	fullyParallel: true,
	workers: process.env.CI ? 2 : 4,
	retries: 0,
	reporter: [['list']],
	use: {
		baseURL: BASE_URL,
		// スクリーンショットはテスト内で全画面ぶん明示保存するため、失敗時自動保存は無効化しないでおく
		screenshot: 'off',
		trace: 'off',
	},
	projects: [
		{
			name: 'chromium',
			use: {
				...devices['Desktop Chrome'],
			},
		},
	],
	// 本番ビルド（astro build）の結果を astro preview で配信して検証する。
	// 開発サーバー（4321）に触れずに済み、本番と同じ最適化済み CSS・画像・バンドルで確認できるため。
	webServer: {
		command: `npm run build && npm run preview -- --port ${PORT} --host 127.0.0.1`,
		url: BASE_URL,
		reuseExistingServer: false,
		timeout: 120_000,
	},
});
