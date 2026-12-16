// 作品データと src/assets/works/ の画像を結びつけ、Astro の画像最適化（WebP 変換・リサイズ）を通す
import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';
import { site, type Work } from './data';

const assetModules = import.meta.glob<{ default: ImageMetadata }>('../assets/works/*.{png,jpg,jpeg,webp,avif}', {
	eager: true,
});

const assetById = new Map<string, ImageMetadata>(
	Object.entries(assetModules).map(([path, mod]) => {
		const id = path.split('/').pop()!.replace(/\.[^.]+$/, '');
		return [id, mod.default];
	}),
);

/** 作品一覧の thumbnail を、ビルド時に Astro で WebP 圧縮・リサイズした URL に差し替えて返す */
export async function worksWithThumbnails(): Promise<Work[]> {
	return Promise.all(
		site.works.map(async (w) => {
			const meta = assetById.get(w.id);
			if (!meta) return w;
			const opt = await getImage({ src: meta, format: 'webp', width: 960 });
			return { ...w, thumbnail: opt.src };
		}),
	);
}
