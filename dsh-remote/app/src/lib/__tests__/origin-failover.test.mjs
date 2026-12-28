/**
 * 断线后快速换线（2026-12-28）：
 * 当前地址（例如被手机丢掉的局域网）不可用时，SSE 的 close 事件应马上重新
 * 竞速其他已知地址并把连接切过去，而不是等它自己在死地址上退避重试。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from 'zustand/vanilla';
import { sourceLoader, stubExpoFileSystem } from './load-source.mjs';

const LAN = 'http://192.168.1.4:8790';
const FRP = 'https://dev.u81814.nyat.app:29191';

function harness() {
  const originalFetch = globalThis.fetch;
  let lanUp = true;
  let frpUp = false;
  const instances = [];
  class FakeClient {
    static latest;
    constructor(options) {
      this.baseUrl = options.baseUrl;
      this.options = options;
      this.handlers = new Map();
      this.disconnected = false;
      this.eventsConnected = false;
      instances.push(this);
      FakeClient.latest = this;
    }
    on(kind, callback) {
      const list = this.handlers.get(kind) ?? new Set();
      list.add(callback);
      this.handlers.set(kind, list);
      return () => list.delete(callback);
    }
    emit(kind, data) {
      for (const callback of this.handlers.get(kind) ?? []) callback(data);
    }
    async health() { return { protocol: 1 }; }
    async host() {
      return {
        name: 'fixture', hostId: 'host', capabilities: { e2e: true },
        publicUrl: FRP, lanUrls: [LAN], tailscaleUrl: undefined,
      };
    }
    async listSessions() { return { items: [], workspaces: [] }; }
    async getSession() { return { header: {}, state: { active: false, running: false } }; }
    async openSession() {}
    async closeSession() {}
    async history() { return { records: [], hasMore: false }; }
    async models() { return {}; }
    async link() { return { via: 'lan', direct: true }; }
    connectEvents() { this.eventsConnected = true; }
    disconnect() { this.disconnected = true; }
  }

  const tokens = new Map();
  const storage = new Map();
  const meta = {
    baseUrl: LAN, altBaseUrl: FRP, origins: [LAN, FRP],
    deviceId: 'phone', deviceName: '手机',
  };
  const config = {
    loadToken: async () => 'token', clearToken: async () => {}, saveToken: async () => {},
    loadHostToken: async (id) => tokens.get(id) ?? null,
    saveHostToken: async (id, value) => { tokens.set(id, value); },
    clearHostToken: async (id) => { tokens.delete(id); },
    loadConnectionMeta: async () => meta,
    saveConnectionMeta: async () => {}, clearConnectionMeta: async () => {},
    loadDeviceId: async () => null, saveDeviceId: async () => {},
    defaultDeviceName: () => '手机', appVersion: () => 'test', platformName: () => 'android',
    getClientTimeZone: () => 'UTC',
  };
  globalThis.fetch = async (url) => {
    const value = String(url);
    const ok = (lanUp && value.startsWith(LAN + '/v1/health')) ||
      (frpUp && value.startsWith(FRP + '/v1/health'));
    return { ok, status: ok ? 200 : 503 };
  };
  const { useRemoteStore: store } = sourceLoader({
    '@react-native-async-storage/async-storage': {
      getItem: async (key) => storage.get(key) ?? null,
      setItem: async (key, value) => { storage.set(key, value); },
      removeItem: async (key) => { storage.delete(key); },
    },
    './client': { RemoteClient: FakeClient },
    './config': config,
    'expo-file-system': stubExpoFileSystem(),
    zustand: { create: () => (init) => createStore(init) },
  })('store');
  return {
    store,
    actions: store.getState().actions,
    instances,
    FakeClient,
    setReachable(nextLan, nextFrp) { lanUp = nextLan; frpUp = nextFrp; },
    restoreFetch() { globalThis.fetch = originalFetch; },
  };
}

async function waitFor(predicate, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return predicate();
}

test('an SSE close on a dead LAN address fails over to the reachable public entry quickly', async () => {
  const h = harness();
  try {
    await h.actions.restore();
    assert.equal(h.store.getState().connection.baseUrl, LAN, 'initially connected over LAN');
    const lanClient = h.FakeClient.latest;
    assert.equal(lanClient.baseUrl, LAN);

    h.setReachable(false, true);
    lanClient.emit('close', { willReconnect: true });

    assert.equal(await waitFor(() => h.store.getState().connection.baseUrl === FRP), true);
    assert.equal(h.FakeClient.latest.baseUrl, FRP, 'a fresh client was built on the reachable address');
    assert.equal(lanClient.disconnected, true, 'the dead client is closed');
  } finally {
    h.restoreFetch();
  }
});

test('a transient SSE close while the current address still answers does not switch', async () => {
  const h = harness();
  try {
    await h.actions.restore();
    const lanClient = h.FakeClient.latest;
    h.setReachable(true, true);
    lanClient.emit('close', { willReconnect: true });
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(h.store.getState().connection.baseUrl, LAN, 'still on the healthy current address');
    assert.equal(h.FakeClient.latest, lanClient, 'no replacement client');
  } finally {
    h.restoreFetch();
  }
});
