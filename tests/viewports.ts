/**
 * 最初の画面（ヒーロー）のレイアウト検証で使う画面サイズ一覧と境界値。
 * ブレークポイントは src/lib/board.ts（MOBILE_MAX = 767）と Tailwind の max-md（< 768px）に合わせる。
 */

export type ViewportCategory = 'pc' | 'tablet-portrait' | 'mobile';

export interface HeroViewport {
	/** スクリーンショットのファイル名にも使う識別子 */
	id: string;
	/** レポートに表示する名前 */
	label: string;
	category: ViewportCategory;
	width: number;
	height: number;
}

/** スマホレイアウトの上限幅（src/lib/board.ts の MOBILE_MAX と同値） */
export const MOBILE_MAX_WIDTH = 767;

/**
 * PC（幅 768px 以上）で、最初の画面の下端（棚）が 1 画面に収まる画面高さの下限（px）。
 *
 * HeroSection.astro の PC レイアウトで節が伸び始めない最小高さ（実測・計算ともに一致）:
 *   - 固定ヘッダー（Header.astro: h-14 = 56px + border-b 1px）: 57px
 *   - HeroSection 上余白（pt-[430px]）: 430px
 *   - 出展作品の札（WorksEntryPlate.astro: border 4px + pt-4 16px + 見出し 20px + mt-5 20px + 数値 44px）: 104px
 *     （日付の札は md:absolute のため節の高さを押し広げない）
 *   - HeroSection 下余白（pb-[92px]）: 92px
 *   合計: 57 + 430 + 104 + 92 = 683px
 *
 * 683px 未満では min-h-[calc(100svh-57px)] を超えて節が下へ伸びる仕様（HeroSection.astro 参照）で、
 * さらに棚は節の下端から 14px 上にあるため 669px 未満で棚の下端も画面外へ出る。
 * そのため、棚が画面下端に収まるかの検証は高さ PC_FIT_MIN_HEIGHT（683px）以上の PC・タブレット画面で行う。
 */
export const PC_FIT_MIN_HEIGHT = 683;

/** 検証対象の画面サイズ一覧 */
export const HERO_VIEWPORTS: readonly HeroViewport[] = [
	// ---- PC・ノートPC・タブレット横（幅 768px 以上） ----
	{ id: 'pc-1024x768', label: 'タブレット横 (1024×768)', category: 'pc', width: 1024, height: 768 },
	{ id: 'pc-1100x800', label: '小型PC (1100×800)', category: 'pc', width: 1100, height: 800 },
	{ id: 'pc-1280x600', label: '低高PC・節伸長境界 (1280×600)', category: 'pc', width: 1280, height: 600 },
	{ id: 'pc-1280x720', label: 'HDノートPC (1280×720)', category: 'pc', width: 1280, height: 720 },
	{ id: 'pc-1280x800', label: 'WXGAノートPC (1280×800)', category: 'pc', width: 1280, height: 800 },
	{ id: 'pc-1366x768', label: 'FWXGAノートPC (1366×768)', category: 'pc', width: 1366, height: 768 },
	{ id: 'pc-1440x900', label: 'MacBook Air等 (1440×900)', category: 'pc', width: 1440, height: 900 },
	{ id: 'pc-1512x982', label: 'MacBook Pro 14 (1512×982)', category: 'pc', width: 1512, height: 982 },
	{ id: 'pc-1536x864', label: 'Windows 125% (1536×864)', category: 'pc', width: 1536, height: 864 },
	{ id: 'pc-1600x900', label: 'HD+ (1600×900)', category: 'pc', width: 1600, height: 900 },
	{ id: 'pc-1920x1080', label: 'Full HD (1920×1080)', category: 'pc', width: 1920, height: 1080 },
	{ id: 'pc-2560x1440', label: 'WQHD (2560×1440)', category: 'pc', width: 2560, height: 1440 },

	// ---- タブレット縦（幅 768px 以上・縦長） ----
	{ id: 'tablet-768x1024', label: 'タブレット縦・PC境界 (768×1024)', category: 'tablet-portrait', width: 768, height: 1024 },
	{ id: 'tablet-820x1180', label: 'iPad Air縦 (820×1180)', category: 'tablet-portrait', width: 820, height: 1180 },

	// ---- スマホ（幅 767px 以下） ----
	{ id: 'mobile-360x640', label: '小型Android (360×640)', category: 'mobile', width: 360, height: 640 },
	{ id: 'mobile-375x667', label: 'iPhone SE (375×667)', category: 'mobile', width: 375, height: 667 },
	{ id: 'mobile-375x812', label: 'iPhone mini (375×812)', category: 'mobile', width: 375, height: 812 },
	{ id: 'mobile-390x844', label: 'iPhone標準 (390×844)', category: 'mobile', width: 390, height: 844 },
	{ id: 'mobile-414x896', label: 'iPhone XR等 (414×896)', category: 'mobile', width: 414, height: 896 },
	{ id: 'mobile-430x932', label: 'iPhone Pro Max (430×932)', category: 'mobile', width: 430, height: 932 },
	{ id: 'mobile-767x1024', label: 'スマホ上限境界 (767×1024)', category: 'mobile', width: 767, height: 1024 },
];
