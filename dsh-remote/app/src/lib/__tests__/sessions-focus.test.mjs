/**
 * 会话列表每次获得焦点都要重读电脑端目录。
 *
 * 以前只在 connection.status 变成 connected 时刷新；从对话页返回时连接一直
 * 连着，电脑端/插件刚新增的会话（包括空会话）就一直不出现（2026-12-29）。
 *
 * Run: node --test src/lib/__tests__/sessions-focus.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const source = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../app/sessions.tsx'),
  'utf8',
);

test('the session list refreshes when it regains focus, not only when the link connects', () => {
  assert.doesNotMatch(source, /Refresh once the link \(re\)connects/);
  assert.match(
    source,
    /useFocusEffect\([\s\S]*?refreshSessions\(\)[\s\S]*?refreshPrompts\(\)[\s\S]*?\[actions, connection\.status\]/,
  );
  assert.match(source, /useFocusEffect\([\s\S]*?refreshDrafts\(\)/);
});
