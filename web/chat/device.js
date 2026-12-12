// The staff app on a phone: installing it to the home screen, and phone notifications (web push).
// Everything here is optional: a browser that can't do it simply never shows the option.

let installEvent = null; // Android/Chrome: the browser's own install prompt, kept until the person asks for it
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; document.dispatchEvent(new Event('sc:device')); });
window.addEventListener('appinstalled', () => { installEvent = null; document.dispatchEvent(new Event('sc:device')); });

const ua = navigator.userAgent || '';
// iPads ask for the desktop site, so they say "Macintosh": only a Mac with a touch screen is one
export const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
export const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushCapable = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export function registerWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/chat/sw.js', { scope: '/chat/' }).catch(() => { /* no worker: the app still works */ });
}

/** What the install option should do here: 'prompt' (Android shows its own), 'ios' (show the Share → Add to Home Screen steps), or null. */
export function installKind() {
  if (installed()) return null;
  if (installEvent) return 'prompt';
  if (isIOS) return 'ios';
  return null;
}
export async function promptInstall() {
  const e = installEvent; if (!e) return false;
  installEvent = null; e.prompt();
  const r = await e.userChoice.catch(() => null);
  document.dispatchEvent(new Event('sc:device'));
  return !!r && r.outcome === 'accepted';
}

/**
 * Notifications here: 'on', 'off' (can be turned on), 'blocked' (said no in the browser), 'install' (iPhone: only
 * after adding to the home screen), or null (not possible, or switched off on the server).
 */
export async function pushState(publicKey) {
  if (!publicKey) return null;
  if (isIOS && !installed()) return 'install';
  if (!pushCapable()) return null;
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await navigator.serviceWorker.getRegistration('/chat/');
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

const keyBytes = (b64) => { const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };

/** Ask the browser, then tell the server about this device. Must run from a tap (browsers require it). */
export async function turnOnPush(api, publicKey, orgId) {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'blocked' : 'off';
  const reg = await navigator.serviceWorker.register('/chat/sw.js', { scope: '/chat/' });
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  const j = sub.toJSON();
  await api.post('/api/v1/push/subscriptions', { org_id: orgId, endpoint: j.endpoint, keys: { p256dh: j.keys.p256dh, auth: j.keys.auth } });
  return 'on';
}
export async function turnOffPush(api) {
  const reg = await navigator.serviceWorker.getRegistration('/chat/');
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (!sub) return 'off';
  await api.del('/api/v1/push/subscriptions', { endpoint: sub.endpoint }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
  return 'off';
}
/** Re-send this device after sign-in, so a phone that switched company or person is filed under the right one. */
export async function refreshPush(api, orgId) {
  try {
    if (!pushCapable() || Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker.getRegistration('/chat/');
    const sub = reg ? await reg.pushManager.getSubscription() : null; if (!sub) return;
    const j = sub.toJSON();
    await api.post('/api/v1/push/subscriptions', { org_id: orgId, endpoint: j.endpoint, keys: { p256dh: j.keys.p256dh, auth: j.keys.auth } });
  } catch { /* quiet: the next sign-in tries again */ }
}
