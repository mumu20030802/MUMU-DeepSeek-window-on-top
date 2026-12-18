/**
 * Win32 window helpers for the window pin plugin.
 *
 * DSH's Host runs as a Node child process, so it cannot import Electron's
 * BrowserWindow. It does share the desktop app's executable and bundled koffi
 * runtime, which is enough to flip WS_EX_TOPMOST on the app's main HWND.
 * Everything here is lazy: the Web half can load on any platform without
 * touching Win32.
 */

import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const GWL_STYLE = -16;
const GWL_EXSTYLE = -20;
const WS_MAXIMIZEBOX = 0x00010000;
const WS_EX_TOPMOST = 0x00000008;
const WS_EX_TOOLWINDOW = 0x00000080;
const GA_ROOT = 2;
const HWND_TOPMOST = -1;
const HWND_NOTOPMOST = -2;
const SWP_NOSIZE = 0x0001;
const SWP_NOMOVE = 0x0002;
const SWP_NOACTIVATE = 0x0010;
const SWP_FLAGS = SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const MIN_WINDOW_WIDTH = 320;
const MIN_WINDOW_HEIGHT = 200;

export class WindowPinError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'WindowPinError';
    this.code = code;
  }
}

/** Candidate package anchors for resolving DSH's bundled koffi. */
export function koffiAnchors(execPath = process.execPath) {
  const resources = join(dirname(execPath), 'resources');
  return [
    join(resources, 'app.asar', 'dsh', 'package.json'),
    join(resources, 'app.asar', 'package.json'),
    join(resources, 'app', 'dsh', 'package.json'),
    join(resources, 'app', 'package.json'),
  ];
}

/** Resolve koffi from the running DSH installation rather than the plugin. */
export function loadKoffi(anchors = koffiAnchors(), createRequireFn = createRequire) {
  for (const anchor of anchors) {
    try {
      const candidate = createRequireFn(anchor)('koffi');
      if (candidate && typeof candidate.load === 'function') return candidate;
    } catch {
      // Try the next layout.
    }
  }
  return undefined;
}

// Koffi type registrations live as long as the required koffi module, even
// across Cordis HMR reloads of this file. Cache the binding table on it so a
// reload never registers a duplicate callback type.
const API_KEY = Symbol.for('@local/deepseek-window-pin.win32.v1');

function bindApi(koffi) {
  const cached = koffi[API_KEY];
  if (cached !== undefined) return cached;
  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');
  const enumProto = koffi.proto(
    'bool __stdcall DshWindowPinEnumProcV1(intptr_t hwnd, intptr_t lParam)',
  );
  const api = {
    koffi,
    enumProto,
    EnumWindows: user32.func('bool __stdcall EnumWindows(void *cb, intptr_t param)'),
    IsWindow: user32.func('bool __stdcall IsWindow(intptr_t hwnd)'),
    IsWindowVisible: user32.func('bool __stdcall IsWindowVisible(intptr_t hwnd)'),
    GetWindowLongW: user32.func('int32 __stdcall GetWindowLongW(intptr_t hwnd, int index)'),
    GetWindowRect: user32.func('bool __stdcall GetWindowRect(intptr_t hwnd, void *rect)'),
    GetWindowThreadProcessId: user32.func(
      'uint32 __stdcall GetWindowThreadProcessId(intptr_t hwnd, void *pid)',
    ),
    GetWindowTextW: user32.func('int __stdcall GetWindowTextW(intptr_t hwnd, void *buf, int max)'),
    GetForegroundWindow: user32.func('intptr_t __stdcall GetForegroundWindow()'),
    GetAncestor: user32.func('intptr_t __stdcall GetAncestor(intptr_t hwnd, uint32 flags)'),
    SetWindowPos: user32.func(
      'bool __stdcall SetWindowPos(intptr_t hwnd, intptr_t after, int x, int y, int cx, int cy, uint32 flags)',
    ),
    OpenProcess: kernel32.func(
      'intptr_t __stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)',
    ),
    QueryFullProcessImageNameW: kernel32.func(
      'bool __stdcall QueryFullProcessImageNameW(intptr_t handle, uint32 flags, void *buf, void *size)',
    ),
    CloseHandle: kernel32.func('bool __stdcall CloseHandle(intptr_t handle)'),
  };
  Object.defineProperty(koffi, API_KEY, {
    value: api,
    enumerable: false,
    configurable: false,
    writable: false,
  });
  return api;
}

