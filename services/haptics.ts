import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

function isNativeHapticsAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Haptics');
  } catch {
    return false;
  }
}

/** Subtle tap feedback on supported native builds; no-ops elsewhere. */
export function triggerLightHaptic(): void {
  if (!isNativeHapticsAvailable()) return;
  Haptics.impact({ style: ImpactStyle.Light }).catch(() => { });
}

/** Success feedback (e.g. completing a reading or saving a bookmark); no-ops elsewhere. */
export function triggerSuccessHaptic(): void {
  if (!isNativeHapticsAvailable()) return;
  Haptics.notification({ type: NotificationType.Success }).catch(() => { });
}
