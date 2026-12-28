import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { createDesktopViewStore, normalizeDesktopView } from "../src/state/desktop-view.mjs";
import { createRemoteRuntime } from "../src/net/app.mjs";
import { SILENT_LOGGER } from "./helpers/fake-bridge.mjs";
import { removeDir } from "./helpers/harness.mjs";

function callRoute(route, options) {
  const { method = "POST", body, headers = {} } = options ?? {};
  return new Promise((resolve) => {
    const request = new Readable({ read() {} });
    request.method = method;
    request.headers = { "content-type": "application/json", ...headers };
    if (body !== undefined) request.push(typeof body === "string" ? body : JSON.stringify(body));
    request.push(null);
    let status = 0;
    const response = {
      writeHead(code) { status = code; },
      end(text) {
        let parsed = null;
        try { parsed = JSON.parse(text ?? "{}"); } catch { parsed = null; }
        resolve({ status, body: parsed });
      }
    };
    void route.handler(request, response);
  });
}

test("normalizeDesktopView keeps valid order arrays and drops unsafe or malformed entries", () => {
  const view = normalizeDesktopView({
    orderBy: "manual",
    sessionOrderByAccount: {
      w1: ["a", "b", "a", 7, "", "c"],
      bad: "not-an-array",
      __proto__: ["x"]
    },
    extra: "ignored"
  });
  assert.equal(view.orderBy, "manual");
  assert.deepEqual(view.sessionOrderByAccount.w1, ["a", "b", "c"]);
  assert.equal(Object.hasOwn(view.sessionOrderByAccount, "bad"), false);
  assert.equal(Object.hasOwn(view.sessionOrderByAccount, "__proto__"), false);
  assert.deepEqual(normalizeDesktopView({ orderBy: "weird" }), { orderBy: "updated", sessionOrderByAccount: {} });
  assert.equal(normalizeDesktopView(null), null);
});

test("the desktop view store round-trips through disk", async () => {
  const dir = await mkdtemp(join(tmpdir(), "dsh-remote-view-"));
  const file = join(dir, "desktop-view.json");
  try {
    const store = createDesktopViewStore({ filePath: file, now: () => 1000 });
    await store.load();
    assert.equal(store.snapshot(), null);
    const saved = store.set({ orderBy: "manual", sessionOrderByAccount: { w1: ["a", "b"] } });
    assert.equal(saved.updatedAt, 1000);
    assert.deepEqual(store.snapshot().sessionOrderByAccount, { w1: ["a", "b"] });
    // The write is serialized in the background; wait for it before reading.
    await new Promise((resolve) => setTimeout(resolve, 20));
    const persisted = JSON.parse(await readFile(file, "utf8"));
    assert.equal(persisted.orderBy, "manual");
    assert.deepEqual(persisted.sessionOrderByAccount, { w1: ["a", "b"] });

    const reloaded = createDesktopViewStore({ filePath: file });
    await reloaded.load();
    assert.equal(reloaded.snapshot().orderBy, "manual");
    assert.deepEqual(reloaded.snapshot().sessionOrderByAccount, { w1: ["a", "b"] });
  } finally {
    await removeDir(dir);
  }
});

test("the same-origin host route accepts a desktop view and serves it back", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "dsh-remote-view-route-"));
  const routes = [];
  const fakeCtx = {
    inject(names, callback) {
      callback({
        effect(fn) { fn(); },
        webServer: { register(route) { routes.push(route); return () => {}; } }
      });
    }
  };
  const runtime = await createRemoteRuntime({
    rawConfig: { port: 0, dataDir, logLevel: "silent" },
    ctx: fakeCtx,
    logger: SILENT_LOGGER
  });
  try {
    const route = routes.find((item) => item.path === "/dsh-remote/view");
    assert.ok(route, "the desktop view route is registered");
    const posted = await callRoute(route, {
      body: { orderBy: "manual", sessionOrderByAccount: { w1: ["a", "b"] } }
    });
    assert.equal(posted.status, 200);
    assert.equal(posted.body.ok, true);
    assert.equal(runtime.service.desktopViewProvider().orderBy, "manual");
    const got = await callRoute(route, { method: "GET" });
    assert.equal(got.status, 200);
    assert.deepEqual(got.body.view.sessionOrderByAccount, { w1: ["a", "b"] });

    const wrongMethod = await callRoute(route, { method: "DELETE" });
    assert.equal(wrongMethod.status, 405);
    const plainText = await callRoute(route, {
      body: JSON.stringify({ orderBy: "manual" }),
      headers: { "content-type": "text/plain" }
    });
    assert.equal(plainText.status, 415);
    const badJson = await callRoute(route, { body: "{" });
    assert.equal(badJson.status, 400);
  } finally {
    await runtime.stop();
    await removeDir(dataDir);
  }
});
