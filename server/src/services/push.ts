import * as webpush from 'web-push';
import pool from '../db/pool.js';
import dotenv from 'dotenv';
import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import apn from 'apn';

dotenv.config();

// --- Web Push (VAPID) Setup ---
let vapidKeys = {
    publicKey: process.env.VAPID_PUBLIC_KEY || '',
    privateKey: process.env.VAPID_PRIVATE_KEY || ''
};

// If keys are missing in dev, generate them temporarily. 
// WARNING: In production, these MUST be persistent in environment variables, 
// otherwise users will need to re-subscribe every time the server restarts.
if (!vapidKeys.publicKey || !vapidKeys.privateKey) {
    console.warn("⚠️ VAPID keys not found in environment. Generating temporary keys. Push subscriptions will be invalidated on server restart.");
    vapidKeys = webpush.generateVAPIDKeys();
    console.log("Temporary VAPID Public Key:", vapidKeys.publicKey);
    console.log("Temporary VAPID Private Key:", vapidKeys.privateKey);
}

webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || 'mailto:admin@example.com',
    vapidKeys.publicKey,
    vapidKeys.privateKey
);
export const getVapidPublicKey = () => vapidKeys.publicKey;

// --- Firebase (FCM) Setup ---
let firebaseApp: App | null = null;
function initializeFirebase() {
    if (getApps().length > 0) {
        firebaseApp = getApps()[0];
        return;
    }
    const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
    if (serviceAccountPath) {
        try {
            firebaseApp = initializeApp({
                credential: cert(serviceAccountPath),
            });
            console.log('Firebase Admin SDK initialized successfully.');
        } catch (e: any) {
            console.error('Failed to initialize Firebase Admin SDK:', e.message);
        }
    } else {
        console.warn('FIREBASE_SERVICE_ACCOUNT_PATH not set. Android push notifications will not work.');
    }
}
initializeFirebase(); // Initialize on server start

// --- Apple (APNs) Setup ---
let apnProvider: apn.Provider | null = null;
function initializeAPN() {
    const options = {
        token: {
            key: process.env.APNS_KEY_PATH || '',
            keyId: process.env.APNS_KEY_ID || '',
            teamId: process.env.APNS_TEAM_ID || '',
        },
        // Uses production APNs gateway when NODE_ENV=production (App Store/TestFlight builds),
        // and sandbox/development gateway otherwise (Xcode debug builds).
        production: process.env.NODE_ENV === 'production',
    };

    if (options.token.key && options.token.keyId && options.token.teamId) {
        apnProvider = new apn.Provider(options);
        console.log(`APN Provider initialized (${process.env.NODE_ENV === 'production' ? 'Production' : 'Sandbox/Development'} Mode).`);
    } else {
        console.warn('APNS environment variables not set. iOS push notifications will not work.');
    }
}
initializeAPN(); // Initialize on server start

// --- Database Subscription Management ---
export const saveSubscription = async (
    userId: string | null,
    subscriptionOrToken: any,
    platform: string,
    deviceId: string | null = null,
    handlesLocalReminders: boolean | null = null,
    localRemindersUntil: Date | null = null
) => {
    // Only a newly built local schedule moves the coverage end. Token re-registrations and failed
    // rebuilds that keep the previous schedule leave it alone. Giving up local reminders clears it.
    const updateUntil = handlesLocalReminders === false || localRemindersUntil !== null;
    const untilValue = handlesLocalReminders === false ? null : localRemindersUntil;
    if (platform === 'web') {
        // Handle Web Push subscription
        const subscription = subscriptionOrToken;
        await pool.query(
            `INSERT INTO push_subscriptions (user_id, endpoint, keys, platform, device_id, handles_local_reminders, local_reminders_until, updated_at)
             VALUES ($1, $2, $3, 'web', $4, COALESCE($5::boolean, false), $7::timestamptz, CURRENT_TIMESTAMP)
             ON CONFLICT (endpoint) DO UPDATE SET
               user_id = EXCLUDED.user_id,
               keys = EXCLUDED.keys,
               platform = 'web',
               device_id = COALESCE(EXCLUDED.device_id, push_subscriptions.device_id),
               handles_local_reminders = COALESCE($5::boolean, push_subscriptions.handles_local_reminders),
               local_reminders_until = CASE WHEN $6::boolean THEN $7::timestamptz ELSE push_subscriptions.local_reminders_until END,
               updated_at = CURRENT_TIMESTAMP`,
            [userId, subscription.endpoint, JSON.stringify(subscription.keys), deviceId, handlesLocalReminders, updateUntil, untilValue]
        );
    } else {
        // Handle Native Push token (ios or android)
        const token = subscriptionOrToken;
        await pool.query(
            `INSERT INTO push_subscriptions (user_id, device_token, platform, device_id, handles_local_reminders, local_reminders_until, updated_at)
             VALUES ($1, $2, $3, $4, COALESCE($5::boolean, false), $7::timestamptz, CURRENT_TIMESTAMP)
             ON CONFLICT (device_token) DO UPDATE SET
               user_id = EXCLUDED.user_id,
               platform = EXCLUDED.platform,
               device_id = COALESCE(EXCLUDED.device_id, push_subscriptions.device_id),
               handles_local_reminders = COALESCE($5::boolean, push_subscriptions.handles_local_reminders),
               local_reminders_until = CASE WHEN $6::boolean THEN $7::timestamptz ELSE push_subscriptions.local_reminders_until END,
               updated_at = CURRENT_TIMESTAMP`,
            [userId, token, platform, deviceId, handlesLocalReminders, updateUntil, untilValue]
        );
    }
};

