/**
 * desktop-order.ts - 会话顺序跟电脑端一致。
 *
 * 电脑端的「手动排序」存在桌面浏览器本地（`dsh.workspace.view.v5` 的
 * `sessionOrderByAccount`），Host 接口里没有；插件把桌面视图偏好同步下来后，
 * App 用这里的纯函数复刻桌面 `reconcileManualOrder` + `sectionMembers` 的顺序：
 *
 * - `orderBy = 'updated'`：置顶的（未归档）排最前，其余按最近更新。
 * - `orderBy = 'manual'`：保存的手动顺序优先；新出现的普通会话按最近更新接在后面；
 *   归档会话排在最后。最后再把置顶的（未归档）提到最前（保持相对顺序）。
 *
 * 没有桌面视图（旧插件 / 还没同步到）时保持 App 原来的「置顶 + 最近更新」，
 * 不让升级前已经正常的列表突然变乱。
 */
import type { DesktopView, SessionRow } from './types.ts';

/** 电脑端「单列表」的手动排序键（和 DSH 的 stores.ts 一致）。 */
export const FLAT_SESSION_ORDER_KEY = '__flat_session_order__';

function byUpdatedAt(rows: readonly SessionRow[]): SessionRow[] {
  return [...rows].sort((a, b) =>
    (b.updatedAt ?? 0) - (a.updatedAt ?? 0) ||
    (a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0));
}

/** App 原来的顺序：置顶优先，其余按最近更新；时间相同保持原顺序。 */
function byPinnedAndRecency(rows: readonly SessionRow[]): SessionRow[] {
  return [...rows].sort((a, b) =>
    Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
    (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

/**
 * 电脑端的 `sectionMembers`：空白占位最前，然后置顶且未归档的，最后是其余行；
 * 三个分区内部都保持传入顺序。
 */
function sectionMembers(rows: readonly SessionRow[]): SessionRow[] {
  const placeholders: SessionRow[] = [];
  const leading: SessionRow[] = [];
  const rest: SessionRow[] = [];
  for (const row of rows) {
    if (row.blank === true) placeholders.push(row);
    else if (row.archived !== true && row.pinned === true) leading.push(row);
    else rest.push(row);
  }
  return [...placeholders, ...leading, ...rest];
}

/**
 * 按桌面规则给一个 account（工作区 / 未分组 / 单列表）里的会话排序。
 *
 * @param rows 这个 account 里当前可见的会话。
 * @param accountKey 桌面 `sessionOrderByAccount` 的键：工作区 id、`''`（未分组）或
 *   `__flat_session_order__`。
 * @param view 插件同步下来的桌面视图；没有时回退到 App 原顺序。
 */
export function orderSessionsForDesktop(
  rows: readonly SessionRow[],
  accountKey: string,
  view?: DesktopView,
): SessionRow[] {
  if (view === undefined) return byPinnedAndRecency(rows);
  if (view.orderBy !== 'manual') return sectionMembers(byUpdatedAt(rows));

  const byId = new Map(rows.map((row) => [row.sessionId, row]));
  const included = new Set<string>();
  const ordered: SessionRow[] = [];
  for (const id of view.sessionOrderByAccount?.[accountKey] ?? []) {
    const row = byId.get(id);
    if (row === undefined || included.has(id)) continue;
    ordered.push(row);
    included.add(id);
  }
  const pins: SessionRow[] = [];
  for (const id of view.pinnedSessionIds ?? []) {
    const row = byId.get(id);
    if (row === undefined || included.has(id) || row.archived === true) continue;
    pins.push(row);
    included.add(id);
  }
  const ordinary: SessionRow[] = [];
  const archives: SessionRow[] = [];
  for (const row of byUpdatedAt(rows.filter((item) => !included.has(item.sessionId)))) {
    if (row.archived === true) archives.push(row);
    else ordinary.push(row);
  }
  return sectionMembers([...pins, ...ordered, ...ordinary, ...archives]);
}
