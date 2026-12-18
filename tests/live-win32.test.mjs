import test from 'node:test';
import assert from 'node:assert/strict';

import { findTargetWindow, getWindowState, setWindowTopmost } from '../win32.js';

const enabled = process.platform === 'win32' && process.env.DSH_WINDOW_PIN_LIVE === '1';

test(
  'live: toggles the real topmost bit on the running DeepSeek Harness window',
  { skip: !enabled && 'Set DSH_WINDOW_PIN_LIVE=1 to toggle the running DSH window temporarily' },
  () => {
    const target = findTargetWindow({ preferForeground: false });
    assert.ok(target, 'the running DeepSeek Harness main window was not found');
    const before = getWindowState(target.hwnd);
    try {
      const pinned = setWindowTopmost(target.hwnd, true);
      assert.equal(pinned.topmost, true);
      assert.equal(getWindowState(target.hwnd).topmost, true);
      // Pin/unpin must not move or resize the window.
      assert.equal(pinned.width, before.width);
      assert.equal(pinned.height, before.height);

      const unpinned = setWindowTopmost(target.hwnd, false);
      assert.equal(unpinned.topmost, false);
      assert.equal(getWindowState(target.hwnd).topmost, false);
    } finally {
      if (getWindowState(target.hwnd).topmost !== before.topmost) {
        setWindowTopmost(target.hwnd, before.topmost);
      }
    }
  },
);