/**
 * Turn a device's subscription back into a guest subscription (user_id = NULL).
 * Matches on the native token, the web endpoint, or the device id.
 */
export const detachSubscription = async (target: { token?: string | null; endpoint?: string | null; deviceId?: string | null }): Promise<number> => {
    const clauses: string[] = [];
    const params: string[] = [];
    if (target.token) { params.push(target.token); clauses.push(`device_token = $${params.length}`); }
    if (target.endpoint) { params.push(target.endpoint); clauses.push(`endpoint = $${params.length}`); }
    if (target.deviceId) { params.push(target.deviceId); clauses.push(`device_id = $${params.length}`); }
    if (clauses.length === 0) return 0;
    const result = await pool.query(
        `UPDATE push_subscriptions SET user_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE ${clauses.join(' OR ')}`,
        params
    );
    return result.rowCount ?? 0;
};

const logNotification = async (userId: string | null, type: string, recipient: string, content: any, status: string, error?: string) => {
    try {
        await pool.query(
            'INSERT INTO notification_logs (user_id, type, recipient, content, status, error) VALUES ($1, $2, $3, $4, $5, $6)',
            [userId, type, recipient, JSON.stringify(content), status, error]
        );
    } catch (err) {
        console.error('Failed to log notification:', err);
    }
};

// --- Helper Functions for Sending ---

export interface PushPayload {
    title: string;
    body: string;
    url?: string;
    type?: string;
}

const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;

/** Keep push navigation targets to safe internal paths. */
export function sanitizePushUrl(raw: unknown): string {
    if (typeof raw !== 'string') return '/';
    const trimmed = raw.trim();
    if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\') || CONTROL_CHARS_RE.test(trimmed)) {
        return '/';
    }
    try {
        const parsed = new URL(trimmed, 'https://selah.invalid');
        if (parsed.origin !== 'https://selah.invalid' || !parsed.pathname.startsWith('/') || parsed.pathname.startsWith('//')) {
            return '/';
        }
        return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
        return '/';
    }
}

/** Flat string data dictionary shared across FCM, APNs, and web push payloads. */
export function buildPushData(payload: Pick<PushPayload, 'url' | 'type'>): Record<string, string> {
    const data: Record<string, string> = {
        url: sanitizePushUrl(payload.url),
    };
    if (typeof payload.type === 'string' && payload.type.trim()) {
        data.type = payload.type.trim();
    }
    return data;
}

/**
 * APNs custom payload. Sets keys at the top level of userInfo (where Capacitor iOS
 * reads notification.data.*) and keeps the nested `data` object for older clients.
 */
export function buildApnsPayload(payload: Pick<PushPayload, 'url' | 'type'>): Record<string, any> {
    const data = buildPushData(payload);
    return { ...data, data };
}

/** Outcome of a push send. retryableFailures are transient errors worth retrying; permanentFailures are dead tokens or unsendable rows. */
export interface PushDeliveryResult {
    targeted: number;
    delivered: number;
    retryableFailures: number;
    permanentFailures: number;
}

