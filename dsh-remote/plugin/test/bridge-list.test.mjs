import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DshBridge } from '../src/dsh/bridge.mjs';

test('bridge pagination includes main sessions beyond the first 100 child tasks', async () => {
  const bridge = new DshBridge({ get: () => undefined }, {});
  bridge.controller = { list: async () => ({ items: Array.from({ length: 105 }, (_, i) => ({
    sessionId: String(i), parentSessionId: i < 100 ? '104' : null,
    origin: i < 100 ? 'subagent' : null,
  })) }) };
  const first = await bridge.listSessions({ limit: 100 });
  assert.equal(first.items.length, 100);
  assert.equal(first.items[0].origin, 'subagent');
  assert.equal(first.items[0].parentSessionId, '104');
  assert.equal(first.nextCursor, '100');
  const second = await bridge.listSessions({ limit: 100, cursor: first.nextCursor });
  assert.deepEqual(second.items.map((row) => row.sessionId), ['100', '101', '102', '103', '104']);
  assert.equal(second.nextCursor, null);
  await assert.rejects(() => bridge.listSessions({ cursor: '-1' }), { code: 'invalid-argument' });
});

test('blank drafts never reach the phone list, fresh or old', async () => {
  // Empty drafts are desktop placeholders, not conversations; showing them
  // filled the phone with 「未命名对话」 (user 2026-12-29). The App also filters
  // them defensively.
  const bridge = new DshBridge({ get: () => undefined }, {});
  const now = Date.now();
  bridge.controller = { list: async () => ({ items: [
    { sessionId: 'fresh-blank', blank: true, updatedAt: now - 60_000, title: null },
    { sessionId: 'old-blank', blank: true, updatedAt: now - 30 * 24 * 60 * 60 * 1000 },
    { sessionId: 'real', blank: false, updatedAt: now - 5_000, title: '词工' },
    { sessionId: 'legacy', updatedAt: now - 5_000, title: '没有 blank 字段的老会话' },
  ] }) };
  const page = await bridge.listSessions({ limit: 50 });
  assert.deepEqual(page.items.map((row) => row.sessionId), ['real', 'legacy']);
});

test('DSH 0.4 resolves workspace paths from the default environment', async () => {
  const registry = {
    workspaceIds: ['w'],
    list: () => [{
      id: 'w', title: '项目', defaultEnvironmentId: 'env-1', sessionIds: ['s'],
    }],
    archivedSessionIds: [],
    environments: {
      mainDirectory: (id) => id === 'env-1' ? 'D:/project' : undefined,
    },
  };
  const bridge = new DshBridge({ get: (key) => key === 'workspaceRegistry' ? registry : undefined }, {});
  bridge.controller = { list: async () => ({ items: [{ sessionId: 's', cwd: 'D:/project' }] }) };
  const page = await bridge.listSessions({ limit: 50 });
  assert.deepEqual(page.workspaces, [{ id: 'w', title: '项目', path: 'D:/project' }]);
  assert.equal(page.items[0].workspaceId, 'w');
  assert.equal(page.items[0].workspacePath, 'D:/project');
});
