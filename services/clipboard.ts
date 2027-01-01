import { Capacitor } from '@capacitor/core';
import { Clipboard } from '@capacitor/clipboard';

export function isNativeClipboardAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Clipboard');
  } catch {
    return false;
  }
}

/**
 * Copies text using @capacitor/clipboard on native builds that include it,
 * falling back to navigator.clipboard and document.execCommand('copy').
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;

  if (isNativeClipboardAvailable()) {
    try {
      await Clipboard.write({ string: text });
      return true;
    } catch {
      // Fall through to web clipboard fallbacks.
    }
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback.
  }

  try {
    if (typeof document === 'undefined') return false;
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