const emptyDelivery = (): PushDeliveryResult => ({ targeted: 0, delivered: 0, retryableFailures: 0, permanentFailures: 0 });

const addDelivery = (a: PushDeliveryResult, b: PushDeliveryResult): PushDeliveryResult => ({
    targeted: a.targeted + b.targeted,
    delivered: a.delivered + b.delivered,
    retryableFailures: a.retryableFailures + b.retryableFailures,
    permanentFailures: a.permanentFailures + b.permanentFailures,
});


export interface PushSubscriptionRow {
    id: number;
    user_id: string | null;
    endpoint: string | null;
    keys: any;
    device_token: string | null;
    platform: string | null;
    device_id?: string | null;
}

/** Legacy web rows can have platform NULL; treat any row with an endpoint and no platform as web. */
export const isWebSubscription = (s: PushSubscriptionRow) => (s.platform === 'web' || !s.platform) && !!s.endpoint;

/** One entry per subscription row, and no duplicate sends to the same token/endpoint. */
export const dedupeSubscriptions = (rows: PushSubscriptionRow[]): PushSubscriptionRow[] => {
    const seenIds = new Set<number>();
    const seenTargets = new Set<string>();
    const out: PushSubscriptionRow[] = [];
    for (const row of rows) {
        if (seenIds.has(row.id)) continue;
        const target = row.device_token ? `t:${row.device_token}` : row.endpoint ? `e:${row.endpoint}` : `id:${row.id}`;
        if (seenTargets.has(target)) continue;
        seenIds.add(row.id);
        seenTargets.add(target);
        out.push(row);
    }
    return out;
};

export type PushAudience = 'all' | 'users' | 'guests' | 'groups';

/** Build the subscription query for an audience. 'groups' restricts to the given user ids. */
export const buildAudienceQuery = (audience: PushAudience, userIds: string[] | null = null): { query: string; params: any[] } => {
    switch (audience) {
        case 'users':
            return { query: 'SELECT * FROM push_subscriptions WHERE user_id IS NOT NULL ORDER BY id', params: [] };
        case 'guests':
            return { query: 'SELECT * FROM push_subscriptions WHERE user_id IS NULL ORDER BY id', params: [] };
        case 'groups':
            return { query: 'SELECT * FROM push_subscriptions WHERE user_id = ANY($1) ORDER BY id', params: [userIds ?? []] };
        case 'all':
        default:
            return { query: 'SELECT * FROM push_subscriptions ORDER BY id', params: [] };
    }
};

async function dispatchToSubscriptions(rows: PushSubscriptionRow[], payload: PushPayload): Promise<PushDeliveryResult> {
    const subscriptions = dedupeSubscriptions(rows);
    const webSubscriptions = subscriptions.filter(isWebSubscription);
    const androidTokens = subscriptions.filter(s => s.platform === 'android' && s.device_token).map(s => s.device_token as string);
    const iosTokens = subscriptions.filter(s => s.platform === 'ios' && s.device_token).map(s => s.device_token as string);

    const pushPromises: Promise<PushDeliveryResult>[] = [];
    if (webSubscriptions.length > 0) pushPromises.push(sendWebPush(webSubscriptions, payload));
    if (androidTokens.length > 0) pushPromises.push(sendFirebasePush(androidTokens, payload));
    if (iosTokens.length > 0) pushPromises.push(sendApplePush(iosTokens, payload));
    const outcomes = await Promise.all(pushPromises);
    const total = outcomes.reduce(addDelivery, emptyDelivery());
    // Rows that match no platform (e.g. native row without a token) can never be delivered.
    const unsendable = subscriptions.length - webSubscriptions.length - androidTokens.length - iosTokens.length;
    total.targeted = subscriptions.length;
    total.permanentFailures += Math.max(0, unsendable);
    return total;
}

/** Send to every subscription matching the audience. Returns the number of devices targeted. */
export const sendPushToAudience = async (audience: PushAudience, payload: PushPayload, userIds: string[] | null = null): Promise<number> => {
    return (await sendPushToAudienceWithResult(audience, payload, userIds)).targeted;
};