/** Load the Win32 function table, or throw a typed unsupported error. */
export function getWin32Api() {
  if (process.platform !== 'win32') {
    throw new WindowPinError('unsupported-platform', 'Window pinning requires Windows desktop.');
  }
  const koffi = loadKoffi();
  if (koffi === undefined) {
    throw new WindowPinError('ffi-unavailable', 'The bundled Windows runtime is unavailable.');
  }
  try {
    return bindApi(koffi);
  } catch (error) {
    throw new WindowPinError(
      'ffi-unavailable',
      `Could not open the Windows window API: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function readTitle(api, hwnd) {
  try {
    const buffer = Buffer.alloc(1024);
    const written = api.GetWindowTextW(hwnd, buffer, 512);
    return written > 0 ? buffer.toString('utf16le', 0, written * 2) : '';
  } catch {
    return '';
  }
}

function readImage(api, pid) {
  const handle = api.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
  if (!handle) return '';
  try {
    const buffer = Buffer.alloc(4096);
    const size = Buffer.alloc(4);
    size.writeUInt32LE(2048, 0);
    if (!api.QueryFullProcessImageNameW(handle, 0, buffer, size)) return '';
    return buffer.toString('utf16le', 0, size.readUInt32LE(0) * 2);
  } catch {
    return '';
  } finally {
    api.CloseHandle(handle);
  }
}

function readWindow(api, hwnd, { title = false } = {}) {
  const handle = Number(hwnd);
  if (!Number.isFinite(handle) || handle === 0 || !api.IsWindow(handle)) return undefined;
  const style = api.GetWindowLongW(handle, GWL_STYLE) >>> 0;
  const exStyle = api.GetWindowLongW(handle, GWL_EXSTYLE) >>> 0;
  const pidBuffer = Buffer.alloc(8);
  api.GetWindowThreadProcessId(handle, pidBuffer);
  const pid = pidBuffer.readUInt32LE(0);
  const rect = Buffer.alloc(16);
  const sized = api.GetWindowRect(handle, rect);
  const width = sized ? rect.readInt32LE(8) - rect.readInt32LE(0) : 0;
  const height = sized ? rect.readInt32LE(12) - rect.readInt32LE(4) : 0;
  return {
    hwnd: handle,
    pid,
    title: title ? readTitle(api, handle) : '',
    visible: !!api.IsWindowVisible(handle),
    style,
    exStyle,
    width,
    height,
    area: Math.max(0, width) * Math.max(0, height),
    maximizable: (style & WS_MAXIMIZEBOX) !== 0,
    toolWindow: (exStyle & WS_EX_TOOLWINDOW) !== 0,
    topmost: (exStyle & WS_EX_TOPMOST) !== 0,
  };
}

function isEligible(row) {
  return (
    row !== undefined
    && row.visible
    && row.maximizable
    && !row.toolWindow
    && row.width >= MIN_WINDOW_WIDTH
    && row.height >= MIN_WINDOW_HEIGHT
  );
}

/**
 * Enumerate visible top-level windows. Titles are read only when requested:
 * they are synchronous cross-process reads and are unnecessary for choosing
 * the largest owned window.
 */
export function enumerateWindows({ titles = false } = {}) {
  const api = getWin32Api();
  const rows = [];
  const callback = api.koffi.register((hwnd) => {
    try {
      const row = readWindow(api, hwnd, { title: titles });
      if (row !== undefined) rows.push(row);
    } catch {
      // One inaccessible window must not stop enumeration.
    }
    return true;
  }, api.koffi.pointer(api.enumProto));
  try {
    api.EnumWindows(callback, 0);
  } finally {
    api.koffi.unregister(callback);
  }
  return rows;
}

/** Pure selection step: prefer the foreground window, then DSH's own process. */
export function pickTargetWindow(rows, { parentPid, ownImage, foregroundHwnd } = {}) {
  const candidates = rows.filter(isEligible);
  if (candidates.length === 0) return undefined;
  if (foregroundHwnd !== undefined) {
    const foreground = candidates.find(row => row.hwnd === foregroundHwnd);
    if (foreground !== undefined && foreground.owned) return foreground;
  }
  const parentWindows = candidates.filter(row => row.pid === parentPid);
  if (parentWindows.length > 0) {
    return [...parentWindows].sort((left, right) => right.area - left.area)[0];
  }
  const own = typeof ownImage === 'string' ? ownImage.toLowerCase() : '';
  if (own === '') return undefined;
  const ownWindows = candidates.filter(row => row.image !== undefined && row.image.toLowerCase() === own);
  return [...ownWindows].sort((left, right) => right.area - left.area)[0];
}

/**
 * Find the DSH main window for the current Host process.
 *
 * A click on the pin happens in the foreground window, so prefer that window
 * when it belongs to this executable. Otherwise fall back to the Host's
 * parent Electron process, then to the largest visible window of this exe.
 */
export function findTargetWindow({
  parentPid = process.ppid,
  ownImage = process.execPath,
  preferForeground = true,
} = {}) {
  const api = getWin32Api();
  const own = String(ownImage ?? '').toLowerCase();
  const imageCache = new Map();
  const imageFor = (pid) => {
    if (!imageCache.has(pid)) imageCache.set(pid, readImage(api, pid));
    return imageCache.get(pid);
  };
  const belongsToApp = (row) => (
    row.pid === parentPid
    || row.pid === process.pid
    || (own !== '' && imageFor(row.pid).toLowerCase() === own)
  );
  let foregroundHwnd;
  if (preferForeground) {
    const raw = api.GetForegroundWindow();
    const handle = Number(raw);
    if (handle !== 0) {
      const root = Number(api.GetAncestor(handle, GA_ROOT));
      const row = readWindow(api, root || handle);
      if (isEligible(row)) {
        row.owned = belongsToApp(row);
        row.image = imageCache.get(row.pid) ?? '';
        if (row.owned) return row;
        foregroundHwnd = row.hwnd;
      }
    }
  }
  const rows = [];
  for (const row of enumerateWindows()) {
    if (!isEligible(row)) continue;
    row.owned = belongsToApp(row);
    row.image = imageCache.get(row.pid) ?? '';
    rows.push(row);
  }
  return pickTargetWindow(rows, { parentPid, ownImage: own, foregroundHwnd });
}

/** Read the live native topmost bit for one window. */
export function getWindowState(hwnd) {
  const api = getWin32Api();
  const row = readWindow(api, hwnd, { title: true });
  if (row === undefined) {
    throw new WindowPinError('window-not-found', 'The DeepSeek Harness window is no longer available.');
  }
  return row;
}

/** Flip WS_EX_TOPMOST without moving, resizing, or activating the window. */
export function setWindowTopmost(hwnd, pinned) {
  const api = getWin32Api();
  const row = readWindow(api, hwnd);
  if (row === undefined) {
    throw new WindowPinError('window-not-found', 'The DeepSeek Harness window is no longer available.');
  }
  const applied = api.SetWindowPos(
    row.hwnd,
    pinned ? HWND_TOPMOST : HWND_NOTOPMOST,
    0,
    0,
    0,
    0,
    SWP_FLAGS,
  );
  const after = readWindow(api, row.hwnd);
  if (!applied || after === undefined || after.topmost !== pinned) {
    throw new WindowPinError('set-topmost-failed', 'Windows did not apply the always-on-top state.');
  }
  return after;
}
