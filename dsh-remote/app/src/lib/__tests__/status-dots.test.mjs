/**
 * 设备 / 连接状态点：在线绿、未连接红。
 *
 * 设置页的已配对设备列表、清理离线档案页的设备行、选择电脑弹层、连接状态徽章
 * 都要遵守同一个口径；避免以后哪一处又退回灰点（用户 2026-12-29）。
 *
 * Run: node --test src/lib/__tests__/status-dots.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');

test('共享状态点：在线绿、未连接红', () => {
  const source = read('src/components/common/status-dot.tsx');
  assert.match(source, /online \? 'bg-success' : 'bg-destructive'/);
});

test('所有设备在线状态点都使用共享 StatusDot', () => {
  assert.match(read('src/app/settings.tsx'), /<StatusDot online=\{item\.online\} \/>/);
  assert.match(read('src/app/archive-cleanup.tsx'), /<StatusDot online=\{device\.online === true\} \/>/);
  assert.match(read('src/components/common/host-chooser-sheet.tsx'), /<StatusDot online=\{host\.online\} \/>/);
});

test('已配对设备列表不再把离线画成灰点', () => {
  const source = read('src/app/settings.tsx');
  assert.doesNotMatch(source, /item\.online \? 'bg-success' : 'bg-muted'/);
});

test('连接状态徽章的未连接状态是红点', () => {
  const source = read('src/components/common/connection-badge.tsx');
  assert.match(source, /idle: 'bg-destructive'/);
  assert.match(source, /connected: 'bg-success'/);
  assert.match(source, /error: 'bg-destructive'/);
});
