import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';

export interface ShareContentOptions {
  title?: string;
  text?: string;
  url: string;
  dialogTitle?: string;
}

export type ShareOutcome = 'shared' | 'cancelled' | 'unavailable';

export function isNativeShareAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Share');
  } catch {
    return false;
  }
}

export function isShareCancelledError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { name?: unknown; message?: unknown };
  if (record.name === 'AbortError') return true;
  if (typeof record.message === 'string') {
    return record.message.toLowerCase().includes('cancel');
  }
  return false;
}

/**
 * Shares a link via @capacitor/share on native builds that include it, falling
 * back to the Web Share API when available, or returning 'unavailable' so the
 * caller can copy the link instead.
 */
export async function shareContent(options: ShareContentOptions): Promise<ShareOutcome> {
  if (isNativeShareAvailable()) {
    try {
      await Share.share({
        title: options.title,
        text: options.text,
        url: options.url,
        dialogTitle: options.dialogTitle ?? options.title,
      });
      return 'shared';
    } catch (err) {
      if (isShareCancelledError(err)) return 'cancelled';
      return 'unavailable';
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: options.title,
        text: options.text,
        url: options.url,
      });
      return 'shared';
    } catch (err) {
      if (isShareCancelledError(err)) return 'cancelled';
      return 'unavailable';
    }
  }

  return 'unavailable';
}
