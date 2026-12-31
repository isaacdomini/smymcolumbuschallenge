import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ANDROID_CHROME_PASSKEYS_URL,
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
    openExternalUrl: (url) => { calls.push(`external:${url}`); },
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
    openExternalUrl: (url) => { calls.push(`external:${url}`); },
    openWindow: (url, target) => { calls.push(`open:${url}:${target}`); },
    copyUrl: async (url) => { calls.push(`copy:${url}`); return true; },
  });

  assert.deepEqual(result, { method: 'copied' });
  assert.deepEqual(calls, [`copy:${PASSKEYS_URL}`]);
});

test('launches unencoded googlechrome:// URL same-window on Android native without Browser plugin (v2.1.0)', async () => {
  const calls: string[] = [];
  const result = await openPasskeysExternallyWithDeps({
    native: true,
    platform: 'android',
    browserPlugin: null,
    openExternalUrl: (url) => { calls.push(`external:${url}`); },
    openWindow: (url, target) => { calls.push(`open:${url}:${target}`); },
    copyUrl: async (url) => { calls.push(`copy:${url}`); return true; },
  });

  assert.deepEqual(result, { method: 'android-chrome' });
  assert.deepEqual(calls, [`external:${ANDROID_CHROME_PASSKEYS_URL}`]);
});

test('falls back to copy on Android native when googlechrome:// launch throws', async () => {
  const calls: string[] = [];
  const result = await openPasskeysExternallyWithDeps({
    native: true,
    platform: 'android',
    browserPlugin: null,
    openExternalUrl: () => { throw new Error('blocked'); },
    openWindow: () => { throw new Error('should not be called'); },
    copyUrl: async (url) => { calls.push(`copy:${url}`); return true; },
  });

  assert.deepEqual(result, { method: 'copied' });
  assert.deepEqual(calls, [`copy:${PASSKEYS_URL}`]);
});

test('reports copy-failed on Android native when launch throws and clipboard copy fails', async () => {
  const result = await openPasskeysExternallyWithDeps({
    native: true,
    platform: 'android',
    browserPlugin: null,
    openExternalUrl: () => { throw new Error('blocked'); },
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
    openExternalUrl: (url) => { calls.push(`external:${url}`); },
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
    openExternalUrl: (url) => { calls.push(`external:${url}`); },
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
    openExternalUrl: (url) => { calls.push(`external:${url}`); },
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
    openExternalUrl: (url) => { calls.push(`external:${url}`); },
    openWindow: (url, target) => { calls.push(`open:${url}:${target}`); },
    copyUrl: async (url) => { calls.push(`copy:${url}`); return true; },
  });

  assert.deepEqual(result, { method: 'browser-plugin' });
  assert.deepEqual(calls, [`plugin:${PASSKEYS_URL}`]);
});

test('passkeys URLs point to /profile#passkeys', () => {
  assert.equal(PASSKEYS_URL, 'https://smymgame.tesarsoft.com/profile#passkeys');
  assert.equal(
    ANDROID_CHROME_PASSKEYS_URL,
    'googlechrome://navigate?url=https://smymgame.tesarsoft.com/profile#passkeys'
  );
  assert.equal(new URL(ANDROID_CHROME_PASSKEYS_URL).host, 'navigate');
  assert.equal(IOS_SAFARI_PASSKEYS_URL, 'x-safari-https://smymgame.tesarsoft.com/profile#passkeys');
});
