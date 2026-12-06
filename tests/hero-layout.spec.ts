import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { HERO_VIEWPORTS, MOBILE_MAX_WIDTH, PC_FIT_MIN_HEIGHT, type HeroViewport } from './viewports';

/** 計測した矩形（ビューポート座標） */
interface Rect {
	left: number;
	top: number;
	right: number;
	bottom: number;
	width: number;
	height: number;
}

interface LabeledRect {
	label: string;
	rect: Rect;
}

interface FontStatus {
	wfActive: boolean;
	wfInactive: boolean;
	wfLoading: boolean;
	futuraLoaded: boolean;
	kozukaLoaded: boolean;
}

/** 1 フレーム分の揺れる要素のスナップショット */
interface DynamicSample {
	titleLetters: LabeledRect[];
	titleCommas: LabeledRect[];
	worksPlateRect: Rect;
	periodPlateRect: Rect;
}

interface HeroMeasurement {
	viewportWidth: number;
	viewportHeight: number;
	scrollWidth: number;
	headerRect: Rect;
	heroRect: Rect;
	shelfRect: Rect;
	worksBoxRect: Rect;
	periodBoxRect: Rect;
	worksPegs: LabeledRect[];
	periodPegs: LabeledRect[];
	periodContents: LabeledRect[];
	samples: DynamicSample[];
	modalMounted: boolean;
	fontStatus: FontStatus;
	maxSwingAmplitudePx: number;
}

/**
 * 許容誤差（px）。
 * - ブラウザのサブピクセル描画の丸め、および planck.js ロープ関節の linearSlop（約 0.25px、hang/view.ts 参照）による
 *   1px 未満の微小なずれで誤検知しないようにする。
 * - 実際の重なりやはみ出しは数 px 以上になるため、レイアウト破綻を見逃さない最小限の値に留める。
 */
const OVERLAP_TOLERANCE_PX = 1;
const EDGE_TOLERANCE_PX = 1;

/** Adobe Fonts（Typekit）と document.fonts の読み込み待ちの上限時間（ms） */
const FONT_WAIT_TIMEOUT_MS = 6000;

/**
 * 吊られた直後の物理の初期挙動が落ち着くまでの待ち時間（ms）。
 * 札（HangLayer）の減衰は linearDamping=1.8 で約 1〜2 秒でほぼ静止する一方、
 * タイトル文字（board-world.ts）は linearDamping=0.15 のため 10 秒以上ゆるやかに振り子運動を続ける。
 * そこで初回待機（800ms）のあと、振り子の約 1 周期ぶん（100ms × 10 回 = 1000ms）を連続計測し、
 * 揺れの全位相で重なり・はみ出しが起きないことを検証する（単発スナップショットの位相ブレを防ぐ）。
 */
const INITIAL_SETTLE_MS = 800;
const SWING_SAMPLE_COUNT = 10;
const SWING_SAMPLE_INTERVAL_MS = 100;

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'test-results', 'hero-screenshots');

function fmtRect(r: Rect): string {
	return `left=${r.left.toFixed(1)}, top=${r.top.toFixed(1)}, right=${r.right.toFixed(1)}, bottom=${r.bottom.toFixed(1)} (${r.width.toFixed(1)}×${r.height.toFixed(1)})`;
}

/** 2 つの矩形の重なり幅・高さを返す（許容誤差以下なら重なりなしとして null） */
function rectOverlap(a: Rect, b: Rect, tolerance = OVERLAP_TOLERANCE_PX): { x: number; y: number } | null {
	const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
	const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
	if (x > tolerance && y > tolerance) {
		return { x, y };
	}
	return null;
}

/** 2 つの矩形間の最短距離（重なっていれば負の重複量）を返す */
function rectClearance(a: Rect, b: Rect): number {
	const dx = Math.max(a.left - b.right, b.left - a.right);
	const dy = Math.max(a.top - b.bottom, b.top - a.bottom);
	if (dx >= 0 && dy >= 0) return Math.hypot(dx, dy);
	return Math.max(dx, dy);
}