/** Same as sendPushToAudience but reports how many deliveries succeeded or failed. Throws if subscriptions can't be loaded. */
export const sendPushToAudienceWithResult = async (audience: PushAudience, payload: PushPayload, userIds: string[] | null = null): Promise<PushDeliveryResult> => {
    const { query, params } = buildAudienceQuery(audience, userIds);
    const result = await pool.query(query, params);
    if (result.rows.length === 0) return emptyDelivery();
    console.log(`Sending push notification to ${result.rows.length} devices (audience: ${audience})`);
    return dispatchToSubscriptions(result.rows, payload);
};


async function sendWebPush(subscriptions: any[], payload: PushPayload): Promise<PushDeliveryResult> {
    const outcome = emptyDelivery();
    outcome.targeted = subscriptions.length;
    const data = buildPushData(payload);
    const webPayload = {
        ...payload,
        url: data.url,
        ...(data.type ? { type: data.type } : {}),
    };
    const webPushPromises = subscriptions.map(async (sub) => {
        const pushSubscription = { endpoint: sub.endpoint, keys: sub.keys };
        try {
            await webpush.sendNotification(pushSubscription, JSON.stringify(webPayload));
            await logNotification(sub.user_id, 'push_web', sub.endpoint, payload, 'sent');
            outcome.delivered++;
        } catch (error: any) {
            if (error.statusCode === 410 || error.statusCode === 404) {
                console.log(`Web subscription expired for ${sub.user_id}, deleting...`);
                await pool.query('DELETE FROM push_subscriptions WHERE id = $1', [sub.id]);
                await logNotification(sub.user_id, 'push_web', sub.endpoint, payload, 'failed', 'Subscription expired/not found');
                outcome.permanentFailures++;
            } else {
                console.error(`Error sending web push to user ${sub.user_id}:`, error.body);
                await logNotification(sub.user_id, 'push_web', sub.endpoint, payload, 'failed', error.body || error.message);
                outcome.retryableFailures++;
            }
        }
    });
    await Promise.all(webPushPromises);
    return outcome;
}

async function sendFirebasePush(tokens: string[], payload: PushPayload): Promise<PushDeliveryResult> {
    const outcome = emptyDelivery();
    outcome.targeted = tokens.length;
    if (!firebaseApp) {
        console.warn('Firebase Admin SDK not initialized. Skipping Android push.');
        outcome.retryableFailures = tokens.length;
        return outcome;
    }

    const message = {
        notification: {
            title: payload.title,
            body: payload.body,
        },
        data: buildPushData(payload),
        tokens: tokens,
    };

    try {
        const response = await getMessaging(firebaseApp).sendEachForMulticast(message);
        outcome.delivered = response.successCount;
        if (response.failureCount > 0) {
            const tokensToDelete: string[] = [];
            // Sequential logging to avoid saturating the DB connection pool
            for (let idx = 0; idx < response.responses.length; idx++) {
                const resp = response.responses[idx];
                if (!resp.success) {
                    const errorCode = resp.error?.code;
                    // Check for errors indicating an invalid or unregistered token
                    if (errorCode === 'messaging/registration-token-not-registered' ||
                        errorCode === 'messaging/invalid-registration-token' ||
                        errorCode === 'messaging/mismatched-credential') {
                        console.log(`Invalid FCM token ${tokens[idx]}, scheduling for deletion.`);
                        tokensToDelete.push(tokens[idx]);
                        outcome.permanentFailures++;
                    } else {
                        outcome.retryableFailures++;
                        console.error(`Failed to send FCM to token ${tokens[idx]}:`, resp.error);
                        await logNotification(null, 'push_android', tokens[idx], payload, 'failed', resp.error?.message);
                    }
                } else {
                    await logNotification(null, 'push_android', tokens[idx], payload, 'sent');
                }
            }

            if (tokensToDelete.length > 0) {
                try {
                    await pool.query('DELETE FROM push_subscriptions WHERE device_token = ANY($1::text[]) AND platform = $2', [tokensToDelete, 'android']);
                } catch (cleanupError) {
                    console.error('Failed to delete invalid FCM tokens:', cleanupError);
                }
            }
        }
    } catch (error) {
        console.error('Error sending FCM notifications:', error);
        const accounted = outcome.delivered + outcome.permanentFailures + outcome.retryableFailures;
        outcome.retryableFailures += Math.max(0, tokens.length - accounted);
    }
    return outcome;
}

