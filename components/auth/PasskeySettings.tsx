import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { listPasskeys, deletePasskey, PasskeyCredential } from '../../services/api';
import { Capacitor } from '@capacitor/core';
import {
  PASSKEYS_URL,
  copyPasskeysUrl,
  hasNativeBrowserPlugin,
  openPasskeysExternally,
} from '../../utils/passkeyBrowser';

function deviceLabel(transports: string[] | null): string {
  const t = Array.isArray(transports) ? transports : [];
  if (t.includes('internal')) return 'This device or a synced passkey';
  if (t.includes('hybrid')) return 'Phone or tablet';
  if (t.includes('usb') || t.includes('nfc') || t.includes('ble')) return 'Security key';
  return 'Passkey';
}

function formatCreated(value: string | null): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

const PasskeySettings: React.FC<{ locationPath?: string }> = ({ locationPath }) => {
  const { passkeySupported, registerPasskey } = useAuth();
  const [passkeys, setPasskeys] = useState<PasskeyCredential[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [linkStatus, setLinkStatus] = useState<'copied' | 'copy-failed' | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setPasskeys(await listPasskeys());
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Could not load your passkeys.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const routeHash = (locationPath && locationPath.includes('#'))
    ? locationPath.slice(locationPath.indexOf('#'))
    : (typeof window !== 'undefined' ? window.location.hash : '');

  useEffect(() => {
    if (routeHash === '#passkeys' || window.location.hash === '#passkeys') {
      document.getElementById('passkeys')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [loading, routeHash, locationPath]);

  const handleAdd = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await registerPasskey();
      setMessage('Passkey added. You can use it to sign in on this device.');
      await load();
    } catch (err: any) {
      if (err?.name === 'InvalidStateError') {
        setError('This device already has a passkey for your account.');
      } else if (err?.name === 'NotAllowedError' || err?.message?.includes('cancel')) {
        setError('Passkey setup was cancelled.');
      } else {
        setError(err?.message || 'Could not add a passkey. Try again later.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (id: string) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await deletePasskey(id);
      setRemovingId(null);
      setMessage('Passkey removed.');
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not remove that passkey.');
    } finally {
      setBusy(false);
    }
  };

  const native = Capacitor.isNativePlatform();
  const platform = Capacitor.getPlatform();
  const isAndroidNative = native && platform === 'android';
  const isIOSNative = native && platform === 'ios';
  const hasBrowserPlugin = hasNativeBrowserPlugin();
  const androidCopyOnly = isAndroidNative && !hasBrowserPlugin;

  const openPasskeysInBrowser = async () => {
    const result = await openPasskeysExternally();
    if (result.method === 'copied' || result.method === 'copy-failed') {
      setLinkStatus(result.method);
    } else {
      setLinkStatus(null);
    }
  };

  const handleCopyPasskeysLink = async () => {
    const copied = await copyPasskeysUrl(PASSKEYS_URL);
    setLinkStatus(copied ? 'copied' : 'copy-failed');
  };

  return (
    <div id="passkeys" className="mt-10 pt-6 border-t border-gray-700">
      <h2 className="text-xl font-bold text-yellow-400 mb-2">Passkeys</h2>
      <p className="text-gray-400 mb-4">
        Sign in with Face ID, fingerprint, or your device PIN instead of a password.
        You can add a passkey for each device you use, and one device can keep passkeys for more than one account.
      </p>

      {error && <p className="text-red-400 mb-3" role="alert">{error}</p>}
      {message && <p className="text-green-400 mb-3">{message}</p>}

      {loading ? (
        <p className="text-gray-400 mb-4">Loading passkeys…</p>
      ) : passkeys.length === 0 ? (
        <p className="text-gray-400 mb-4">You don't have any passkeys yet.</p>
      ) : (
        <ul className="space-y-3 mb-4">
          {passkeys.map((pk, index) => (
            <li key={pk.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-gray-900/60 border border-gray-700 rounded-lg px-4 py-3">
              <div>
                <p className="text-white font-medium">Passkey {index + 1} · {deviceLabel(pk.transports)}</p>
                {formatCreated(pk.createdAt) && (
                  <p className="text-sm text-gray-400">Added {formatCreated(pk.createdAt)}</p>
                )}
              </div>
              {removingId === pk.id ? (
                <div className="flex items-center gap-3">
                  <span className="text-sm text-gray-300">Remove this passkey?</span>
                  <button
                    type="button"
                    onClick={() => handleRemove(pk.id)}
                    disabled={busy}
                    className="bg-red-600 hover:bg-red-700 text-white text-sm font-bold py-1.5 px-3 rounded-lg disabled:opacity-60"
                  >
                    Remove
                  </button>
                  <button
                    type="button"
                    onClick={() => setRemovingId(null)}
                    disabled={busy}
                    className="text-sm text-gray-400 hover:text-white"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => { setRemovingId(pk.id); setError(null); setMessage(null); }}
                  disabled={busy}
                  className="self-start sm:self-auto text-sm text-red-400 hover:text-red-300 disabled:opacity-60"
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {passkeySupported ? (
        <button
          type="button"
          onClick={handleAdd}
          disabled={busy || loading}
          className="bg-yellow-500 hover:bg-yellow-400 text-gray-900 font-bold py-2 px-4 rounded-lg disabled:opacity-60"
        >
          {busy ? 'Waiting for passkey…' : passkeys.length > 0 ? 'Add Passkey' : 'Set up Passkey'}
        </button>
      ) : (
        <div className="bg-gray-900/60 border border-gray-700 rounded-lg px-4 py-3 space-y-3">
          <p className="text-gray-300">
            {native
              ? isAndroidNative
                ? androidCopyOnly
                  ? 'Passkeys are not enabled in this version of the Selah Android app yet. Update the app once available, or copy this link and open it in Chrome to set up a passkey.'
                  : 'Passkeys are not enabled in this version of the Selah Android app yet. Update the app once available, or open Selah in Chrome to set up a passkey.'
                : isIOSNative
                  ? 'Passkeys are not available in this version of the Selah iOS app. Update the app, or open Selah in Safari to set up a passkey.'
                  : 'Passkeys are not available in this version of the app. Update the app, or open Selah in your browser to set up a passkey.'
              : 'This browser does not support passkeys. Try a current version of Safari, Chrome, or Edge, or use the Selah app.'}
          </p>
          {native && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={openPasskeysInBrowser}
                className="selah-btn-secondary bg-gray-800 hover:bg-gray-700 border border-gray-600 text-yellow-400 font-semibold py-2 px-4 rounded-lg text-sm transition-colors"
              >
                {androidCopyOnly
                  ? linkStatus === 'copied' ? 'Link Copied' : 'Copy Link for Chrome'
                  : isAndroidNative
                    ? 'Open in Chrome'
                    : isIOSNative
                      ? 'Open in Safari'
                      : 'Open in Browser'}
              </button>
              {!androidCopyOnly && (
                <button
                  type="button"
                  onClick={handleCopyPasskeysLink}
                  className="text-sm text-gray-400 hover:text-yellow-400 px-2 py-2 transition-colors"
                >
                  {linkStatus === 'copied' ? 'Link copied' : 'Copy link'}
                </button>
              )}
            </div>
          )}
          {native && linkStatus && (
            <div className="space-y-1.5" aria-live="polite">
              <p className={`text-sm ${linkStatus === 'copied' ? 'text-green-400' : 'text-gray-300'}`}>
                {linkStatus === 'copied'
                  ? `Link copied. Open ${isAndroidNative ? 'Chrome' : isIOSNative ? 'Safari' : 'your browser'} and paste it to set up a passkey.`
                  : `Copy the link below and open it in ${isAndroidNative ? 'Chrome' : isIOSNative ? 'Safari' : 'your browser'} to set up a passkey.`}
              </p>
              <input
                type="text"
                readOnly
                value={PASSKEYS_URL}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="Passkeys setup URL"
                className="w-full bg-gray-950 border border-gray-700 rounded-md px-3 py-1.5 text-xs text-gray-200 font-mono select-all"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default PasskeySettings;
