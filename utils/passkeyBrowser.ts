import { Capacitor } from '@capacitor/core';

export const PASSKEYS_URL = 'https://smymgame.tesarsoft.com/profile#passkeys';
export const IOS_SAFARI_PASSKEYS_URL = 'x-safari-https://smymgame.tesarsoft.com/profile#passkeys';

export type OpenPasskeysResult =
  | { method: 'browser-plugin' }
  | { method: 'ios-safari' }
  | { method: 'window-open' }
  | { method: 'copied' }
  | { method: 'copy-failed' };

interface BrowserPluginLike {
  open(options: { url: string }): Promise<void>;
}

let cachedBrowserPlugin: BrowserPluginLike | null = null;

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

export interface OpenPasskeysDeps {
  native: boolean;
  platform: string;
  browserPlugin: BrowserPluginLike | null;
  openWindow: (url: string, target: string) => unknown;
  copyUrl: (url: string) => Promise<boolean>;
}

/**
 * Opens the passkeys page outside the native WebView when supported.
 *
 * On Android builds without @capacitor/browser (including v2.1.0), neither
 * window.open() nor intent:// can escape Capacitor's Bridge.launchIntent()
 * for an allowNavigation host (and Bridge never calls Intent.parseUri), so
 * fall back to copying the URL instead of triggering ERR_UNKNOWN_URL_SCHEME
 * or a silent no-op.
 *
 * On iOS builds without @capacitor/browser, window.open(..., '_blank') with
 * x-safari-https:// triggers WKWebView's createWebViewWith handler, which
 * calls UIApplication.shared.open() and bypasses Universal Links.
 */
export async function openPasskeysExternallyWithDeps(
  deps: OpenPasskeysDeps,
  url: string = PASSKEYS_URL,
  iosSafariUrl: string = IOS_SAFARI_PASSKEYS_URL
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
    const copied = await deps.copyUrl(url);
    return { method: copied ? 'copied' : 'copy-failed' };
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
    openWindow: (url, target) => window.open(url, target),
    copyUrl: copyPasskeysUrl,
  });
}
