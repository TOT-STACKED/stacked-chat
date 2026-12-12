import webpush from 'web-push';
import type { PushStore, PushSubRow } from './store.js';

/** What a phone shows. `url` is where tapping it goes (inside /chat/ or /manage/). */
export interface PushMessage { title: string; body: string; url: string; tag?: string }
export type SendResult = 'sent' | 'gone' | 'failed';
/** Sends one message to one device. Swapped for a fake in tests. */
export type PushSender = (sub: Pick<PushSubRow, 'endpoint' | 'p256dh' | 'auth'>, msg: PushMessage) => Promise<SendResult>;

export function createWebPushSender(o: { publicKey: string; privateKey: string; subject: string }): PushSender {
  const vapidDetails = { subject: o.subject, publicKey: o.publicKey, privateKey: o.privateKey };
  return async (sub, msg) => {
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(msg), { vapidDetails, TTL: 6 * 3600, urgency: 'normal' });
      return 'sent';
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      return code === 404 || code === 410 ? 'gone' : 'failed'; // 404/410: the phone turned notifications off or the app was removed
    }
  };
}

/** Only push services run by the browser makers. Stops a saved "endpoint" being used to make the server call somewhere else. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /\.notify\.windows\.com$/, /^android\.googleapis\.com$/, /^push\.services\.mozilla\.com$/];
export function isPushEndpoint(u: string): boolean {
  try { const x = new URL(u); return x.protocol === 'https:' && PUSH_HOSTS.some((h) => h.test(x.hostname)); } catch { return false; }
}

export function createPush(deps: { store: PushStore; send: PushSender; publicKey: string; now?: () => Date; log?: { warn: (o: object, m: string) => void } }) {
  const now = () => (deps.now ? deps.now() : new Date());
  /** Send to every device these people have turned notifications on for. Never throws: a failed push must not stop an update or reminder. */
  async function notify(orgId: string, emails: string[], msg: PushMessage): Promise<number> {
    try {
      const subs = await deps.store.forPeople(orgId, emails);
      let sent = 0; const used: string[] = [];
      for (const s of subs) {
        const r = await deps.send(s, msg);
        if (r === 'sent') { sent++; used.push(s.id); }
        else if (r === 'gone') await deps.store.remove(s.endpoint).catch(() => {});
      }
      await deps.store.touch(used, now().toISOString()).catch(() => {});
      return sent;
    } catch (e) { deps.log?.warn({ err: (e as Error).message }, 'push not sent'); return 0; }
  }
  return { publicKey: deps.publicKey, notify, store: deps.store };
}
export type Push = ReturnType<typeof createPush>;
