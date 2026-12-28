/**
 * 归档 / 取消归档超时后先刷新确认（2026-12-28：手机报「归档失败 连接 Host 超时」，
 * 电脑上其实已经归档成功）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from 'zustand/vanilla';
import { sourceLoader, stubExpoFileSystem } from './load-source.mjs';

const { ApiError } = sourceLoader()('errors');
const { isRetriableRequest } = sourceLoader()('client');

function harness({ archived = false, appliesOnTimeout = true } = {}) {
  let hostArchived = archived;
  class FakeClient {
    static latest;
    constructor() {
      FakeClient.latest = this;
    }
    on() { return () => {}; }
    async health() { return { protocol: 1 }; }
    async host() { return { name: 'fixture', hostId: 'host', capabilities: { e2e: true } }; }
    async listSessions(options = {}) {
      const rows = hostArchived
        ? [{ sessionId: 'a', title: '对话', cwd: 'D:/p', workspaceId: 'w1', archived: true }]
        : [{ sessionId: 'a', title: '对话', cwd: 'D:/p', workspaceId: 'w1' }];
      const mode = options.archived ?? 'hide';
      const items = mode === 'only'
        ? rows.filter((row) => row.archived === true)
        : mode === 'include'
          ? rows
          : rows.filter((row) => row.archived !== true);
      return {
        items,
        workspaces: [{ id: 'w1', title: '项目', path: 'D:/p' }],
      };
    }
    async models() { return {}; }
    async archive() {
      // 电脑端可能已经归档，只是响应没回来。
      if (appliesOnTimeout) hostArchived = true;
      throw new ApiError(0, 'timeout', '请求超时');
    }
    async unarchive() {
      hostArchived = false;
      throw new ApiError(0, 'timeout', '请求超时');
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
  return { store, actions: store.getState().actions };
}

test('an archive timeout counts as success when the host has already archived the session', async () => {
  const h = harness({ archived: false, appliesOnTimeout: true });
  await h.actions.restore();
  assert.equal(h.store.getState().sessions.some((row) => row.sessionId === 'a'), true);
  await h.actions.archiveSession('a');
  assert.equal(h.store.getState().sessions.some((row) => row.sessionId === 'a'), false);
});

test('an archive timeout still fails when the session is still there after a refresh', async () => {
  const h = harness({ archived: false, appliesOnTimeout: false });
  await h.actions.restore();
  await assert.rejects(() => h.actions.archiveSession('a'), /请求超时/);
  assert.equal(h.store.getState().sessions.some((row) => row.sessionId === 'a'), true);
});

test('an unarchive timeout counts as success when the host has already restored it', async () => {
  const h = harness({ archived: true, appliesOnTimeout: true });
  await h.actions.restore();
  await h.actions.setSessionView('include');
  assert.equal(h.store.getState().sessions[0]?.archived, true);
  await h.actions.unarchiveSession('a');
  assert.equal(h.store.getState().sessions[0]?.archived === true, false);
});

test('archive and unarchive are retried once on a timeout (both are no-ops on the host when already applied)', () => {
  const timeout = new ApiError(0, 'timeout', '请求超时');
  assert.equal(isRetriableRequest('POST', '/v1/sessions/s1/archive', timeout), true);
  assert.equal(isRetriableRequest('POST', '/v1/sessions/s1/unarchive', timeout), true);
  // 其他写操作不重试。
  assert.equal(isRetriableRequest('POST', '/v1/sessions/s1/pin', timeout), false);
  assert.equal(isRetriableRequest('POST', '/v1/sessions/s1/rename', timeout), false);
  // 非超时/断线的错误也不重试。
  assert.equal(isRetriableRequest('POST', '/v1/sessions/s1/archive', new ApiError(400, 'invalid-argument', 'x')), false);
});
