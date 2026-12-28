/**
 * 加密图片取回的重试 / 等通道 / 超时行为（0.5.38：图片不再一次失败就永久「图片暂不可用」）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sourceLoader } from './load-source.mjs';

function fakeFileSystem() {
  const files = new Map();
  class Directory {
    constructor(...parts) {
      this.uri = parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');
    }
    create() {}
  }
  class File {
    constructor(directory, name) {
      this.uri = directory.uri + '/' + name;
    }
    get exists() {
      return files.has(this.uri);
    }
    delete() {
      files.delete(this.uri);
    }
    async write(bytes) {
      files.set(this.uri, bytes);
    }
  }
  return {
    module: { Directory, File, Paths: { cache: new Directory('file:///cache') } },
    files,
  };
}

function okResponse(bytes) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    body: null,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
}

function failedResponse(status = 503) {
  return { ok: false, status, headers: { get: () => null }, body: null, arrayBuffer: async () => new ArrayBuffer(0) };
}

function harness() {
  const fs = fakeFileSystem();
  const react = { useEffect: () => {}, useState: () => [] };
  const load = sourceLoader({ 'expo-file-system': fs.module, react });
  return { fs, session: load('secure-session'), images: load('secure-image') };
}

const URI = 'http://192.168.1.4:8790/v1/sessions/s1/file?format=bytes&path=a.png';
const channel = (fetchBlob) => ({
  baseUrl: 'http://192.168.1.4:8790',
  origins: ['http://192.168.1.4:8790'],
  fetchBlob,
});

test('a failed encrypted image fetch is retried and then shown', async () => {
  const { fs, session, images } = harness();
  let calls = 0;
  session.setSecureChannel(channel(async () => {
    calls += 1;
    return calls === 1 ? failedResponse() : okResponse(new Uint8Array([137, 80, 78, 71]));
  }));
  const file = await images.resolveSecureImage(URI);
  assert.equal(typeof file, 'string');
  assert.ok(file.endsWith('.bin'));
  assert.equal(calls, 2);
  assert.equal(fs.files.size, 1);
});

test('an image that mounts while the channel is reconnecting waits for it instead of failing for good', async () => {
  const { session, images } = harness();
  session.setSecureChannel(null);
  const pending = images.resolveSecureImage(URI);
  setTimeout(() => session.setSecureChannel(channel(async () => okResponse(new Uint8Array([1, 2, 3])))), 50);
  const file = await pending;
  assert.equal(typeof file, 'string');
});

test('a fetch that hangs is aborted by the timeout and reported as unavailable', async () => {
  const { session, images } = harness();
  const signals = [];
  session.setSecureChannel(channel((_path, _query, _range, signal) => {
    signals.push(signal);
    return new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
  }));
  const result = await images.resolveSecureImage(URI, { timeoutMs: 30, retryDelaysMs: [1] });
  assert.equal(result, null);
  assert.equal(signals.length, 2, 'one try + one retry');
  assert.equal(signals.every((signal) => signal?.aborted === true), true);
});
