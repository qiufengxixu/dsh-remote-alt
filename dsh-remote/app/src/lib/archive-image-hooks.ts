import { useSyncExternalStore } from 'react';

import type { ArchiveImageData } from './archive-format';
import { getArchiveImage, subscribeArchiveImages } from './archive-image-cache';

/** 订阅某张附件图；缓存更新时组件会自动重渲染。 */
export function useArchiveImage(attachmentId: string | undefined): ArchiveImageData | undefined {
  return useSyncExternalStore(
    subscribeArchiveImages,
    () => getArchiveImage(attachmentId),
    () => undefined,
  );
}
