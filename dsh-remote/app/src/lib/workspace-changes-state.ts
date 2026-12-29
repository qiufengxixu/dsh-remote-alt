/**
 * workspace-changes-state.ts - 「文件改动」摘要是否可用（跨组件同步）。
 *
 * 一轮里只有 workspace/changes 事件时，ActivityGroup 会画一条「已完成」。
 * 如果桌面已经释放了历史改动快照，WorkplaceChanges 会返回空；这时候整条
 * 「已完成」也应该隐藏，不能留一个展开后什么都没有的空壳（用户 2026-12-29）。
 */
import { useSyncExternalStore } from 'react';
import type { WorkspaceChangeSummary } from './types';

export type WorkspaceChangesState = 'available' | 'unavailable';

const states = new Map<string, WorkspaceChangesState>();
const summaries = new Map<string, WorkspaceChangeSummary>();
const listeners = new Set<() => void>();
let version = 0;

export function workspaceChangesKey(sessionId: string | undefined, seq: number): string {
  return (sessionId ?? '') + ':' + seq;
}

export function setWorkspaceChangesState(
  sessionId: string | undefined,
  seq: number,
  state: WorkspaceChangesState,
): void {
  const key = workspaceChangesKey(sessionId, seq);
  if (states.get(key) === state) return;
  states.set(key, state);
  version += 1;
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // 一个订阅者出错不能影响其它界面。
    }
  }
}

/** 记录一次摘要查询结果；可用时同时缓存摘要，展开卡片时不再重复请求。 */
export function recordWorkspaceChanges(
  sessionId: string | undefined,
  seq: number,
  summary: WorkspaceChangeSummary,
): void {
  summaries.set(workspaceChangesKey(sessionId, seq), summary);
  setWorkspaceChangesState(sessionId, seq, summary.unavailable ? 'unavailable' : 'available');
}

export function getWorkspaceChangesSummary(
  sessionId: string | undefined,
  seq: number,
): WorkspaceChangeSummary | undefined {
  return summaries.get(workspaceChangesKey(sessionId, seq));
}

export function getWorkspaceChangesState(
  sessionId: string | undefined,
  seq: number,
): WorkspaceChangesState | undefined {
  return states.get(workspaceChangesKey(sessionId, seq));
}

export function useWorkspaceChangesVersion(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => version,
    () => version,
  );
}
