/**
 * 归档相关回归（2026-12-28）：
 *  1. 「全部对话 / 仅显示已归档」视图里出现归档行，自动持续下载不能去下它们；
 *  2. 取消归档成功后，后续列表刷新失败不能留下「请求超时」红条。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from 'zustand/vanilla';
import { sourceLoader, stubExpoFileSystem } from './load-source.mjs';

const { ApiError } = sourceLoader()('errors');

function harness({ sessions = [] } = {}) {
  let rows = sessions.map((row) => ({ ...row }));
  const historyCalls = [];
  class FakeClient {
    static latest;
    constructor() {
      FakeClient.latest = this;
    }
    on() { return () => {}; }
    async health() { return { protocol: 1 }; }
    async host() { return { name: 'fixture', hostId: 'host', capabilities: { e2e: true } }; }
    async listSessions(options = {}) {
      const mode = options.archived ?? 'hide';
      const items = rows.filter((row) =>
        mode === 'only' ? row.archived === true : mode === 'include' ? true : row.archived !== true);
      return {
        items,
        workspaces: [{ id: 'w1', title: '项目', path: 'D:/p' }],
        archivedSessionIds: rows.filter((row) => row.archived === true).map((row) => row.sessionId),
      };
    }
    async history(sessionId) {
      historyCalls.push(sessionId);
      return { records: [], hasMore: false };
    }
    async models() { return {}; }
    async archive(sessionId) {
      const row = rows.find((item) => item.sessionId === sessionId);
      if (row !== undefined) row.archived = true;
      return { archived: true };
    }
    async unarchive(sessionId) {
      const row = rows.find((item) => item.sessionId === sessionId);
      if (row !== undefined) row.archived = false;
      return { archived: false };
    }
    connectEvents() {}
    disconnect() {}
  }
  const config = {
    loadToken: async () => 'token', clearToken: async () => {}, saveToken: async () => {},
    loadHostToken: async () => null, saveHostToken: async () => {}, clearHostToken: async () => {},
    loadConnectionMeta: async () => ({ baseUrl: 'http://localhost:18890', deviceId: 'phone', deviceName: '手机' }),
    clearConnectionMeta: async () => {}, saveConnectionMeta: async () => {},
    loadDeviceId: async () => null, saveDeviceId: async () => {},
    defaultDeviceName: () => '手机', appVersion: () => 'test', platformName: () => 'android',
    getClientTimeZone: () => 'UTC',
  };
  const storage = new Map();
  const { useRemoteStore: store } = sourceLoader({
    '@react-native-async-storage/async-storage': {
      getItem: async (key) => storage.get(key) ?? null,
      setItem: async (key, value) => { storage.set(key, value); },
      removeItem: async (key) => { storage.delete(key); },
    },
    './client': { RemoteClient: FakeClient }, './config': config,
    'expo-file-system': stubExpoFileSystem(),
    zustand: { create: () => (init) => createStore(init) },
  })('store');
  return { store, actions: store.getState().actions, FakeClient, historyCalls };
}

const wait = (ms = 25) => new Promise((resolve) => setTimeout(resolve, ms));

test('自动持续下载跳过归档会话（切到全部对话 / 仅显示已归档也不会开始下载）', async () => {
  const h = harness({
    sessions: [
      { sessionId: 'keep', title: '普通对话', workspaceId: 'w1', updatedAt: 1 },
      { sessionId: 'arch', title: '归档对话', workspaceId: 'w1', archived: true, updatedAt: 2 },
    ],
  });
  await h.actions.restore();
  await h.actions.setArchiveFollowAll(true);
  await wait();
  h.historyCalls.length = 0;

  await h.actions.setSessionView('include');
  await wait();
  assert.equal(h.historyCalls.includes('arch'), false, '全部对话视图下不能下载归档会话');

  h.historyCalls.length = 0;
  await h.actions.setSessionView('only');
  await wait();
  assert.equal(h.historyCalls.includes('arch'), false, '仅显示已归档视图下不能下载归档会话');
});

test('取消归档成功后，列表刷新失败不会留下「请求超时」错误', async () => {
  const h = harness({
    sessions: [{ sessionId: 'arch', title: '归档对话', workspaceId: 'w1', archived: true }],
  });
  await h.actions.restore();
  await h.actions.setSessionView('include');
  // 模拟之前某次刷新留下的超时红条。
  h.store.setState({ sessionsError: '连接 Host 超时（请求超时）' });
  // 取消归档本身成功；紧随其后的列表刷新超时。
  h.FakeClient.latest.listSessions = async () => { throw new ApiError(0, 'timeout', '请求超时'); };
  await h.actions.unarchiveSession('arch');
  await wait();
  const state = h.store.getState();
  assert.equal(state.sessions.find((row) => row.sessionId === 'arch')?.archived, false);
  assert.equal(state.sessionsError, undefined, '操作成功不能因为后续刷新失败而弹超时红条');
});

test('静默刷新成功会清掉之前留下的列表错误', async () => {
  const h = harness({ sessions: [{ sessionId: 'a', title: '对话', workspaceId: 'w1' }] });
  await h.actions.restore();
  h.store.setState({ sessionsError: '连接 Host 超时（请求超时）' });
  await h.actions.refreshSessions({ silent: true });
  assert.equal(h.store.getState().sessionsError, undefined);
});
