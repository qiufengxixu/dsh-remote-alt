/** 已下载过的附件图片字节（按 attachmentId 复用），纯数据、无 React 依赖。 */
import type { ArchiveImageData } from './archive-format';

/** 最多留多少张；图片字节可能很大，别无限占内存。 */
const MAX_IMAGES = 64;

const cache = new Map<string, ArchiveImageData>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // 一个订阅者出错不能影响其它图片。
    }
  }
}

/** 把一批已取到的图片放进缓存（重复的按最近使用移到末尾）。 */
export function cacheArchiveImages(
  images: Readonly<Record<string, ArchiveImageData>> | null | undefined,
): void {
  if (images === null || images === undefined) return;
  let changed = false;
  for (const [id, image] of Object.entries(images)) {
    if (typeof id !== 'string' || id.length === 0) continue;
    if (typeof image?.data !== 'string' || image.data.length === 0) continue;
    if (cache.has(id)) cache.delete(id);
    cache.set(id, image);
    changed = true;
    while (cache.size > MAX_IMAGES) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }
  if (changed) notify();
}

export function getArchiveImage(attachmentId: string | undefined): ArchiveImageData | undefined {
  return attachmentId === undefined ? undefined : cache.get(attachmentId);
}

/** 一次下载开始前的缓存命中（fetchArchiveImages 会跳过这些 id）。 */
export function getArchiveImages(ids: readonly string[]): Map<string, ArchiveImageData> {
  const found = new Map<string, ArchiveImageData>();
  for (const id of ids) {
    const hit = cache.get(id);
    if (hit !== undefined) found.set(id, hit);
  }
  return found;
}

/** 图片字节 -> 可直接交给 React Native Image 的 data URI。 */
export function archiveImageUri(
  image: ArchiveImageData | undefined,
  fallbackMediaType?: string,
): string | undefined {
  if (typeof image?.data !== 'string' || image.data.length === 0) return undefined;
  if (image.data.startsWith('data:')) return image.data;
  return 'data:' + (image.mediaType ?? fallbackMediaType ?? 'image/jpeg') + ';base64,' + image.data;
}

export function subscribeArchiveImages(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
