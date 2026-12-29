/**
 * 档案种子里的 workspace/changes 不能制造一张随后消失的「文件改动」卡。
 *
 * 桌面可能已经释放历史改动快照；档案里的引用只会在刚进会话时闪一下，
 * 等宿主快照到达后又消失。改动只在宿主给出可用 summary 时显示（2026-12-29）。
 *
 * Run: node --test src/lib/__tests__/workspace-changes.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');

test('archive seeding and offline replay drop workspace/changes events', () => {
  assert.match(
    read('src/lib/store.ts'),
    /loaded\.events\.filter\(\(event\) => event\.type !== 'workspace\/changes'\)/,
  );
  assert.match(
    read('src/app/session/[id].tsx'),
    /archive\.state\.events\.filter\(\(event\) => event\.type !== "workspace\/changes"\)/,
  );
});

test('the file-changes card is hidden while loading or when the snapshot is unavailable', () => {
  const card = read('src/components/chat/workspace-changes.tsx');
  assert.match(card, /if \(!summary \|\| summary\.unavailable\) return null/);
  assert.doesNotMatch(card, /此历史改动快照已在桌面释放/);
});

test('an activity block with only an unavailable changes card is hidden', () => {
  const group = read('src/components/chat/beautiful/activity-group.tsx');
  assert.match(group, /getWorkspaceChangesState\(sessionId, member\.seq\) === 'available'/);
  assert.match(group, /if \(visibleItems\.length === 0\) return <>\{probes\}<\/>/);
  assert.match(group, /function ChangesProbe/);
  const state = read('src/lib/workspace-changes-state.ts');
  assert.match(state, /export function recordWorkspaceChanges/);
  assert.match(state, /setWorkspaceChangesState/);
  const card = read('src/components/chat/workspace-changes.tsx');
  assert.match(card, /recordWorkspaceChanges\(sessionId, seq, s\)/);
});
