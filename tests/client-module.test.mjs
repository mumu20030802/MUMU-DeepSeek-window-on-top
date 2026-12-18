import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function loadClientDefinition() {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  let definition;
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(value) {
          definition = value;
        },
      },
    },
  };
  vm.runInNewContext(source, sandbox, { filename: 'client.js' });
  return definition;
}

test('browser module registers one localized shell overlay entry', () => {
  const definition = loadClientDefinition();
  assert.equal(definition.id, '@local/deepseek-window-pin');
  assert.equal(typeof definition.factory, 'function');

  const react = {
    Fragment: Symbol('Fragment'),
    createElement() {
      return {};
    },
    useState(initial) {
      return [initial, () => {}];
    },
    useRef(initial) {
      return { current: initial };
    },
    useEffect() {},
  };
  const plugin = definition.factory((name) => {
    if (name === 'react') return react;
    throw new Error(`unexpected browser import: ${name}`);
  });
  assert.deepEqual([...plugin.inject], ['slots', 'locale']);

  const registeredLocales = [];
  let slotKey;
  let registration;
  const ctx = {
    effect(callback) {
      return callback();
    },
    locale: {
      register(ns, strings) {
        registeredLocales.push({ ns, strings });
        return () => {};
      },
    },
    slots: {
      inject(key, callback) {
        slotKey = key;
        return callback();
      },
      register(options, component) {
        registration = { options, component };
        return () => {};
      },
    },
  };

  plugin.apply(ctx);
  assert.equal(slotKey, 'shell.overlay');
  assert.equal(registration.options.name, 'shell.overlay');
  assert.equal(registration.options.id, 'window-pin');
  assert.equal(registration.options.locale, 'deepseekWindowPin');
  assert.equal(typeof registration.component, 'function');
  assert.equal(registeredLocales.length, 1);
  assert.equal(registeredLocales[0].ns, 'deepseekWindowPin');
  assert.equal(registeredLocales[0].strings.zh.label, '窗口置顶');
  assert.equal(registeredLocales[0].strings.zh.pinTip, '固定到顶层 · 让 Harness 始终显示在其他窗口之上');
  assert.equal(registeredLocales[0].strings.en.label, 'Keep window on top');
  assert.equal(registeredLocales[0].strings.en.pinnedAnnouncement, 'DeepSeek Harness is now pinned on top.');
});

test('button styles stay on titlebar, use theme tokens, and hide in fullscreen', () => {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  assert.match(source, /right:\s*138px;/);
  assert.match(source, /top:\s*4px;/);
  assert.match(source, /width:\s*46px;/);
  assert.match(source, /height:\s*32px;/);
  assert.match(source, /html\[data-windows-titlebar\]\[data-fullscreen\] \.dsh-window-pin \{ display: none; \}/);
  assert.match(source, /aria-pressed/);
  assert.match(source, /aria-disabled/);
  assert.match(source, /role: 'status'/);
  assert.doesNotMatch(source, /disabled:\s*view\.busy/);
  assert.match(source, /background: var\(--dsw-alias-brand-primary\);/);
  assert.match(source, /color: var\(--dsw-alias-bg-base\);/);
  assert.match(source, /prefers-reduced-motion:\s*reduce/);
  assert.match(source, /-webkit-app-region:\s*no-drag/);
  // Styling inherits the host palette instead of baking in literal colors.
  assert.doesNotMatch(source, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(source, /rgba?\(/);
});
