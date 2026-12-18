import test from 'node:test';
import assert from 'node:assert/strict';

import { pickTargetWindow } from '../win32.js';

function windowRow(overrides = {}) {
  return {
    hwnd: 1,
    pid: 500,
    title: '',
    visible: true,
    style: 0,
    exStyle: 0,
    width: 1200,
    height: 800,
    area: 960000,
    maximizable: true,
    toolWindow: false,
    topmost: false,
    owned: true,
    ...overrides,
  };
}

test('pickTargetWindow ignores ineligible windows and uses the parent window', () => {
  const rows = [
    windowRow({ hwnd: 1, visible: false }),
    windowRow({ hwnd: 2, maximizable: false }),
    windowRow({ hwnd: 3, toolWindow: true }),
    windowRow({ hwnd: 4, width: 200, height: 150, area: 30000 }),
    windowRow({ hwnd: 5, pid: 900, area: 5000000 }),
    windowRow({ hwnd: 6, pid: 500, area: 300000 }),
  ];
  assert.equal(pickTargetWindow(rows, { parentPid: 500, ownImage: 'C:\\App.exe' }).hwnd, 6);
});

test('pickTargetWindow prefers an owned foreground window over a larger parent window', () => {
  const rows = [
    windowRow({ hwnd: 10, pid: 500, area: 1600000 }),
    windowRow({ hwnd: 11, pid: 600, area: 480000, owned: true }),
  ];
  const target = pickTargetWindow(rows, {
    parentPid: 500,
    ownImage: 'C:\\App.exe',
    foregroundHwnd: 11,
  });
  assert.equal(target.hwnd, 11);
});

test('pickTargetWindow ignores a foreground window that does not belong to the app', () => {
  const rows = [
    windowRow({ hwnd: 10, pid: 500, area: 1600000 }),
    windowRow({ hwnd: 11, pid: 600, area: 480000, owned: false }),
  ];
  const target = pickTargetWindow(rows, {
    parentPid: 500,
    ownImage: 'C:\\App.exe',
    foregroundHwnd: 11,
  });
  assert.equal(target.hwnd, 10);
});

test('pickTargetWindow falls back to the largest window of the same executable', () => {
  const rows = [
    windowRow({ hwnd: 21, pid: 701, image: 'C:\\Other.exe', area: 1000000, owned: false }),
    windowRow({ hwnd: 22, pid: 702, image: 'c:\\app.exe', area: 250000, owned: false }),
    windowRow({ hwnd: 23, pid: 703, image: 'C:\\App.exe', area: 700000, owned: false }),
  ];
  const target = pickTargetWindow(rows, { parentPid: 999, ownImage: 'C:\\App.exe' });
  assert.equal(target.hwnd, 23);
});

test('pickTargetWindow returns undefined when nothing is eligible', () => {
  assert.equal(pickTargetWindow([], { parentPid: 500, ownImage: 'C:\\App.exe' }), undefined);
  assert.equal(pickTargetWindow([
    windowRow({ hwnd: 1, visible: false }),
    windowRow({ hwnd: 2, toolWindow: true }),
  ], { parentPid: 500, ownImage: 'C:\\App.exe' }), undefined);
  assert.equal(pickTargetWindow([
    windowRow({ hwnd: 3, pid: 901, owned: false, image: 'C:\\Other.exe' }),
  ], { parentPid: 500, ownImage: 'C:\\App.exe' }), undefined);
});
