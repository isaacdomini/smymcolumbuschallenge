import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';

export function isNativeBrowserAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Browser');
  } catch {
    return false;
  }
}

/**
 * Opens an external http(s) URL via @capacitor/browser on native builds that
 * include it, falling back to window.open for web and older native builds.
 */
export async function openExternalUrl(url: string): Promise<void> {
  if (!url) return;
  const isHttp = /^https?:\/\//i.test(url);
  if (isHttp && isNativeBrowserAvailable()) {
    try {
      await Browser.open({ url });
      return;
    } catch {
      // Fall through to window.open if the native browser plugin fails.
    }
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}
