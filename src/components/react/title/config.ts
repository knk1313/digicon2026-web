// 吊られたタイトルの決まった値（配置・手触り）

export const ROWS = ['つなぐ、', 'かわる、', 'うまれる、'];

// ペグは段ごとに、その段の文字のすぐ上の孔の列に置く（段の間隔 dy は孔の格子の 4 つ分なので、どの段もワイヤーの長さがそろう）。
// 環からこれだけ（孔の間隔に対する割合）は離して、それより上でいちばん近い孔の列を選ぶ
export const TITLE_PEG_GAP = 0.25;
/** 文字の当たりの多角形の頂点の上限（planck は 12 まで） */
export const MAX_VERTS = 10;
/** 巻き上げの速さ（1/秒。大きいほど速く縮む） */
export const REEL_RATE = 3.5;
/** ワイヤーの先を引いているとき、指からこの距離（px）以内の文字を相手にする（ib/tie.js と同じ） */
export const NEAR_RADIUS = 46;
/** つまんでいる文字の回転の減り方と、回る速さの上限（ラジアン/秒）。重心から外れた点をつまんでも、ぐるぐる回り続けない */
export const DRAG_ANGULAR_DAMPING = 9;
export const DRAG_MAX_SPIN = 6;
/** つまんでいた文字を離したときの速さの上限（px/秒）。投げても画面の外まで吹っ飛ばないように */
export const THROW_MAX_SPEED = 450;
/** 一斉に落ちるとき、切れたワイヤーの先が跳ねる強さ（文字の大きさ 96px のとき） */
export const SNAP_KICK = 300;
/** ふだんの回転の減り方（board-world.ts の createPolygon と同じ） */
export const LETTER_ANGULAR_DAMPING = 1.5;

/** タイトルの配置。値は docs/design/tokens.md の「タイトルの配置」 */
export interface TitleLayout {
	x0: number;
	y0: number;
	adv: number;
	roff: number;
	dy: number;
	size: number;
}

/** PC のタイトルの文字の大きさの範囲（px）。画面に合わせて TitleScene.ts がこの範囲で選ぶ */
export const TITLE_SIZE_MAX = 160;
export const TITLE_SIZE_MIN = 72;

/**
 * PC のタイトルの配置を文字の大きさから作る。96px のときに元の配置（送り 102・段の間隔 136）になる比にしてある。
 * 送りは大きさの 17/16、段の間隔は大きさの 1.25 倍 + 16px。
 * 送りと段の間隔は孔の間隔の倍数とは限らない。ペグは孔に吸着するので、文字の中心とペグが数 px ずれることがある
 */
export function desktopLayout(size: number): TitleLayout {
	return { x0: 84, y0: 60, adv: Math.round((size * 17) / 16), roff: 34, dy: Math.round(size * 1.25 + 16), size };
}

export const TITLE_LAYOUT: { desktop: TitleLayout; phone: TitleLayout } = {
	desktop: desktopLayout(96),
	phone: { x0: 20, y0: 92, adv: 66, roff: 22, dy: 88, size: 60 },
};

/** タイトルの右端と日付の札のあいだに最低限空ける距離（px） */
export const TITLE_RIGHT_GAP = 48;
/** タイトルの下端と、出展作品の札を吊るペグの頭のあいだに最低限空ける距離（px） */
export const TITLE_BOTTOM_GAP = 8;
