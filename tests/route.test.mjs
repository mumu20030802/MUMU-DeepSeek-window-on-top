import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

import { apply } from '../index.js';
import { WindowPinError } from '../win32.js';

function makeResponse() {
  return {
    status: 0,
    headers: {},
    headersSent: false,
    body: '',
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    writeHead(status, headers) {
      this.status = status;
      for (const [name, value] of Object.entries(headers ?? {})) {
        this.headers[name.toLowerCase()] = value;
      }
      this.headersSent = true;
    },
    end(chunk = '') {
      this.body += chunk == null ? '' : String(chunk);
    },
  };
}

function makeApp(runtime) {
  let route;
  let disposed = false;
  const cleanups = [];
  const ctx = {
    webServer: {
      register(candidate) {
        assert.equal(candidate.kind, 'prefix');
        assert.equal(candidate.path, '/deepseek-pin');
        assert.equal(candidate.auth, 'required');
        route = candidate;
        return () => {
          disposed = true;
        };
      },
    },
    effect(callback) {
      const cleanup = callback();
      cleanups.push(cleanup);
      return cleanup;
    },
  };
  apply(ctx, undefined, runtime);
  return {
    async invoke(method, path, { headers = {}, body } = {}) {
      const req = Readable.from(body === undefined ? [] : [Buffer.from(body)]);
      req.method = method;
      req.url = path;
      req.headers = headers;
      const res = makeResponse();
      await route.handler(req, res);
      let json;
      try {
        json = JSON.parse(res.body);
      } catch {
        json = undefined;
      }
      return { ...res, json };
    },
    dispose() {
      for (const cleanup of cleanups) cleanup();
    },
    get disposed() {
      return disposed;
    },
  };
}

function liveRuntime(initialPinned = false, hwnd = 4242) {
  const state = { pinned: initialPinned };
  const setCalls = [];
  return {
    state,
    setCalls,
    runtime: {
      findTargetWindow: () => ({ hwnd, topmost: state.pinned }),
      setWindowTopmost: (handle, pinned) => {
        setCalls.push({ hwnd: handle, pinned });
        state.pinned = pinned;
        return { hwnd: handle, topmost: pinned };
      },
    },
  };
}

test('state and set endpoints round-trip the real topmost state', async () => {
  const { state, setCalls, runtime } = liveRuntime(false);
  const app = makeApp(runtime);

  let response = await app.invoke('GET', '/deepseek-pin/state');
  assert.equal(response.status, 200);
  assert.deepEqual(response.json, { supported: true, available: true, pinned: false });
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(setCalls.length, 0);

  response = await app.invoke('POST', '/deepseek-pin/set', {
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: '{"pinned":true}',
  });
  assert.equal(response.status, 200);
  assert.deepEqual(response.json, { supported: true, available: true, pinned: true });
  assert.deepEqual(setCalls, [{ hwnd: 4242, pinned: true }]);
  assert.equal(state.pinned, true);

  response = await app.invoke('GET', '/deepseek-pin/state');
  assert.equal(response.json.pinned, true);

  response = await app.invoke('POST', '/deepseek-pin/set', {
    headers: { 'content-type': 'application/json' },
    body: '{"pinned":false}',
  });
  assert.equal(response.status, 200);
  assert.equal(response.json.pinned, false);
  assert.equal(state.pinned, false);

  app.dispose();
  assert.equal(app.disposed, true);
});

test('disposing the plugin releases a pin it set, and only then', async () => {
  const { setCalls, runtime } = liveRuntime(false);
  let app = makeApp(runtime);
  await app.invoke('POST', '/deepseek-pin/set', {
    headers: { 'content-type': 'application/json' },
    body: '{"pinned":true}',
  });
  app.dispose();
  assert.equal(setCalls.at(-1).pinned, false);
  assert.equal(setCalls.at(-1).hwnd, 4242);

  const untouched = liveRuntime(false);
  app = makeApp(untouched.runtime);
  await app.invoke('GET', '/deepseek-pin/state');
  app.dispose();
  assert.equal(untouched.setCalls.length, 0);
});

