import assert from 'node:assert/strict';
import test from 'node:test';
import {
  IOS_SAFARI_PASSKEYS_URL,
  PASSKEYS_URL,
  openPasskeysExternallyWithDeps,
} from './passkeyBrowser.ts';

test('uses native Browser plugin when available on Android', async () => {
  const calls: string[] = [];
  const result = await openPasskeysExternallyWithDeps({
    native: true,
    platform: 'android',
    browserPlugin: {
      open: async ({ url }) => { calls.push(`plugin:${url}`); },
    },
    openWindow: (url, target) => { calls.push(`open:${url}:${target}`); },
    copyUrl: async (url) => { calls.push(`copy:${url}`); return true; },
  });

  assert.deepEqual(result, { method: 'browser-plugin' });
  assert.deepEqual(calls, [`plugin:${PASSKEYS_URL}`]);
});

test('falls back to copying when native Browser plugin throws', async () => {
  const calls: string[] = [];
  const result = await openPasskeysExternallyWithDeps({
    native: true,
    platform: 'android',
    browserPlugin: {
      open: async () => { throw new Error('boom'); },
    },
    openWindow: (url, target) => { calls.push(`open:${url}:${target}`); },
    copyUrl: async (url) => { calls.push(`copy:${url}`); return true; },
  });

  assert.deepEqual(result, { method: 'copied' });
  assert.deepEqual(calls, [`copy:${PASSKEYS_URL}`]);
});

test('copies URL on Android native without Browser plugin (v2.1.0) instead of using intent:// or window.open', async () => {
  const calls: string[] = [];
  const result = await openPasskeysExternallyWithDeps({
    native: true,
    platform: 'android',
    browserPlugin: null,
    openWindow: (url, target) => { calls.push(`open:${url}:${target}`); },
    copyUrl: async (url) => { calls.push(`copy:${url}`); return true; },
  });

  assert.deepEqual(result, { method: 'copied' });
  assert.deepEqual(calls, [`copy:${PASSKEYS_URL}`]);
});

test('reports copy-failed on Android native when clipboard copy fails', async () => {
  const result = await openPasskeysExternallyWithDeps({
    native: true,
    platform: 'android',
    browserPlugin: null,
    openWindow: () => { throw new Error('should not be called'); },
    copyUrl: async () => false,
  });

  assert.deepEqual(result, { method: 'copy-failed' });
});

test('opens x-safari-https:// with _blank on iOS native without Browser plugin', async () => {
  const calls: string[] = [];
  const result = await openPasskeysExternallyWithDeps({
    native: true,
    platform: 'ios',
    browserPlugin: null,
    // Capacitor WKWebView createWebViewWith always returns nil/null.
    openWindow: (url, target) => { calls.push(`open:${url}:${target}`); return null; },
    copyUrl: async (url) => { calls.push(`copy:${url}`); return true; },
  });

  assert.deepEqual(result, { method: 'ios-safari' });
  assert.deepEqual(calls, [`open:${IOS_SAFARI_PASSKEYS_URL}:_blank`]);
});

test('falls back to copy on iOS native when window.open throws', async () => {
  const calls: string[] = [];
  const result = await openPasskeysExternallyWithDeps({
    native: true,
    platform: 'ios',
    browserPlugin: null,
    openWindow: () => { throw new Error('blocked'); },
    copyUrl: async (url) => { calls.push(`copy:${url}`); return true; },
  });

  assert.deepEqual(result, { method: 'copied' });
  assert.deepEqual(calls, [`copy:${PASSKEYS_URL}`]);
});

test('uses plain https URL with _blank on non-native web', async () => {
  const calls: string[] = [];
  const result = await openPasskeysExternallyWithDeps({
    native: false,
    platform: 'web',
    browserPlugin: null,
    openWindow: (url, target) => { calls.push(`open:${url}:${target}`); },
    copyUrl: async (url) => { calls.push(`copy:${url}`); return true; },
  });

  assert.deepEqual(result, { method: 'window-open' });
  assert.deepEqual(calls, [`open:${PASSKEYS_URL}:_blank`]);
});

test('uses native Browser plugin on iOS when available', async () => {
  const calls: string[] = [];
  const result = await openPasskeysExternallyWithDeps({
    native: true,
    platform: 'ios',
    browserPlugin: {
      open: async ({ url }) => { calls.push(`plugin:${url}`); },
    },
    openWindow: (url, target) => { calls.push(`open:${url}:${target}`); },
    copyUrl: async (url) => { calls.push(`copy:${url}`); return true; },
  });

  assert.deepEqual(result, { method: 'browser-plugin' });
  assert.deepEqual(calls, [`plugin:${PASSKEYS_URL}`]);
});

test('passkeys URLs point to /profile#passkeys', () => {
  assert.equal(PASSKEYS_URL, 'https://smymgame.tesarsoft.com/profile#passkeys');
  assert.equal(IOS_SAFARI_PASSKEYS_URL, 'x-safari-https://smymgame.tesarsoft.com/profile#passkeys');
});