/**
 * ページを開き、吊られたタイトル・札の描画とフォント読み込みの完了を待つ。
 * ステートメントのモーダルは閉じない（閉じるとタイトル文字が落ちる仕様のため）。
 */
async function loadAndWaitHero(page: Page, vp: HeroViewport): Promise<void> {
	await page.setViewportSize({ width: vp.width, height: vp.height });
	await page.goto('/', { waitUntil: 'domcontentloaded' });

	// React island（HangingTitle / HangLayer / StatementModal）の初回描画を待つ
	await page.waitForFunction(
		() => {
			const hero = document.querySelector('[data-section="hero"]');
			if (!hero) return false;
			const letters = hero.querySelectorAll('[data-title-letter] path');
			const pegs = document.querySelectorAll('[data-board] [data-hang-g] [data-hook="peg"]');
			const shelf = hero.querySelector('[data-shelf]');
			return letters.length === 10 && pegs.length > 0 && shelf !== null;
		},
		undefined,
		{ timeout: 15_000 },
	);

	// Adobe Fonts（Typekit）と Web フォントの完了を待つ。
	// オフライン環境や Typekit 到達不能時は scriptTimeout（3 秒）で wf-inactive になるか、
	// ここでの上限時間（FONT_WAIT_TIMEOUT_MS）で抜けてテストを継続する。
	await page.evaluate(async (timeoutMs) => {
		const deadline = Date.now() + timeoutMs;

		// Typekit のクラスが wf-loading から wf-active / wf-inactive へ切り替わるまで待つ
		await new Promise<void>((resolve) => {
			const check = () => {
				const cl = document.documentElement.classList;
				if (!cl.contains('wf-loading') || cl.contains('wf-active') || cl.contains('wf-inactive') || Date.now() >= deadline) {
					resolve();
					return;
				}
				window.setTimeout(check, 50);
			};
			check();
		});

		// document.fonts.ready も残り時間の範囲で待つ
		const remaining = Math.max(0, deadline - Date.now());
		if (document.fonts && remaining > 0) {
			await Promise.race([
				document.fonts.ready.then(() => undefined),
				new Promise<void>((resolve) => window.setTimeout(resolve, remaining)),
			]);
		}
	}, FONT_WAIT_TIMEOUT_MS);

	// フォント読み込み後の TitleScene / HangScene の再計測（requestAnimationFrame）を反映させる
	await page.evaluate(
		() =>
			new Promise<void>((resolve) => {
				requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
			}),
	);
}

