/**
 * Host half of the window pin plugin.
 *
 * Keeps a small authenticated JSON endpoint on the DSH Web carrier for the
 * titlebar button. Each call re-reads the target window's real Windows style,
 * so the button cannot drift out of sync with the native topmost state.
 */

import {
  WindowPinError,
  findTargetWindow,
  setWindowTopmost,
} from './win32.js';

export const name = 'deepseek-window-pin';
export const inject = ['webServer'];

const PREFIX = '/deepseek-pin';
const MAX_BODY_BYTES = 4096;

function sendJson(res, status, value) {
  if (res.headersSent) {
    res.end();
    return;
  }
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
}

function errorBody(code, message) {
  return { error: { code, message } };
}

async function readJsonBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) {
      throw Object.assign(new Error('Request body is too large.'), {
        status: 413,
        code: 'payload-too-large',
      });
    }
    chunks.push(buffer);
  }
  let value;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('Request body must be valid JSON.'), {
      status: 400,
      code: 'invalid-request',
    });
  }
  return value;
}

function errorStatus(code) {
  if (code === 'unsupported-platform' || code === 'ffi-unavailable') return 501;
  if (code === 'window-not-found') return 503;
  return 500;
}

/**
 * @param {object} ctx - Cordis Host context carrying webServer.
 */
export function apply(ctx, _config, runtime = {}) {
  const findWindow = runtime.findTargetWindow ?? findTargetWindow;
  const applyTopmost = runtime.setWindowTopmost ?? setWindowTopmost;
  /** Main window last pinned by this plugin; unpinned again on disposal. */
  let pinnedHwnd;
  let pinnedByUs = false;

  function currentState() {
    if (process.platform !== 'win32') {
      return { supported: false, available: false, pinned: false, reason: 'unsupported-platform' };
    }
    try {
      const target = findWindow();
      if (target === undefined) {
        return { supported: true, available: false, pinned: false, reason: 'window-not-found' };
      }
      if (target.hwnd !== pinnedHwnd) {
        // Observation alone never claims ownership: cleanup must not unpin a
        // window that was already topmost for some other reason.
        pinnedHwnd = target.hwnd;
        pinnedByUs = false;
      }
      return { supported: true, available: true, pinned: target.topmost };
    } catch (error) {
      if (error instanceof WindowPinError && error.code === 'ffi-unavailable') {
        return { supported: false, available: false, pinned: false, reason: error.code };
      }
      return {
        supported: true,
        available: false,
        pinned: false,
        reason: error instanceof WindowPinError ? error.code : 'inspection-failed',
      };
    }
  }

  function setPinned(pinned) {
    const target = findWindow();
    if (target === undefined) {
      throw new WindowPinError('window-not-found', 'The DeepSeek Harness window could not be found.');
    }
    const applied = applyTopmost(target.hwnd, pinned);
    pinnedHwnd = applied.hwnd;
    pinnedByUs = applied.topmost;
    return { supported: true, available: true, pinned: applied.topmost };
  }

  async function handler(req, res) {
    try {
      const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;

      if (pathname === `${PREFIX}/state`) {
        if (req.method !== 'GET') {
          res.setHeader('allow', 'GET');
          sendJson(res, 405, errorBody('method-not-allowed', 'Use GET for this endpoint.'));
          return;
        }
        sendJson(res, 200, currentState());
        return;
      }

      if (pathname === `${PREFIX}/set`) {
        if (req.method !== 'POST') {
          res.setHeader('allow', 'POST');
          sendJson(res, 405, errorBody('method-not-allowed', 'Use POST for this endpoint.'));
          return;
        }
        const contentType = String(req.headers['content-type'] ?? '')
          .split(';', 1)[0]
          .trim()
          .toLowerCase();
        if (contentType !== 'application/json') {
          sendJson(
            res,
            415,
            errorBody('unsupported-media-type', 'Send the request as application/json.'),
          );
          return;
        }
        let body;
        try {
          body = await readJsonBody(req);
        } catch (error) {
          sendJson(res, error.status ?? 400, errorBody(error.code ?? 'invalid-request', error.message));
          return;
        }
        if (body === null || typeof body !== 'object' || typeof body.pinned !== 'boolean') {
          sendJson(res, 400, errorBody('invalid-request', 'The pinned field must be a boolean.'));
          return;
        }
        sendJson(res, 200, setPinned(body.pinned));
        return;
      }

      sendJson(res, 404, errorBody('not-found', 'Unknown window pin endpoint.'));
    } catch (error) {
      const code = error instanceof WindowPinError ? error.code : 'internal-error';
      const message = error instanceof Error ? error.message : String(error);
      sendJson(res, errorStatus(code), errorBody(code, message));
    }
  }

  ctx.effect(() => {
    const disposeRoute = ctx.webServer.register({
      kind: 'prefix',
      path: PREFIX,
      auth: 'required',
      handler,
    });
    return () => {
      try {
        disposeRoute();
      } catch {
        // The route owner may already be tearing down.
      }
      if (pinnedByUs && pinnedHwnd !== undefined) {
        try {
          // Leaving a previously pinned window on top after its control vanished
          // would strand the user, so disabling/uninstalling releases the pin.
          applyTopmost(pinnedHwnd, false);
        } catch {
          // The app window may already be gone during shutdown.
        }
      }
      pinnedByUs = false;
      pinnedHwnd = undefined;
    };
  }, 'deepseek-window-pin: authenticated state endpoints');
}
