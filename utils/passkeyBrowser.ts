import { Capacitor } from '@capacitor/core';

export const PASSKEYS_URL = 'https://smymgame.tesarsoft.com/profile#passkeys';
export const ANDROID_CHROME_PASSKEYS_URL =
  'googlechrome://navigate?url=https://smymgame.tesarsoft.com/profile#passkeys';
export const IOS_SAFARI_PASSKEYS_URL = 'x-safari-https://smymgame.tesarsoft.com/profile#passkeys';

export type OpenPasskeysResult =
  | { method: 'browser-plugin' }
  | { method: 'android-chrome' }
  | { method: 'ios-safari' }
  | { method: 'window-open' }
  | { method: 'copied' }
  | { method: 'copy-failed' };

interface BrowserPluginLike {
  open(options: { url: string }): Promise<void>;
}

interface ClipboardPluginLike {
  write(options: { string: string }): Promise<void>;
}

let cachedBrowserPlugin: BrowserPluginLike | null = null;
let cachedClipboardPlugin: ClipboardPluginLike | null = null;

function getNativeBrowserPlugin(): BrowserPluginLike | null {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('Browser')) {
    return null;
  }
  if (!cachedBrowserPlugin) {
    cachedBrowserPlugin = Capacitor.registerPlugin<BrowserPluginLike>('Browser');
  }
  return cachedBrowserPlugin;
}

export function hasNativeBrowserPlugin(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Browser');
}

export async function copyPasskeysUrl(url: string = PASSKEYS_URL): Promise<boolean> {
  try {
    if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Clipboard')) {
      if (!cachedClipboardPlugin) {
        cachedClipboardPlugin = Capacitor.registerPlugin<ClipboardPluginLike>('Clipboard');
      }
      await cachedClipboardPlugin.write({ string: url });
      return true;
    }
  } catch {
    // Fall back to web clipboard APIs.
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
      return true;
    }
  } catch {
    // Fall back to execCommand when Clipboard API is unavailable or blocked.
  }

  try {
    if (typeof document === 'undefined' || !document.body) return false;
    const textarea = document.createElement('textarea');
    textarea.value = url;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, url.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

function launchSameWindowUrl(url: string): void {
  if (typeof document !== 'undefined' && document.body) {
    const link = document.createElement('a');
    link.href = url;
    link.style.display = 'none';
    document.body.appendChild(link);
    try {
      link.click();
    } finally {
      link.remove();
    }
    return;
  }
  window.location.href = url;
}

export interface OpenPasskeysDeps {
  native: boolean;
  platform: string;
  browserPlugin: BrowserPluginLike | null;
  openExternalUrl: (url: string) => void;
  openWindow: (url: string, target: string) => unknown;
  copyUrl: (url: string) => Promise<boolean>;
}

/**
 * Opens the passkeys page outside the native WebView when supported.
 *
 * On Android builds without @capacitor/browser (including v2.1.0), navigate
 * same-window to the unencoded googlechrome://navigate?url=... URI. Its host
 * ("navigate") is not in allowNavigation, so Capacitor's Bridge.launchIntent()
 * hands it to Android via Intent.ACTION_VIEW and returns true even on
 * ActivityNotFoundException (keeping the WebView off an error page). The inner
 * URL must stay unencoded because Chromium's
 * ExternalNavigationHandler.getUrlFromSelfSchemeUrl() strips the prefix with
 * substring() without URL-decoding.
 *
 * On iOS builds without @capacitor/browser, window.open(..., '_blank') with
 * x-safari-https:// triggers WKWebView's createWebViewWith handler, which
 * calls UIApplication.shared.open() and bypasses Universal Links.
 */
export async function openPasskeysExternallyWithDeps(
  deps: OpenPasskeysDeps,
  url: string = PASSKEYS_URL,
  iosSafariUrl: string = IOS_SAFARI_PASSKEYS_URL,
  androidChromeUrl: string = ANDROID_CHROME_PASSKEYS_URL
): Promise<OpenPasskeysResult> {
  if (deps.native && deps.browserPlugin) {
    try {
      await deps.browserPlugin.open({ url });
      return { method: 'browser-plugin' };
    } catch {
      const copied = await deps.copyUrl(url);
      return { method: copied ? 'copied' : 'copy-failed' };
    }
  }

  if (deps.native && deps.platform === 'android') {
    try {
      deps.openExternalUrl(androidChromeUrl);
      return { method: 'android-chrome' };
    } catch {
      const copied = await deps.copyUrl(url);
      return { method: copied ? 'copied' : 'copy-failed' };
    }
  }

  if (deps.native && deps.platform === 'ios') {
    try {
      deps.openWindow(iosSafariUrl, '_blank');
      return { method: 'ios-safari' };
    } catch {
      const copied = await deps.copyUrl(url);
      return { method: copied ? 'copied' : 'copy-failed' };
    }
  }

  try {
    deps.openWindow(url, '_blank');
    return { method: 'window-open' };
  } catch {
    const copied = await deps.copyUrl(url);
    return { method: copied ? 'copied' : 'copy-failed' };
  }
}

export async function openPasskeysExternally(): Promise<OpenPasskeysResult> {
  return openPasskeysExternallyWithDeps({
    native: Capacitor.isNativePlatform(),
    platform: Capacitor.getPlatform(),
    browserPlugin: getNativeBrowserPlugin(),
    openExternalUrl: launchSameWindowUrl,
    openWindow: (url, target) => window.open(url, target),
    copyUrl: copyPasskeysUrl,
  });
}
