/**
 * secure-image.ts - 把电脑端的 `/v1/...` 图片经端到端加密取回来，落到 App 缓存
 * 目录，再交给 <Image> 显示（原生图片加载器不会解密）。
 *
 * 非电脑端地址（data:、第三方 https）原样返回，不碰。同一 URL 的下载只做一次。
 *
 * 0.5.38：取图失败不再永久「图片暂不可用」——
 *  - 通道刚好在重连（getSecureChannel() 为空）时先等它回来，而不是立刻判死；
 *  - 取图带 20 秒超时，失败重试两次（300ms / 1.2s）；
 *  - 通道重新建立 / 断开时 hook 会自动再试一次，失败后也可以点图重试。
 */
import { useEffect, useState } from 'react';

import {
  getSecureChannel,
  hostOriginsFor,
  isHostV1Url,
  splitHostUrl,
  subscribeSecureChannel,
} from './secure-session';

const cache = new Map<string, Promise<string | null>>();

// 图片解密在 JS 线程上做（tweetnacl 是纯 JS）：同时只解两张，避免一屏图片
// 一起解密把界面卡住。
const MAX_CONCURRENT_DOWNLOADS = 2;
let activeDownloads = 0;
const waitingSlots: (() => void)[] = [];

/** 一次取图最多等多久（毫秒）：链路卡住时不能一直占着并发槽。 */
const IMAGE_FETCH_TIMEOUT_MS = 20_000;
/** 失败后的重试间隔；数组长度就是重试次数。 */
const IMAGE_RETRY_DELAYS_MS = [300, 1200];
/** 通道为空（正在重连）时最多等它多久。 */
const CHANNEL_WAIT_MS = 2_000;

function acquireSlot(): Promise<void> {
  if (activeDownloads < MAX_CONCURRENT_DOWNLOADS) {
    activeDownloads += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    waitingSlots.push(() => {
      activeDownloads += 1;
      resolve();
    });
  });
}

function releaseSlot(): void {
  const next = waitingSlots.shift();
  if (next !== undefined) {
    next();
    return;
  }
  activeDownloads -= 1;
}

function cacheName(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return 'img-' + hash.toString(16).padStart(8, '0') + '.bin';
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 通道现在为空时等它回来（或超时）。返回是否拿到了通道。 */
function waitForChannel(timeoutMs: number): Promise<boolean> {
  if (getSecureChannel() !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unsubscribe();
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    const unsubscribe = subscribeSecureChannel(() => {
      if (getSecureChannel() !== null) finish(true);
    });
  });
}

async function fetchImage(uri: string, timeoutMs = IMAGE_FETCH_TIMEOUT_MS): Promise<string | null> {
  const secure = getSecureChannel();
  if (secure === null) return null;
  if (!isHostV1Url(uri, secure.origins)) return null;
  const parts = splitHostUrl(uri, secure.origins);
  if (parts === null) return null;
  const { Directory, File, Paths } = await import('expo-file-system');
  const directory = new Directory(Paths.cache, 'secure-images');
  try {
    directory.create({ idempotent: true, intermediates: true });
  } catch {
    // Already exists on some platforms.
  }
  const target = new File(directory, cacheName(uri));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await secure.fetchBlob(parts.path, parts.query, undefined, controller.signal, parts.origin);
    if (!response.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length === 0) return null;
    if (target.exists) target.delete();
    await target.write(bytes);
    return target.uri;
  } finally {
    clearTimeout(timer);
  }
}

/** Returns a local `file://` URI for an encrypted host image, or null on failure. */
export async function resolveSecureImage(
  uri: string,
  options: { timeoutMs?: number; retryDelaysMs?: number[] } = {},
): Promise<string | null> {
  const timeoutMs = options.timeoutMs ?? IMAGE_FETCH_TIMEOUT_MS;
  const retryDelays = options.retryDelaysMs ?? IMAGE_RETRY_DELAYS_MS;
  const hit = cache.get(uri);
  if (hit !== undefined) return hit;
  const task = (async () => {
    await acquireSlot();
    try {
      for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
        // 通道刚好在重连：等它回来再试，而不是把这张图永久判死。
        if (!(await waitForChannel(attempt === 0 ? CHANNEL_WAIT_MS : 1_000))) return null;
        try {
          const file = await fetchImage(uri, timeoutMs);
          if (file !== null) return file;
        } catch {
          // 网络/解密/写文件失败都走同一条重试路径。
        }
        if (attempt < retryDelays.length) await delay(retryDelays[attempt] as number);
      }
      return null;
    } finally {
      releaseSlot();
    }
  })();
  cache.set(uri, task);
  const result = await task;
  if (result === null) cache.delete(uri);
  return result;
}

/**
 * The URI an <Image> should use: the original one for data:/remote images, a
 * decrypted cache file for host `/v1/...` images, and undefined while loading.
 *
 * `retryKey`：组件每次 +1 就重新取一次（点「图片暂不可用」重试）；通道重新
 * 建立/断开时也会自动再试一次。
 */
export function useSecureImage(uri: string | undefined, retryKey = 0): string | undefined {
  const needsDecrypt = uri !== undefined && isHostV1Url(uri, hostOriginsFor());
  const [resolved, setResolved] = useState<{ uri: string; file: string } | undefined>(undefined);
  const [channelVersion, setChannelVersion] = useState(0);
  useEffect(() => subscribeSecureChannel(() => setChannelVersion((value) => value + 1)), []);
  useEffect(() => {
    if (!needsDecrypt || uri === undefined) return;
    let alive = true;
    void resolveSecureImage(uri).then((fileUri) => {
      if (alive && fileUri !== null) setResolved({ uri, file: fileUri });
    });
    return () => {
      alive = false;
    };
  }, [needsDecrypt, uri, retryKey, channelVersion]);
  if (uri === undefined) return undefined;
  if (!needsDecrypt) return uri;
  return resolved?.uri === uri ? resolved.file : undefined;
}