async function sendApplePush(tokens: string[], payload: PushPayload): Promise<PushDeliveryResult> {
    const outcome = emptyDelivery();
    outcome.targeted = tokens.length;
    if (!apnProvider) {
        console.warn('APN Provider not initialized. Skipping iOS push.');
        outcome.retryableFailures = tokens.length;
        return outcome;
    }
    const bundleId = process.env.APNS_BUNDLE_ID;
    if (!bundleId) {
        console.warn('APNS_BUNDLE_ID not set. Skipping iOS push.');
        outcome.retryableFailures = tokens.length;
        return outcome;
    }

    const notification = new apn.Notification();
    notification.expiry = Math.floor(Date.now() / 1000) + 3600; // 1 hour
    notification.badge = 1;
    notification.sound = 'ping.aiff';
    notification.alert = {
        title: payload.title,
        body: payload.body,
    };
    notification.payload = buildApnsPayload(payload);
    notification.topic = bundleId; // Your app's bundle ID

    try {
        const response = await apnProvider.send(notification, tokens);

        // Sequential logging to avoid saturating the DB connection pool
        for (const device of response.sent) {
            await logNotification(null, 'push_ios', device.device, payload, 'sent');
        }
        outcome.delivered = response.sent.length;

        if (response.failed.length > 0) {
            const tokensToDelete: string[] = [];
            for (const failure of response.failed) {
                const reason = failure.response?.reason || failure.error?.message || 'Unknown Reason';
                console.error(`APN Error: ${failure.status} ${reason} for token ${failure.device}`);
                await logNotification(null, 'push_ios', failure.device, payload, 'failed', `${failure.status} ${reason}`);

                // 'Unregistered' (410) means the user uninstalled the app
                // 'BadDeviceToken' (400) means the token is invalid for this environment
                if (failure.status === '410' || reason === 'Unregistered' || reason === 'BadDeviceToken') {
                    tokensToDelete.push(failure.device);
                    outcome.permanentFailures++;
                } else {
                    outcome.retryableFailures++;
                }
            }

            if (tokensToDelete.length > 0) {
                try {
                    await pool.query('DELETE FROM push_subscriptions WHERE device_token = ANY($1::text[]) AND platform = $2', [tokensToDelete, 'ios']);
                } catch (cleanupError) {
                    console.error('Failed to delete invalid APNs tokens:', cleanupError);
                }
            }
        }
    } catch (error) {
        console.error('Error sending APN notifications:', error);
        const accounted = outcome.delivered + outcome.permanentFailures + outcome.retryableFailures;
        outcome.retryableFailures += Math.max(0, tokens.length - accounted);
    }
    return outcome;
}


// --- Main Orchestration Function ---
export const sendPushNotification = async (userId: string, payload: PushPayload) => {
    try {
        await sendPushNotificationWithResult(userId, payload);
    } catch (error) {
        console.error(`Failed to fetch subscriptions for user ${userId}:`, error);
    }
};

/** Send to specific subscription rows and report delivery outcome. */
export const sendPushToSubscriptionRows = async (rows: PushSubscriptionRow[], payload: PushPayload): Promise<PushDeliveryResult> => {
    if (rows.length === 0) return emptyDelivery();
    return dispatchToSubscriptions(rows, payload);
};

/** Same as sendPushNotification but reports delivery outcome. Throws if subscriptions can't be loaded. */
export const sendPushNotificationWithResult = async (userId: string, payload: PushPayload): Promise<PushDeliveryResult> => {
    const result = await pool.query(
        'SELECT * FROM push_subscriptions WHERE user_id = $1 ORDER BY id',
        [userId]
    );

    if (result.rows.length === 0) return emptyDelivery();

    console.log(`Sending push notification to ${result.rows.length} devices for user ${userId}`);
    return dispatchToSubscriptions(result.rows, payload);
};

/** userIds === null sends to every subscription (logged-in users and guests). */
export const sendBatchPushNotification = async (userIds: string[] | null, payload: PushPayload) => {
    try {
        await sendPushToAudience(userIds ? 'groups' : 'all', payload, userIds);
    } catch (error) {
        console.error('Failed to send batch push notification:', error);
    }
};
