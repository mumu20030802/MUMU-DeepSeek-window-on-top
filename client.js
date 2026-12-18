/* Window pin — browser half.
 *
 * One small pushpin button in the shell overlay, immediately left of the
 * Windows caption controls. The native window state lives in the Host half;
 * this module only mirrors it and sends explicit desired states.
 */
window.__ModuleLoader__.load({
  id: '@local/deepseek-window-pin',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'deepseekWindowPin';
    const STATE_URL = '/deepseek-pin/state';
    const SET_URL = '/deepseek-pin/set';
    const REQUEST_TIMEOUT_MS = 8000;

    const strings = {
      en: {
        label: 'Keep window on top',
        pinTip: 'Pin to top · Keep Harness above other windows',
        pinnedTip: 'Pinned on top · Click to unpin',
        retryTip: 'Window state unavailable · Click to retry',
        unavailableTip: 'Window not found · Click to retry',
        errorPinTip: 'Could not pin · Window is still not on top · Click to retry',
        errorUnpinTip: 'Could not unpin · Window is still on top · Click to retry',
        pinnedAnnouncement: 'DeepSeek Harness is now pinned on top.',
        unpinnedAnnouncement: 'DeepSeek Harness is no longer pinned on top.',
        errorAnnouncement: 'Could not change the window state. Click the pin to retry.',
        unavailableAnnouncement: 'The DeepSeek Harness window was not found. Click the pin to retry.',
      },
      zh: {
        label: '窗口置顶',
        pinTip: '固定到顶层 · 让 Harness 始终显示在其他窗口之上',
        pinnedTip: '已固定到顶层 · 点击取消',
        retryTip: '窗口状态暂不可用 · 点击重试',
        unavailableTip: '未找到 DeepSeek Harness 窗口 · 点击重试',
        errorPinTip: '固定失败 · 窗口仍未置顶 · 点击重试',
        errorUnpinTip: '取消置顶失败 · 窗口仍在顶层 · 点击重试',
        pinnedAnnouncement: 'DeepSeek Harness 已固定到顶层',
        unpinnedAnnouncement: '已取消窗口置顶',
        errorAnnouncement: '窗口置顶状态修改失败，请再次点击图钉重试',
        unavailableAnnouncement: '未找到 DeepSeek Harness 窗口，请再次点击图钉重试',
      },
    };

    const CSS = `
      .dsh-window-pin {
        position: fixed;
        top: 4px;
        right: 138px;
        width: 46px;
        height: 32px;
        z-index: 40;
        display: none;
        box-sizing: border-box;
        -webkit-app-region: no-drag;
        font-family: var(--dsw-font-family, sans-serif);
        line-height: 1;
      }
      html[data-windows-titlebar] .dsh-window-pin { display: block; }
      html[data-windows-titlebar][data-fullscreen] .dsh-window-pin { display: none; }
      .dsh-window-pin__button {
        width: 100%;
        height: 100%;
        margin: 0;
        padding: 0;
        border: 0;
        border-radius: 6px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: transparent;
        color: var(--dsw-alias-label-primary);
        cursor: default;
        outline: none;
        -webkit-app-region: no-drag;
        transition: background-color 120ms ease, color 120ms ease, transform 120ms ease;
      }
      .dsh-window-pin__button:hover:not([aria-disabled='true']) {
        background: color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent);
        color: var(--dsw-alias-label-primary);
      }
      .dsh-window-pin__button:active:not([aria-disabled='true']) { transform: scale(0.94); }
      .dsh-window-pin__button:focus-visible {
        outline: 2px solid var(--dsw-alias-brand-primary);
        outline-offset: -2px;
      }
      .dsh-window-pin[data-pinned='true'] .dsh-window-pin__button {
        background: var(--dsw-alias-brand-primary);
        color: var(--dsw-alias-bg-base);
      }
      .dsh-window-pin[data-pinned='true'] .dsh-window-pin__button:hover:not([aria-disabled='true']) {
        background: color-mix(in srgb, var(--dsw-alias-brand-primary) 86%, var(--dsw-alias-bg-base));
        color: var(--dsw-alias-bg-base);
      }
      .dsh-window-pin[data-pinned='true'] .dsh-window-pin__button:focus-visible {
        outline-color: var(--dsw-alias-bg-base);
        outline-offset: -3px;
      }
      .dsh-window-pin[data-error='true']:not([data-pinned='true']) .dsh-window-pin__button {
        color: var(--dsw-alias-state-error-primary);
      }
      .dsh-window-pin__button[aria-disabled='true'] { opacity: 0.62; cursor: default; }
      .dsh-window-pin__icon {
        display: block;
        width: 16px;
        height: 16px;
        pointer-events: none;
      }
      .dsh-window-pin[data-busy='true'] .dsh-window-pin__icon {
        animation: dsh-window-pin-pulse 720ms ease-in-out infinite;
      }
      .dsh-window-pin__tip {
        position: absolute;
        top: calc(100% + 8px);
        right: 0;
        padding: 5px 9px;
        border-radius: 7px;
        border: 1px solid var(--dsw-alias-border-l1);
        background: var(--dsw-alias-bg-overlay);
        color: var(--dsw-alias-label-primary);
        box-shadow: 0 4px 14px color-mix(in srgb, var(--dsw-alias-label-primary) 16%, transparent);
        font: 400 12px/18px var(--dsw-font-family, sans-serif);
        white-space: nowrap;
        pointer-events: none;
        opacity: 0;
        visibility: hidden;
        transform: translateY(-3px);
        transition: opacity 120ms ease, transform 120ms ease, visibility 0s linear 120ms;
      }
      .dsh-window-pin__button:hover ~ .dsh-window-pin__tip,
      .dsh-window-pin__button:focus-visible ~ .dsh-window-pin__tip {
        opacity: 1;
        visibility: visible;
        transform: none;
        transition-delay: 0s;
      }
      .dsh-window-pin__sr {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
        border: 0;
      }
      @keyframes dsh-window-pin-pulse {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: 0.45; transform: scale(0.88); }
      }
      @media (prefers-reduced-motion: reduce) {
        .dsh-window-pin__button, .dsh-window-pin__tip { transition: none; }
        .dsh-window-pin[data-busy='true'] .dsh-window-pin__icon { animation: none; }
      }
    `;

    function isStateResponse(value) {
      return (
        value !== null
        && typeof value === 'object'
        && typeof value.supported === 'boolean'
        && typeof value.pinned === 'boolean'
      );
    }

    async function requestJson(url, options) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch(url, {
          credentials: 'same-origin',
          cache: 'no-store',
          ...options,
          signal: controller.signal,
        });
        let payload = null;
        try {
          payload = await response.json();
        } catch {
          // The status check below reports malformed or empty responses.
        }
        if (!response.ok || !isStateResponse(payload)) {
          const error = new Error(payload?.error?.message ?? `Window pin request failed (${response.status})`);
          error.code = payload?.error?.code;
          throw error;
        }
        return payload;
      } finally {
        clearTimeout(timer);
      }
    }

    function toView(payload) {
      if (!payload.supported) {
        return { phase: 'unsupported', pinned: false, busy: false };
      }
      if (payload.available === false) {
        return { phase: 'error', pinned: false, busy: false, reason: 'unavailable' };
      }
      return { phase: 'ready', pinned: payload.pinned, busy: false };
    }

    function WindowPinButton({ t }) {
      const [view, setView] = React.useState({ phase: 'loading', pinned: false, busy: false });
      const mountedRef = React.useRef(false);
      const requestRef = React.useRef(0);
      const busyRef = React.useRef(false);

      React.useEffect(() => {
        mountedRef.current = true;
        let active = true;

        const sync = async (initial) => {
          if (!active || (!initial && (busyRef.current || document.visibilityState === 'hidden'))) return;
          const request = ++requestRef.current;
          try {
            const payload = await requestJson(STATE_URL);
            if (!active || request !== requestRef.current) return;
            setView((current) => {
              if (current.busy) return current;
              const next = toView(payload);
              if (next.phase === 'ready') {
                return { ...next, announcement: initial ? null : (current.announcement ?? null) };
              }
              if (!initial && current.phase === 'ready') {
                return { ...current, error: 'unavailable' };
              }
              return { ...next, announcement: current.announcement ?? null };
            });
          } catch {
            if (!active || request !== requestRef.current) return;
            setView((current) => {
              if (current.busy) return current;
              // A silent refresh must not erase a confirmed state. The next
              // explicit click will surface any persistent failure.
              if (!initial && current.phase === 'ready') return current;
              return {
                phase: 'error',
                pinned: current.pinned,
                busy: false,
                error: 'unreachable',
                announcement: current.announcement ?? null,
              };
            });
          }
        };

        sync(true);
        const onFocus = () => {
          sync(false);
        };
        const onVisibility = () => {
          if (!document.hidden) sync(false);
        };
        window.addEventListener('focus', onFocus);
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
          active = false;
          mountedRef.current = false;
          requestRef.current += 1;
          window.removeEventListener('focus', onFocus);
          document.removeEventListener('visibilitychange', onVisibility);
        };
      }, []);

      const onClick = async () => {
        if (busyRef.current || view.busy || view.phase === 'loading' || view.phase === 'unsupported') return;
        busyRef.current = true;
        const request = ++requestRef.current;
        try {
          if (view.phase === 'error') {
            setView(current => ({ ...current, busy: true }));
            try {
              const payload = await requestJson(STATE_URL);
              if (!mountedRef.current || request !== requestRef.current) return;
              setView(current => ({ ...toView(payload), announcement: current.announcement ?? null }));
            } catch {
              if (!mountedRef.current || request !== requestRef.current) return;
              setView(current => ({ ...current, busy: false }));
            }
            return;
          }

          const desired = !view.pinned;
          setView(current => ({ ...current, busy: true, error: null }));
          try {
            const payload = await requestJson(SET_URL, {
              method: 'POST',
              headers: {
                accept: 'application/json',
                'content-type': 'application/json',
              },
              body: JSON.stringify({ pinned: desired }),
            });
            if (!mountedRef.current || request !== requestRef.current) return;
            if (!payload.supported) {
              setView(toView(payload));
              return;
            }
            if (payload.available === false) {
              setView(current => ({
                ...current,
                busy: false,
                error: 'unavailable',
                announcement: 'unavailableAnnouncement',
              }));
              return;
            }
            setView({
              phase: 'ready',
              pinned: payload.pinned,
              busy: false,
              error: null,
              announcement: payload.pinned ? 'pinnedAnnouncement' : 'unpinnedAnnouncement',
            });
          } catch (error) {
            if (!mountedRef.current || request !== requestRef.current) return;
            const unavailable = error?.code === 'window-not-found';
            setView(current => ({
              ...current,
              busy: false,
              error: unavailable ? 'unavailable' : 'failed',
              // Keep the last confirmed pinned state and aria-pressed value.
              // Clicking again retries the same desired change.
              announcement: unavailable
                ? 'unavailableAnnouncement'
                : (current.pinned ? 'errorUnpinTip' : 'errorPinTip'),
            }));
          }
        } finally {
          busyRef.current = false;
        }
      };

      if (view.phase === 'loading' || view.phase === 'unsupported') return null;

      const pinned = view.phase === 'ready' && view.pinned;
      const hasError = view.phase === 'error' || Boolean(view.error);
      let tipKey;
      if (view.phase === 'error') {
        tipKey = view.error === 'unavailable' ? 'unavailableTip' : 'retryTip';
      } else if (view.error) {
        tipKey = view.error === 'unavailable'
          ? 'unavailableTip'
          : (pinned ? 'errorUnpinTip' : 'errorPinTip');
      } else {
        tipKey = pinned ? 'pinnedTip' : 'pinTip';
      }
      const tip = t(tipKey);
      const announcement = view.announcement ? t(view.announcement) : '';

      return h(
        React.Fragment,
        null,
        h('style', { key: 'style' }, CSS),
        h(
          'div',
          {
            key: 'pin',
            className: 'dsh-window-pin',
            'data-dsh-window-pin': '',
            'data-phase': view.phase,
            'data-pinned': pinned ? 'true' : 'false',
            'data-busy': view.busy ? 'true' : 'false',
            'data-error': hasError ? 'true' : 'false',
          },
          h(
            'button',
            {
              type: 'button',
              className: 'dsh-window-pin__button',
              onClick,
              'aria-label': t('label'),
              'aria-describedby': 'dsh-window-pin-tip',
              'aria-disabled': view.busy ? 'true' : undefined,
              'aria-pressed': view.phase === 'ready' ? pinned : undefined,
              'aria-busy': view.busy || undefined,
            },
            h(
              'svg',
              {
                className: 'dsh-window-pin__icon',
                viewBox: '0 0 24 24',
                width: 16,
                height: 16,
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 1.8,
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
                'aria-hidden': 'true',
                focusable: 'false',
              },
              h('path', {
                d: 'M12 17v5',
              }),
              h('path', {
                d: 'M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 4 15.24V16a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z',
                fill: pinned ? 'currentColor' : 'none',
                fillOpacity: pinned ? 0.16 : 0,
              }),
            ),
          ),
          h(
            'span',
            {
              className: 'dsh-window-pin__tip',
              id: 'dsh-window-pin-tip',
              role: 'tooltip',
            },
            tip,
          ),
          h(
            'span',
            {
              className: 'dsh-window-pin__sr',
              role: 'status',
              'aria-live': 'polite',
              'aria-atomic': 'true',
            },
            announcement,
          ),
        ),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, strings), 'window pin: locale');
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'window-pin',
          order: 40,
          locale: NS,
        }, WindowPinButton));
      },
    };
  },
});
