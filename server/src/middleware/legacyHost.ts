import { Request, Response, NextFunction } from 'express';

// Old address of the app. Requests for it get an upgrade page that sends people
// to the App Store / Google Play instead of the app itself.
export const IOS_STORE_URL = 'https://apps.apple.com/us/app/selah-daily-bible-challenges/id6755280478';
export const ANDROID_STORE_URL = 'https://play.google.com/store/apps/details?id=com.tesarsoft.smym.christiangames';

const DEFAULT_LEGACY_HOSTS = 'youth.columbuschurch.org';

// Hosts that must always serve the app normally, whatever LEGACY_HOSTS says.
const PROTECTED_HOSTS = ['smymgame.tesarsoft.com', 'smymverify.tesarsoft.com', 'localhost', '127.0.0.1', '::1', '[::1]'];

const NO_STORE = 'no-cache, no-store, must-revalidate';

function normalizeHost(host: string): string {
  let h = host.trim().toLowerCase();
  // Drop a trailing dot (FQDN form) and any port.
  h = h.replace(/\.$/, '');
  if (h.startsWith('[')) {
    const end = h.indexOf(']');
    return end === -1 ? h : h.slice(0, end + 1);
  }
  const colon = h.indexOf(':');
  if (colon !== -1 && h.indexOf(':', colon + 1) === -1) {
    h = h.slice(0, colon);
  }
  return h.replace(/\.$/, '');
}

function getLegacyHosts(): string[] {
  const raw = process.env.LEGACY_HOSTS ?? DEFAULT_LEGACY_HOSTS;
  return raw
    .split(',')
    .map(normalizeHost)
    .filter((h) => h.length > 0 && !PROTECTED_HOSTS.includes(h));
}

export function isLegacyHost(hostname: string | undefined): boolean {
  if (!hostname) return false;
  const host = normalizeHost(hostname);
  if (!host || PROTECTED_HOSTS.includes(host)) return false;
  if (host === 'smymgame.tesarsoft.com' || host.endsWith('.smymgame.tesarsoft.com')) return false;
  if (host.endsWith('.localhost')) return false;
  return getLegacyHosts().some((legacy) => host === legacy || host.endsWith('.' + legacy));
}

export const UNREGISTER_SERVICE_WORKER = `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map(k => caches.delete(k)));
    await self.registration.unregister();
    await self.clients.claim();
    const clients = await self.clients.matchAll({ type: 'window' });
    await Promise.all(clients.map(c => c.navigate(c.url)));
  })());
});
`;