/** 初期待機後、揺れの 1 周期ぶんを連続サンプリングして各要素の矩形を計測する */
async function measureHero(page: Page): Promise<HeroMeasurement> {
	return page.evaluate(
		async ({ initialSettleMs, sampleCount, sampleIntervalMs }) => {
			const toRect = (el: Element): Rect => {
				const r = el.getBoundingClientRect();
				return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
			};

			// 初期の配置・再計測直後の揺らぎが落ち着くまで待つ
			await new Promise<void>((resolve) => window.setTimeout(resolve, initialSettleMs));

			const header = document.querySelector('header');
			const hero = document.querySelector('[data-section="hero"]');
			const shelf = hero?.querySelector('[data-shelf]');
			const worksBox = hero?.querySelector('[data-hero-works]');
			const worksPlate = worksBox?.querySelector<HTMLElement>('[data-hang]');
			const periodBox = hero?.querySelector('[data-hero-period]');
			const periodPlate = periodBox?.querySelector<HTMLElement>('[data-hang]');

			if (!header || !hero || !shelf || !worksBox || !worksPlate || !periodBox || !periodPlate) {
				throw new Error('最初の画面の必須要素が見つかりません');
			}

			// 揺れる要素（タイトル文字・読点・札本体）を複数フレームにわたって計測する
			const samples: DynamicSample[] = [];
			for (let s = 0; s < sampleCount; s++) {
				const letterGroups = Array.from(hero.querySelectorAll<SVGGElement>('[data-title-letter]'));
				const titleLetters: LabeledRect[] = letterGroups.map((g, idx) => {
					const ch = g.getAttribute('data-title-letter') ?? '?';
					const p = g.querySelector('path');
					if (!p) throw new Error(`文字「${ch}」の path が見つかりません`);
					return { label: `文字「${ch}」(#${idx + 1})`, rect: toRect(p) };
				});

				// 読点（[data-title-letter] と同じ letters レイヤー直下の固定 path）
				const lettersLayer = letterGroups[0]?.parentElement;
				const commaPaths = lettersLayer
					? Array.from(lettersLayer.children).filter((el) => el.tagName.toLowerCase() === 'path')
					: [];
				const titleCommas: LabeledRect[] = commaPaths.map((p, idx) => ({
					label: `読点「、」(${idx + 1}段目)`,
					rect: toRect(p),
				}));

				samples.push({
					titleLetters,
					titleCommas,
					worksPlateRect: toRect(worksPlate),
					periodPlateRect: toRect(periodPlate),
				});

				if (s < sampleCount - 1) {
					await new Promise<void>((resolve) => window.setTimeout(resolve, sampleIntervalMs));
				}
			}

			// サンプリング期間中の最大振れ幅（診断用）
			let maxSwingAmplitudePx = 0;
			if (samples.length >= 2) {
				const letterCount = samples[0].titleLetters.length;
				for (let i = 0; i < letterCount; i++) {
					let minL = Infinity;
					let maxL = -Infinity;
					let minT = Infinity;
					let maxT = -Infinity;
					for (const sample of samples) {
						const r = sample.titleLetters[i]?.rect;
						if (!r) continue;
						minL = Math.min(minL, r.left);
						maxL = Math.max(maxL, r.left);
						minT = Math.min(minT, r.top);
						maxT = Math.max(maxT, r.top);
					}
					maxSwingAmplitudePx = Math.max(maxSwingAmplitudePx, maxL - minL, maxT - minT);
				}
			}

			// HangLayer の [data-hang-g] を、吊られる側の孔（[data-hook="end"]）の位置から各札に対応付ける。
			// フォント読み込み後の再計測で <g> が末尾へ作り直されても、DOM 順に依存せず正確に特定できる。
			const hangGroups = Array.from(document.querySelectorAll<SVGGElement>('[data-board] [data-hang-g]'));
			const findPegsForPlate = (plateEl: HTMLElement, plateLabel: string): LabeledRect[] => {
				const plateRect = plateEl.getBoundingClientRect();
				const fractions = (plateEl.dataset.hang ?? '0.5').split(',').map(Number);
				const expectedEnds = fractions.map((f) => ({
					x: plateRect.left + plateRect.width * f,
					y: plateRect.top + 9, // GROMMET_OFFSET = 9（src/lib/board.ts）
				}));

				let bestGroup: SVGGElement | null = null;
				let bestScore = Infinity;

				for (const g of hangGroups) {
					const ends = Array.from(g.querySelectorAll('[data-hook="end"]'));
					if (ends.length !== expectedEnds.length) continue;
					let score = 0;
					for (let i = 0; i < ends.length; i++) {
						const er = ends[i].getBoundingClientRect();
						const cx = er.left + er.width / 2;
						const cy = er.top + er.height / 2;
						score += Math.hypot(cx - expectedEnds[i].x, cy - expectedEnds[i].y);
					}
					if (score < bestScore) {
						bestScore = score;
						bestGroup = g;
					}
				}

				// 格子吸着の最大ずれ（step/2 = 17px）+ わずかな揺らぎを考慮した上限
				if (!bestGroup || bestScore > expectedEnds.length * 40) {
					return [];
				}
				const pegs = Array.from(bestGroup.querySelectorAll('[data-hook="peg"]'));
				return pegs.map((peg, idx) => ({
					label: `${plateLabel}のペグ#${idx + 1}`,
					rect: toRect(peg),
				}));
			};

			const worksPegs = findPegsForPlate(worksPlate, '出展作品の札');
			const periodPegs = findPegsForPlate(periodPlate, '日付の札');

			// 日付の札の中の可視要素（.sr-only はスクリーンリーダー用の非表示テキストのため除外）
			const periodContents: LabeledRect[] = [];
			const contentNodes = Array.from(periodBox.querySelectorAll('p, a, svg, span'));
			for (const el of contentNodes) {
				if (el.classList.contains('sr-only') || el.closest('.sr-only')) continue;
				const r = toRect(el);
				if (r.width === 0 || r.height === 0) continue;
				const tag = el.tagName.toLowerCase();
				const rawText = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
				const snippet = rawText ? `「${rawText.slice(0, 20)}」` : '';
				periodContents.push({ label: `日付の札内 <${tag}>${snippet}`, rect: r });
			}

			// ステートメントのモーダルが閉じられずに残っているか
			const modalMounted = document.querySelector('[role="dialog"][aria-labelledby="statement-title"]') !== null;

			// フォント読み込み状態の記録
			const cl = document.documentElement.classList;
			const loadedFamilies = new Set<string>();
			if (document.fonts) {
				for (const face of document.fonts) {
					if (face.status === 'loaded') {
						loadedFamilies.add(face.family.replace(/^["']|["']$/g, '').toLowerCase());
					}
				}
			}
			const fontStatus: FontStatus = {
				wfActive: cl.contains('wf-active'),
				wfInactive: cl.contains('wf-inactive'),
				wfLoading: cl.contains('wf-loading'),
				futuraLoaded: loadedFamilies.has('futura-pt'),
				kozukaLoaded: loadedFamilies.has('kozuka-gothic-pr6n'),
			};

			return {
				viewportWidth: window.innerWidth,
				viewportHeight: window.innerHeight,
				scrollWidth: document.documentElement.scrollWidth,
				headerRect: toRect(header),
				heroRect: toRect(hero),
				shelfRect: toRect(shelf),
				worksBoxRect: toRect(worksBox),
				periodBoxRect: toRect(periodBox),
				worksPegs,
				periodPegs,
				periodContents,
				samples,
				modalMounted,
				fontStatus,
				maxSwingAmplitudePx,
			};
		},
		{
			initialSettleMs: INITIAL_SETTLE_MS,
			sampleCount: SWING_SAMPLE_COUNT,
			sampleIntervalMs: SWING_SAMPLE_INTERVAL_MS,
		},
	);
}

/**
 * スクリーンショット撮影用：モーダルを「閉じずに」見た目だけ非表示にする。
 * 閉じる操作（statementClosed イベント発火）は一切行わないため、タイトルは吊られたままになる。
 */
async function hideModalForScreenshot(page: Page): Promise<void> {
	await page.evaluate(() => {
		const dialog = document.querySelector('[role="dialog"][aria-labelledby="statement-title"]');
		const overlay = dialog?.closest<HTMLElement>('[data-lenis-prevent]');
		if (overlay) {
			overlay.style.visibility = 'hidden';
		}
	});
}

test.describe('最初の画面（ヒーロー）のレイアウト検証', () => {
	test.beforeAll(() => {
		fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
	});

	for (const vp of HERO_VIEWPORTS) {
		test(vp.label, async ({ page }, testInfo) => {
			await loadAndWaitHero(page, vp);
			const m = await measureHero(page);

			// スクリーンショットを撮影（モーダルは閉じずに非表示化して背後のヒーローを写す）
			await hideModalForScreenshot(page);
			const screenshotPath = path.join(SCREENSHOT_DIR, `${vp.id}.png`);
			await page.screenshot({ path: screenshotPath, fullPage: false });
			await testInfo.attach(`hero-${vp.id}`, { path: screenshotPath, contentType: 'image/png' });

			const isMobile = vp.width <= MOBILE_MAX_WIDTH;
			const failures: string[] = [];
			const latest = m.samples[m.samples.length - 1];

			// 前提チェック：モーダルを閉じていないこと・要素数が揃っていること
			if (!m.modalMounted) {
				failures.push('ステートメントのモーダルが存在しません（吊られた状態の前提が崩れています）');
			}
			if (latest.titleLetters.length !== 10) {
				failures.push(`タイトル文字の個数が想定外です: 実測 ${latest.titleLetters.length} 個（期待 10 個）`);
			}
			if (latest.titleCommas.length !== 3) {
				failures.push(`タイトル読点の個数が想定外です: 実測 ${latest.titleCommas.length} 個（期待 3 個）`);
			}
			if (m.worksPegs.length !== 2) {
				failures.push(`出展作品の札のペグを特定できませんでした: 実測 ${m.worksPegs.length} 本（期待 2 本）`);
			}
			if (m.periodPegs.length !== 2) {
				failures.push(`日付の札のペグを特定できませんでした: 実測 ${m.periodPegs.length} 本（期待 2 本）`);
			}

			// 1. 横スクロールが出ないこと
			if (m.scrollWidth > vp.width + EDGE_TOLERANCE_PX) {
				failures.push(
					`[横スクロール] scrollWidth=${m.scrollWidth}px > 画面幅=${vp.width}px（超過 ${(m.scrollWidth - vp.width).toFixed(1)}px）`,
				);
			}

			// 2. PC（幅 768px 以上）かつ画面高さが下限以上のとき、最初の画面の下端（棚）が画面内に収まること
			if (!isMobile && vp.height >= PC_FIT_MIN_HEIGHT) {
				if (m.shelfRect.bottom > vp.height + EDGE_TOLERANCE_PX) {
					failures.push(
						`[棚のはみ出し] 棚([data-shelf])下端=${m.shelfRect.bottom.toFixed(1)}px > 画面高さ=${vp.height}px（超過 ${(m.shelfRect.bottom - vp.height).toFixed(1)}px、hero下端=${m.heroRect.bottom.toFixed(1)}px）`,
					);
				}
				if (m.heroRect.bottom > vp.height + EDGE_TOLERANCE_PX) {
					failures.push(
						`[最初の画面の伸長] hero下端=${m.heroRect.bottom.toFixed(1)}px > 画面高さ=${vp.height}px（超過 ${(m.heroRect.bottom - vp.height).toFixed(1)}px）`,
					);
				}
			}

			// 複数フレームの計測から、各ペアの最大の重なり・最小の空き距離を集計する
			const plateBoxes: LabeledRect[] = [
				{ label: '出展作品の札([data-hero-works])', rect: m.worksBoxRect },
				{ label: '日付の札([data-hero-period])', rect: m.periodBoxRect },
			];
			const allPlatePegs: LabeledRect[] = [...m.worksPegs, ...m.periodPegs];

			// 同じ要素ペアの失敗を重複報告しないよう、最大の重なりだけ保持する
			const worstPlateOverlaps = new Map<string, { msg: string; area: number }>();
			const worstPegOverlaps = new Map<string, { msg: string; area: number }>();
			const worstHorizontalOverflows = new Map<string, { msg: string; excess: number }>();
			let minClearanceToPlate = Infinity;
			let minClearanceToPeg = Infinity;
			let minClearanceToPegDetail = '';

			for (const sample of m.samples) {
				const allGlyphs: LabeledRect[] = [...sample.titleLetters, ...sample.titleCommas];

				// 3. タイトルの各文字と読点が、出展作品の札・日付の札の外側の箱の矩形に重ならないこと
				for (const glyph of allGlyphs) {
					for (const plate of plateBoxes) {
						minClearanceToPlate = Math.min(minClearanceToPlate, rectClearance(glyph.rect, plate.rect));
						const ov = rectOverlap(glyph.rect, plate.rect);
						if (ov) {
							const key = `${glyph.label}::${plate.label}`;
							const area = ov.x * ov.y;
							const prev = worstPlateOverlaps.get(key);
							if (!prev || area > prev.area) {
								worstPlateOverlaps.set(key, {
									area,
									msg: `[タイトル×札の重なり] ${glyph.label} と ${plate.label} が重なっています（重なり 幅=${ov.x.toFixed(1)}px × 高さ=${ov.y.toFixed(1)}px / ${glyph.label}: ${fmtRect(glyph.rect)} / ${plate.label}: ${fmtRect(plate.rect)}）`,
								});
							}
						}
					}
				}

				// 4. タイトルの文字（読点含む）が、出展作品の札・日付の札を吊るペグの頭に重ならないこと
				for (const glyph of allGlyphs) {
					for (const peg of allPlatePegs) {
						const cl = rectClearance(glyph.rect, peg.rect);
						if (cl < minClearanceToPeg) {
							minClearanceToPeg = cl;
							minClearanceToPegDetail = `${glyph.label}↔${peg.label}`;
						}
						const ov = rectOverlap(glyph.rect, peg.rect);
						if (ov) {
							const key = `${glyph.label}::${peg.label}`;
							const area = ov.x * ov.y;
							const prev = worstPegOverlaps.get(key);
							if (!prev || area > prev.area) {
								worstPegOverlaps.set(key, {
									area,
									msg: `[タイトル×ペグの重なり] ${glyph.label} と ${peg.label} が重なっています（重なり 幅=${ov.x.toFixed(1)}px × 高さ=${ov.y.toFixed(1)}px / ${glyph.label}: ${fmtRect(glyph.rect)} / ${peg.label}: ${fmtRect(peg.rect)}）`,
								});
							}
						}
					}
				}

				// 5. タイトル・札が画面の左右にはみ出さないこと
				const horizontalTargets: LabeledRect[] = [
					...allGlyphs,
					{ label: '出展作品の札([data-hero-works])', rect: m.worksBoxRect },
					{ label: '出展作品の札(.plate)', rect: sample.worksPlateRect },
					{ label: '日付の札([data-hero-period])', rect: m.periodBoxRect },
					{ label: '日付の札(.plate)', rect: sample.periodPlateRect },
				];
				for (const target of horizontalTargets) {
					if (target.rect.left < -EDGE_TOLERANCE_PX) {
						const excess = -target.rect.left;
						const key = `L::${target.label}`;
						const prev = worstHorizontalOverflows.get(key);
						if (!prev || excess > prev.excess) {
							worstHorizontalOverflows.set(key, {
								excess,
								msg: `[左はみ出し] ${target.label} が画面左端をはみ出しています（left=${target.rect.left.toFixed(1)}px、超過 ${excess.toFixed(1)}px）`,
							});
						}
					}
					if (target.rect.right > vp.width + EDGE_TOLERANCE_PX) {
						const excess = target.rect.right - vp.width;
						const key = `R::${target.label}`;
						const prev = worstHorizontalOverflows.get(key);
						if (!prev || excess > prev.excess) {
							worstHorizontalOverflows.set(key, {
								excess,
								msg: `[右はみ出し] ${target.label} が画面右端をはみ出しています（right=${target.rect.right.toFixed(1)}px > 画面幅=${vp.width}px、超過 ${excess.toFixed(1)}px）`,
							});
						}
					}
				}
			}

			for (const v of worstPlateOverlaps.values()) failures.push(v.msg);
			for (const v of worstPegOverlaps.values()) failures.push(v.msg);
			for (const v of worstHorizontalOverflows.values()) failures.push(v.msg);

			// 出展作品の札と日付の札どうしが重ならないこと（PC の狭い画面を含む）
			const platePairOv = rectOverlap(m.worksBoxRect, m.periodBoxRect);
			if (platePairOv) {
				failures.push(
					`[札どうしの重なり] 出展作品の札([data-hero-works]) と 日付の札([data-hero-period]) が重なっています（重なり 幅=${platePairOv.x.toFixed(1)}px × 高さ=${platePairOv.y.toFixed(1)}px）`,
				);
			}

			// 6. 日付の札の中身が画面からはみ出さないこと
			for (const item of m.periodContents) {
				if (item.rect.left < -EDGE_TOLERANCE_PX) {
					failures.push(
						`[日付の札中身・左はみ出し] ${item.label} が画面左端をはみ出しています（left=${item.rect.left.toFixed(1)}px、超過 ${(-item.rect.left).toFixed(1)}px）`,
					);
				}
				if (item.rect.right > vp.width + EDGE_TOLERANCE_PX) {
					failures.push(
						`[日付の札中身・右はみ出し] ${item.label} が画面右端をはみ出しています（right=${item.rect.right.toFixed(1)}px > 画面幅=${vp.width}px、超過 ${(item.rect.right - vp.width).toFixed(1)}px）`,
					);
				}
				if (!isMobile && vp.height >= PC_FIT_MIN_HEIGHT && item.rect.bottom > vp.height + EDGE_TOLERANCE_PX) {
					failures.push(
						`[日付の札中身・下はみ出し] ${item.label} が画面下端をはみ出しています（bottom=${item.rect.bottom.toFixed(1)}px > 画面高さ=${vp.height}px、超過 ${(item.rect.bottom - vp.height).toFixed(1)}px）`,
					);
				}
			}

			// 7. スマホでは、タイトル・出展作品の札・日付の札が縦に重ならずに並ぶこと
			if (isMobile) {
				const maxTitleBottom = Math.max(
					...m.samples.flatMap((s) => [...s.titleLetters, ...s.titleCommas].map((g) => g.rect.bottom)),
				);
				if (maxTitleBottom > m.worksBoxRect.top + OVERLAP_TOLERANCE_PX) {
					failures.push(
						`[スマホ縦並び崩れ] タイトル下端(${maxTitleBottom.toFixed(1)}px)が出展作品の札上端(${m.worksBoxRect.top.toFixed(1)}px)より下にあります（重なり ${(maxTitleBottom - m.worksBoxRect.top).toFixed(1)}px）`,
					);
				}
				if (m.worksBoxRect.bottom > m.periodBoxRect.top + OVERLAP_TOLERANCE_PX) {
					failures.push(
						`[スマホ縦並び崩れ] 出展作品の札下端(${m.worksBoxRect.bottom.toFixed(1)}px)が日付の札上端(${m.periodBoxRect.top.toFixed(1)}px)より下にあります（重なり ${(m.worksBoxRect.bottom - m.periodBoxRect.top).toFixed(1)}px）`,
					);
				}
				// 日付の札のペグが上の出展作品の札に重なっていないかも確認する
				for (const peg of m.periodPegs) {
					const ov = rectOverlap(m.worksBoxRect, peg.rect);
					if (ov) {
						failures.push(
							`[スマホ縦並び崩れ] 出展作品の札([data-hero-works])と${peg.label}が重なっています（重なり 幅=${ov.x.toFixed(1)}px × 高さ=${ov.y.toFixed(1)}px）`,
						);
					}
				}
			}

			// 実行時の診断情報（フォント・揺れ幅・最小空き距離・下端位置）をアノテーションに記録する
			testInfo.annotations.push({
				type: 'diagnostics',
				description: [
					`fonts(wfActive=${m.fontStatus.wfActive}, futura=${m.fontStatus.futuraLoaded}, kozuka=${m.fontStatus.kozukaLoaded})`,
					`swingAmp=${m.maxSwingAmplitudePx.toFixed(1)}px`,
					`minPlateGap=${minClearanceToPlate.toFixed(1)}px`,
					`minPegGap=${minClearanceToPeg.toFixed(1)}px(${minClearanceToPegDetail})`,
					`heroBottom=${m.heroRect.bottom.toFixed(1)}`,
					`shelfBottom=${m.shelfRect.bottom.toFixed(1)}`,
				].join(' | '),
			});

			expect(
				failures,
				`画面「${vp.label}」で ${failures.length} 件のレイアウト異常を検出:\n` +
					failures.map((f, i) => `  ${i + 1}. ${f}`).join('\n'),
			).toEqual([]);
		});
	}
});
