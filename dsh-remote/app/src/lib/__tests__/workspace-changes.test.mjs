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

test('file changes never reach the chat list, whatever the process setting', () => {
  const group = read('src/components/chat/beautiful/transcript-groups.ts');
  assert.match(group, /row\.kind !== 'changes' && \(showProcess \|\| row\.kind !== 'activity'\)/);
  const list = read('src/components/chat/message-list.tsx');
  assert.doesNotMatch(list, /WorkspaceChanges/);
  assert.doesNotMatch(list, /workspace-changes/);
});
