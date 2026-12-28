/**
 * session-view.ts - 会话列表的「归档视图」：隐藏已归档 / 显示已归档 / 仅显示已归档。
 *
 * 和电脑端侧栏的「视图选项」一致。每台电脑各存一份
 * （`dshremote_session_view_v1:<hostKey>`）：这台选了「显示已归档」，换一台仍是它自己的。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { getActiveHostKey, hostScopedKey, sanitizeHostScope } from './host-scope';

export type SessionView = 'hide' | 'include' | 'only';

/** 默认和电脑端一样：隐藏已归档。 */
export const DEFAULT_SESSION_VIEW: SessionView = 'hide';

/** 电脑端「视图选项」里的三项，顺序和文案都照搬。 */
export const SESSION_VIEW_CHOICES: readonly { value: SessionView; label: string }[] = [
  { value: 'hide', label: '隐藏已归档' },
  { value: 'include', label: '全部对话（显示已归档）' },
  { value: 'only', label: '仅显示已归档' },
];

/** 分组方式（电脑端「视图选项」里的同一组）。 */
export type SessionGrouping = 'workspace' | 'tree' | 'flat';

export const DEFAULT_SESSION_GROUPING: SessionGrouping = 'workspace';

export const SESSION_GROUPING_CHOICES: readonly { value: SessionGrouping; label: string }[] = [
  { value: 'workspace', label: '按工作区' },
  { value: 'tree', label: '按工作区树' },
  { value: 'flat', label: '单列表' },
];

const KEY_PREFIX = 'dshremote_session_view_v1';
const caches = new Map<string, SessionView>();
const GROUPING_KEY_PREFIX = 'dshremote_session_grouping_v1';
const groupingCaches = new Map<string, SessionGrouping>();

/** 坏值 / 旧值一律回默认，不抛错。 */
export function normalizeSessionView(value: unknown): SessionView {
  return value === 'include' || value === 'only' ? value : DEFAULT_SESSION_VIEW;
}

/** 当前生效的视图（同步；给列表过滤用）。 */
export function sessionViewOf(hostKey?: string): SessionView {
  return caches.get(sanitizeHostScope(hostKey ?? getActiveHostKey())) ?? DEFAULT_SESSION_VIEW;
}

/** 启动 / 切电脑时读一次；读不到就是默认。 */
export async function loadSessionView(hostKey?: string): Promise<SessionView> {
  const scope = sanitizeHostScope(hostKey ?? getActiveHostKey());
  const cached = caches.get(scope);
  if (cached !== undefined) return cached;
  try {
    const raw = await AsyncStorage.getItem(hostScopedKey(KEY_PREFIX, scope));
    const value = normalizeSessionView(raw);
    caches.set(scope, value);
    return value;
  } catch {
    caches.set(scope, DEFAULT_SESSION_VIEW);
    return DEFAULT_SESSION_VIEW;
  }
}

/** 保存视图；写失败也保留这一次的内存值。 */
export async function saveSessionView(view: SessionView, hostKey?: string): Promise<SessionView> {
  const scope = sanitizeHostScope(hostKey ?? getActiveHostKey());
  const value = normalizeSessionView(view);
  caches.set(scope, value);
  try {
    await AsyncStorage.setItem(hostScopedKey(KEY_PREFIX, scope), value);
  } catch {
    // 写不进去就只在这次运行里生效。
  }
  return value;
}

/** 电脑 id 从 url-xxxx 升级成 hostId 时，把视图设置搬过去。 */
export async function migrateSessionViewHostScope(from: string, to: string): Promise<void> {
  const fromScope = sanitizeHostScope(from);
  const toScope = sanitizeHostScope(to);
  if (fromScope === toScope) return;
  try {
    const raw = await AsyncStorage.getItem(hostScopedKey(KEY_PREFIX, fromScope));
    if (raw === null) return;
    await AsyncStorage.setItem(hostScopedKey(KEY_PREFIX, toScope), normalizeSessionView(raw));
    await AsyncStorage.removeItem(hostScopedKey(KEY_PREFIX, fromScope));
    const cached = caches.get(fromScope);
    if (cached !== undefined) {
      caches.set(toScope, cached);
      caches.delete(fromScope);
    }
  } catch {
    // 下次启动再试。
  }
}

/** 坏值 / 旧值一律回默认（按工作区），不抛错。 */
export function normalizeSessionGrouping(value: unknown): SessionGrouping {
  return value === 'tree' || value === 'flat' ? value : DEFAULT_SESSION_GROUPING;
}

/** 当前生效的分组方式（同步）。 */
export function sessionGroupingOf(hostKey?: string): SessionGrouping {
  return groupingCaches.get(sanitizeHostScope(hostKey ?? getActiveHostKey())) ?? DEFAULT_SESSION_GROUPING;
}

/** 启动 / 切电脑时读一次；读不到就是默认。 */
export async function loadSessionGrouping(hostKey?: string): Promise<SessionGrouping> {
  const scope = sanitizeHostScope(hostKey ?? getActiveHostKey());
  const cached = groupingCaches.get(scope);
  if (cached !== undefined) return cached;
  try {
    const raw = await AsyncStorage.getItem(hostScopedKey(GROUPING_KEY_PREFIX, scope));
    const value = normalizeSessionGrouping(raw);
    groupingCaches.set(scope, value);
    return value;
  } catch {
    groupingCaches.set(scope, DEFAULT_SESSION_GROUPING);
    return DEFAULT_SESSION_GROUPING;
  }
}

/** 保存分组方式；写失败也保留这一次的内存值。 */
export async function saveSessionGrouping(grouping: SessionGrouping, hostKey?: string): Promise<SessionGrouping> {
  const scope = sanitizeHostScope(hostKey ?? getActiveHostKey());
  const value = normalizeSessionGrouping(grouping);
  groupingCaches.set(scope, value);
  try {
    await AsyncStorage.setItem(hostScopedKey(GROUPING_KEY_PREFIX, scope), value);
  } catch {
    // 写不进去就只在这次运行里生效。
  }
  return value;
}

/** 电脑 id 从 url-xxxx 升级成 hostId 时，把分组方式搬过去。 */
export async function migrateSessionGroupingHostScope(from: string, to: string): Promise<void> {
  const fromScope = sanitizeHostScope(from);
  const toScope = sanitizeHostScope(to);
  if (fromScope === toScope) return;
  try {
    const raw = await AsyncStorage.getItem(hostScopedKey(GROUPING_KEY_PREFIX, fromScope));
    if (raw === null) return;
    await AsyncStorage.setItem(hostScopedKey(GROUPING_KEY_PREFIX, toScope), normalizeSessionGrouping(raw));
    await AsyncStorage.removeItem(hostScopedKey(GROUPING_KEY_PREFIX, fromScope));
    const cached = groupingCaches.get(fromScope);
    if (cached !== undefined) {
      groupingCaches.set(toScope, cached);
      groupingCaches.delete(fromScope);
    }
  } catch {
    // 下次启动再试。
  }
}
