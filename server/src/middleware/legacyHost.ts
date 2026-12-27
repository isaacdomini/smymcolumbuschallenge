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
    <img class="icon" src="data:image/png;base64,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" alt="" />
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
