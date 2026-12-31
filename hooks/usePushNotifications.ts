import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from './useAuth';
import { Capacitor } from '@capacitor/core';
import { PushNotifications, Token, PushNotificationSchema, ActionPerformed } from '@capacitor/push-notifications';
import { apiFetch } from '../services/api';
import { getDeviceId, rememberPushTarget, getPushAuthHeaders, enqueueDeviceWrite, getPushSessionEpoch } from './pushDevice';
import { storage } from '../utils/storage';
import { getStoredLocalRemindersFlag, getStoredLocalRemindersUntil, refreshLocalReadingReminders } from '../services/localReadingReminders';
import { resolveNotificationPath } from '../utils/notificationRoutes';

const VITE_API_URL = import.meta.env.VITE_API_URL || '/api';

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, '+')
    .replace(/_/g, '/');

  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/** POST a subscription/token. Sends the login token when present so the server can bind it to the user; otherwise registers as a guest via deviceId. */
async function postSubscription(payload: Record<string, unknown>, userId: string | null) {
    const epoch = getPushSessionEpoch();
    let tokenAtStart: string | null = null;
    try { tokenAtStart = await storage.get('token'); } catch { }
    return enqueueDeviceWrite(async () => {
        let tokenNow: string | null = null;
        try { tokenNow = await storage.get('token'); } catch { }
        // A logout or a different login happened before this write ran.
        if (epoch !== getPushSessionEpoch() || tokenNow !== tokenAtStart) {
            return new Response(JSON.stringify({ message: 'Skipped stale subscription update' }), { status: 409 });
        }
        const deviceId = await getDeviceId();
        const headers = await getPushAuthHeaders();
        // Re-check after reading headers, still before the request goes out.
        let tokenBeforeSend: string | null = null;
        try { tokenBeforeSend = await storage.get('token'); } catch { }
        if (epoch !== getPushSessionEpoch() || tokenBeforeSend !== tokenAtStart) {
            return new Response(JSON.stringify({ message: 'Skipped stale subscription update' }), { status: 409 });
        }
        // Native builds that schedule local reading reminders tell the server, so it doesn't also push them.
        const handlesLocalReminders = await getStoredLocalRemindersFlag();
        // Coverage end of the local schedule, so re-registering the token doesn't extend server suppression.
        const localRemindersUntil = handlesLocalReminders === true ? await getStoredLocalRemindersUntil() : null;
        return apiFetch(`${VITE_API_URL}/subscribe`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                ...payload,
                deviceId,
                ...(userId && tokenAtStart ? { userId } : {}),
                ...(typeof handlesLocalReminders === 'boolean' ? { handlesLocalReminders } : {}),
                ...(localRemindersUntil ? { localRemindersUntil } : {}),
            })
        });
    });
}


// Native push listeners are shared by every usePushNotifications() instance (Header, AuthModal, ...).
// They are registered once and never removed on unmount, so closing one component can't
// break another component's token refresh or notification-tap handling.
type NativeTokenHandler = (token: string) => void;
type NativePushNavigate = (path: string) => void;
const nativeTokenHandlers = new Set<NativeTokenHandler>();
let nativeListenersPromise: Promise<unknown> | null = null;
let nativePushNavigate: NativePushNavigate | null = null;
let pendingNativePushPath: string | null = null;

function ensureNativePushListeners(): Promise<unknown> {
    if (!nativeListenersPromise) {
        nativeListenersPromise = Promise.all([
            PushNotifications.addListener('registration', (token: Token) => {
                console.log('Native push registration success, token:', token.value);
                nativeTokenHandlers.forEach(handler => handler(token.value));
            }),
            PushNotifications.addListener('registrationError', (err: any) => {
                console.error('Native push registration error:', err);
            }),
            PushNotifications.addListener('pushNotificationReceived', (notification: PushNotificationSchema) => {
                console.log('Native push received:', notification);
                // You could show an in-app toast here
            }),
            PushNotifications.addListener('pushNotificationActionPerformed', (notification: ActionPerformed) => {
                console.log('Native push action performed:', notification);
                if (notification.actionId === 'dismiss') return;
                const path = resolveNotificationPath({
                    data: notification.notification?.data,
                    title: notification.notification?.title,
                    fallback: '/',
                    allowedOrigin: window.location.origin,
                });
                if (!path) return;
                if (nativePushNavigate) {
                    nativePushNavigate(path);
                } else {
                    pendingNativePushPath = path;
                }
            }),
        ]).catch(err => {
            nativeListenersPromise = null;
            throw err;
        });
    }
    return nativeListenersPromise;
}

/**
 * Attach native push tap handling immediately on app launch (without waiting for
 * permission prompts) and route notification taps through the app's navigator.
 */
export function registerNativePushTapHandler(navigate: NativePushNavigate): Promise<void> {
    nativePushNavigate = navigate;
    if (pendingNativePushPath) {
        const path = pendingNativePushPath;
        pendingNativePushPath = null;
        navigate(path);
    }
    if (!Capacitor.isNativePlatform()) return Promise.resolve();
    return ensureNativePushListeners().then(() => undefined).catch((err) => {
        console.error('Failed to register native push tap handler:', err);
    });
}