export const UPGRADE_PAGE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <meta name="theme-color" content="#20272E" />
  <meta name="robots" content="noindex" />
  <title>Update Required - Selah — Daily Christian Challenges</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      min-height: 100dvh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: calc(24px + env(safe-area-inset-top)) 20px calc(24px + env(safe-area-inset-bottom));
      background: #20272E;
      color: #f3f4f6;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: #2B343D;
      border: 1px solid #3E4852;
      border-radius: 20px;
      padding: 32px 24px;
      text-align: center;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.35);
    }
    .icon {
      width: 72px;
      height: 72px;
      margin: 0 auto 20px;
      border-radius: 18px;
      background: #FFFCF5;
      object-fit: cover;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 38px;
      font-weight: 800;
    }
    .brand {
      margin: 0 0 6px;
      font-size: 14px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: #E9A24A;
      font-weight: 700;
    }
    h1 { margin: 0 0 14px; font-size: 26px; line-height: 1.2; color: #ffffff; }
    p { margin: 0 0 12px; font-size: 16px; line-height: 1.5; color: #D4CCC0; }
    .buttons { display: flex; flex-direction: column; gap: 12px; margin-top: 24px; }
    .btn {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      padding: 15px 18px;
      border-radius: 14px;
      font-size: 17px;
      font-weight: 700;
      text-decoration: none;
      border: 2px solid #646C74;
      background: #3E4852;
      color: #f9fafb;
      transition: transform 0.15s ease;
    }
    .btn:active { transform: scale(0.98); }
    .btn.primary { background: #E9A24A; border-color: #E9A24A; color: #20272E; }
    .btn svg { width: 22px; height: 22px; flex: none; fill: currentColor; }
    .hint { margin-top: 18px; font-size: 14px; color: #B3ABA0; }
    @media (min-width: 640px) {
      .card { padding: 40px 36px; }
      h1 { font-size: 30px; }
      body.desktop .buttons { flex-direction: row; }
      body.desktop .btn { flex: 1; font-size: 15px; padding: 15px 12px; }
    }
  </style>
</head>
<body>
  <main class="card">
    <img class="icon" src="/icons/apple-touch-icon.png" alt="" />
    <p class="brand">Selah — Daily Christian Challenges</p>
    <h1>This version is no longer supported</h1>
    <p>This version of Selah and this address have been retired. Please update to the latest version to keep playing.</p>
    <div class="buttons" id="buttons">
      <a class="btn" id="ios-btn" href="${IOS_STORE_URL}" target="_blank" rel="noopener noreferrer">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.37 12.78c-.03-2.6 2.12-3.85 2.22-3.91-1.21-1.77-3.09-2.01-3.76-2.04-1.6-.16-3.12.94-3.93.94-.81 0-2.06-.92-3.39-.89-1.74.03-3.35 1.01-4.25 2.57-1.81 3.14-.46 7.79 1.3 10.34.86 1.25 1.89 2.65 3.24 2.6 1.3-.05 1.79-.84 3.36-.84 1.57 0 2.01.84 3.39.81 1.4-.02 2.29-1.27 3.14-2.53.99-1.45 1.4-2.85 1.42-2.92-.03-.01-2.72-1.04-2.74-4.13zM13.8 5.2c.72-.87 1.2-2.08 1.07-3.28-1.03.04-2.28.69-3.02 1.55-.66.77-1.24 2-1.09 3.18 1.15.09 2.32-.58 3.04-1.45z"/></svg>
        <span id="ios-label">Download on the App Store</span>
      </a>
      <a class="btn" id="android-btn" href="${ANDROID_STORE_URL}" target="_blank" rel="noopener noreferrer">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.6 2.3c-.3.3-.5.8-.5 1.4v16.6c0 .6.2 1.1.5 1.4l.1.1 9.3-9.3v-.2L3.7 2.2l-.1.1zm12.5 12.5-3.1-3.1 3.1-3.1 3.7 2.1c1.1.6 1.1 1.6 0 2.2l-3.7 1.9zm-.6.6-3.3 1.9-7.3 4.1 9.1-9.1 1.5 3.1zm0-6.8-1.5 3.1-9.1-9.1 7.3 4.1 3.3 1.9z"/></svg>
        <span id="android-label">Get it on Google Play</span>
      </a>
    </div>
    <p class="hint" id="hint">Tap your store above to update Selah.</p>
  </main>
  <script>
    (function () {
      var IOS_URL = ${JSON.stringify(IOS_STORE_URL)};
      var ANDROID_URL = ${JSON.stringify(ANDROID_STORE_URL)};
      var ua = navigator.userAgent || '';
      var isIOS = /iPhone|iPad|iPod/i.test(ua) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      var isAndroid = !isIOS && /Android/i.test(ua);

      var buttons = document.getElementById('buttons');
      var iosBtn = document.getElementById('ios-btn');
      var androidBtn = document.getElementById('android-btn');
      var iosLabel = document.getElementById('ios-label');
      var androidLabel = document.getElementById('android-label');
      var hint = document.getElementById('hint');

      function redirect(url) {
        setTimeout(function () {
          try { window.location.replace(url); } catch (e) { window.location.href = url; }
        }, 1200);
      }

      if (isIOS) {
        iosBtn.className = 'btn primary';
        iosLabel.textContent = 'Update on the App Store';
        buttons.insertBefore(iosBtn, androidBtn);
        hint.textContent = 'Opening the App Store... If nothing happens, tap the button above.';
        redirect(IOS_URL);
      } else if (isAndroid) {
        androidBtn.className = 'btn primary';
        androidLabel.textContent = 'Update on Google Play';
        buttons.insertBefore(androidBtn, iosBtn);
        hint.textContent = 'Opening Google Play... If nothing happens, tap the button above.';
        redirect(ANDROID_URL);
      } else {
        document.body.className = 'desktop';
        iosBtn.className = 'btn primary';
        androidBtn.className = 'btn primary';
        hint.textContent = 'Get the latest version of Selah from your app store.';
      }
    })();
  </script>
</body>
</html>
`;

export function legacyHostMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (!isLegacyHost(req.hostname)) {
    next();
    return;
  }

  const path = req.path;

  // Keep Universal Links / Android App Links verification working on the old domain.
  if (path === '/.well-known' || path.startsWith('/.well-known/')) {
    next();
    return;
  }

  // Replace any cached service worker so installed PWAs drop their caches and reload.
  if (path === '/service-worker.js') {
    res.set({
      'Content-Type': 'application/javascript',
      'Cache-Control': NO_STORE,
      'Pragma': 'no-cache',
      'Expires': '0',
    });
    res.status(200).send(UNREGISTER_SERVICE_WORKER);
    return;
  }

  if (path === '/api' || path.startsWith('/api/')) {
    res.set('Cache-Control', 'no-store');
    res.status(426).json({
      error: 'App version deprecated. Please update Selah from the App Store or Google Play.',
      iosUrl: IOS_STORE_URL,
      androidUrl: ANDROID_STORE_URL,
    });
    return;
  }

  res.set({
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': NO_STORE,
    'Pragma': 'no-cache',
    'Expires': '0',
  });
  res.status(200).send(UPGRADE_PAGE_HTML);
}