test('observing an already-pinned window does not claim ownership on disposal', async () => {
  const { state, setCalls, runtime } = liveRuntime(true);
  const app = makeApp(runtime);
  const response = await app.invoke('GET', '/deepseek-pin/state');
  assert.equal(response.status, 200);
  assert.equal(response.json.pinned, true);
  app.dispose();
  assert.equal(setCalls.length, 0);
  assert.equal(state.pinned, true);
});

test('set endpoint rejects malformed or non-JSON requests before invoking Win32', async () => {
  const { setCalls, runtime } = liveRuntime(false);
  const app = makeApp(runtime);

  let response = await app.invoke('POST', '/deepseek-pin/set', {
    headers: { 'content-type': 'application/json' },
    body: '{"pinned":"yes"}',
  });
  assert.equal(response.status, 400);
  assert.equal(response.json.error.code, 'invalid-request');

  response = await app.invoke('POST', '/deepseek-pin/set', {
    headers: { 'content-type': 'application/json' },
    body: '',
  });
  assert.equal(response.status, 400);

  response = await app.invoke('POST', '/deepseek-pin/set', {
    headers: { 'content-type': 'application/json' },
    body: '{not json}',
  });
  assert.equal(response.status, 400);

  response = await app.invoke('POST', '/deepseek-pin/set', {
    headers: { 'content-type': 'text/plain' },
    body: '{"pinned":true}',
  });
  assert.equal(response.status, 415);
  assert.equal(response.json.error.code, 'unsupported-media-type');

  response = await app.invoke('POST', '/deepseek-pin/set', {
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pinned: true, padding: 'x'.repeat(5000) }),
  });
  assert.equal(response.status, 413);
  assert.equal(response.json.error.code, 'payload-too-large');

  assert.equal(setCalls.length, 0);
});

test('endpoint methods and unknown paths get explicit errors', async () => {
  const { runtime } = liveRuntime(false);
  const app = makeApp(runtime);

  let response = await app.invoke('POST', '/deepseek-pin/state');
  assert.equal(response.status, 405);
  assert.equal(response.headers.allow, 'GET');

  response = await app.invoke('GET', '/deepseek-pin/set');
  assert.equal(response.status, 405);
  assert.equal(response.headers.allow, 'POST');

  response = await app.invoke('GET', '/deepseek-pin/unknown');
  assert.equal(response.status, 404);
  assert.equal(response.json.error.code, 'not-found');
});

test('a missing window reports unavailable state and a 503 on set', async () => {
  const app = makeApp({
    findTargetWindow: () => undefined,
    setWindowTopmost: () => {
      throw new Error('must not be called without a window');
    },
  });

  let response = await app.invoke('GET', '/deepseek-pin/state');
  assert.equal(response.status, 200);
  assert.deepEqual(response.json, {
    supported: true,
    available: false,
    pinned: false,
    reason: 'window-not-found',
  });

  response = await app.invoke('POST', '/deepseek-pin/set', {
    headers: { 'content-type': 'application/json' },
    body: '{"pinned":true}',
  });
  assert.equal(response.status, 503);
  assert.equal(response.json.error.code, 'window-not-found');
});

test('missing FFI support is reported as unsupported instead of crashing', async () => {
  const app = makeApp({
    findTargetWindow: () => {
      throw new WindowPinError('ffi-unavailable', 'No native window API');
    },
    setWindowTopmost: () => {
      throw new WindowPinError('ffi-unavailable', 'No native window API');
    },
  });

  let response = await app.invoke('GET', '/deepseek-pin/state');
  assert.equal(response.status, 200);
  assert.equal(response.json.supported, false);
  assert.equal(response.json.reason, 'ffi-unavailable');

  response = await app.invoke('POST', '/deepseek-pin/set', {
    headers: { 'content-type': 'application/json' },
    body: '{"pinned":true}',
  });
  assert.equal(response.status, 501);
  assert.equal(response.json.error.code, 'ffi-unavailable');
});