export const usePushNotifications = () => {
    const { user } = useAuth();
    const userId = user?.id ?? null;
    const userIdRef = useRef<string | null>(userId);
    userIdRef.current = userId;

    const [isSupported, setIsSupported] = useState(false);
    const [isSubscribed, setIsSubscribed] = useState(false);
    const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | 'granted' | 'denied' | 'prompt'>('denied');
    const lastNativeToken = useRef<string | null>(null);

    const saveNativeToken = useCallback(async (token: string) => {
        lastNativeToken.current = token;
        await rememberPushTarget({ token });
        try {
            const res = await postSubscription({ token, platform: Capacitor.getPlatform() }, userIdRef.current);
            const data = await res.json();
            if (res.ok && (data.message === 'Subscription already exists' || data.message === 'Native subscription saved successfully')) {
                setIsSubscribed(true);
            }
        } catch (err) {
            console.error('Failed to save native token:', err);
        }
    }, []);

    const registerNativePush = useCallback(async () => {
        try {
            let permStatus = await PushNotifications.checkPermissions();

            if (permStatus.receive === 'prompt' || permStatus.receive === 'prompt-with-rationale') {
                permStatus = await PushNotifications.requestPermissions();
            }

            if (permStatus.receive !== 'granted') {
                console.warn('Native push permission not granted.');
                setNotificationPermission('denied');
                return;
            }

            setNotificationPermission('granted');

            await ensureNativePushListeners();

            // Register with APNs/FCM
            await PushNotifications.register();

            // On iOS, check for existing token (may not fire 'registration' event if already registered)
            if (Capacitor.getPlatform() === 'ios') {
                const result = await PushNotifications.getDeliveredNotifications();
                console.log('Delivered notifications:', result);
            }

        } catch (error) {
            console.error('Error setting up native push:', error);
        }
    }, [saveNativeToken]);

    const syncWebSubscription = useCallback(async (subscription: PushSubscription) => {
        await rememberPushTarget({ endpoint: subscription.endpoint });
        const res = await postSubscription({ subscription: subscription.toJSON(), platform: 'web' }, userIdRef.current);
        if (!res.ok) throw new Error('Failed to save subscription');
        setIsSubscribed(true);
    }, []);

    // --- Web Push Registration ---
    const registerWebPush = useCallback(async () => {
        try {
            if ('serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined') {
                setIsSupported(true);
                const swRegistration = await navigator.serviceWorker.register('/service-worker.js');
                console.log('Service Worker registered for web push.');
                setNotificationPermission(Notification.permission);

                const existingSubscription = await swRegistration.pushManager.getSubscription();
                if (existingSubscription) {
                    console.log('Already subscribed to web push, syncing subscription with server.');
                    try {
                        await syncWebSubscription(existingSubscription);
                    } catch (err) {
                        console.error('Failed to sync existing web push subscription:', err);
                        setIsSubscribed(true);
                    }
                }
            } else {
                 console.warn('Web push notifications are not supported in this browser.');
                 setIsSupported(false);
            }
        } catch (error) {
            console.error('Service Worker registration failed:', error);
        }
    }, [syncWebSubscription]);

    // --- Main Effect: runs on launch for everyone (guests included) and again when login state changes ---
    useEffect(() => {
        if (Capacitor.isNativePlatform()) {
            console.log('Native platform detected, registering for native push...');
            setIsSupported(true); // Native push is supported
            if (lastNativeToken.current) {
                // Already registered this session (e.g. user just logged in/out): re-post to claim or release the row.
                saveNativeToken(lastNativeToken.current);
            } else {
                registerNativePush();
            }
        } else {
            console.log('Web platform detected, registering for web push...');
            registerWebPush();
        }
    }, [userId, registerNativePush, registerWebPush, saveNativeToken]);

    // Rebuild local reading reminders on launch, whenever the login state changes, and once
    // the notification permission prompt has been answered (granting it doesn't change userId).
    useEffect(() => {
        refreshLocalReadingReminders().catch(() => { });
    }, [userId, notificationPermission]);

    // Keep this instance's token saver registered with the shared native listeners.
    useEffect(() => {
        if (!Capacitor.isNativePlatform()) return;
        const handler = (token: string) => { saveNativeToken(token); };
        nativeTokenHandlers.add(handler);
        return () => {
            nativeTokenHandlers.delete(handler);
        };
    }, [saveNativeToken]);


    const subscribeToPush = useCallback(async () => {
        if (!isSupported) {
             console.warn('Cannot subscribe: push not supported.');
             return;
        }

        // Native subscription is handled by the `registerNativePush` flow on launch.
        if (Capacitor.isNativePlatform()) {
            console.log("Native push registration is initiated on app launch.");
            await registerNativePush();
            return;
        }

        // --- Web Push Subscription Logic (from button click) ---
        try {
            const permission = await Notification.requestPermission();
            setNotificationPermission(permission);
            if (permission !== 'granted') {
                 console.warn('Notification permission denied.');
                 return;
            }
            console.log('Notification permission granted.');

            const swRegistration = await navigator.serviceWorker.ready;

            let subscription = await swRegistration.pushManager.getSubscription();
            if (!subscription) {
                const response = await apiFetch(`${VITE_API_URL}/vapid-public-key`);
                if (!response.ok) throw new Error('Failed to fetch VAPID key');
                const { publicKey } = await response.json();

                subscription = await swRegistration.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: urlBase64ToUint8Array(publicKey)
                });
            }

            await syncWebSubscription(subscription);
        } catch (error) {
            console.error('Failed to subscribe to web push:', error);
        }
    }, [isSupported, registerNativePush, syncWebSubscription]);

    return {
        isSupported,
        isSubscribed,
        notificationPermission,
        subscribeToPush
    };
};
