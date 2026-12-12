import type { Db } from '../../lib/supabase.js';

export interface PushSubRow { id: string; org_id: string; email: string; endpoint: string; p256dh: string; auth: string; created_at: string; last_sent_at: string | null }
export type NewPushSub = Pick<PushSubRow, 'org_id' | 'email' | 'endpoint' | 'p256dh' | 'auth'>;

export interface PushStore {
  /** save a device; the same endpoint again replaces the old row (a phone can move to another person or company) */
  upsert(row: NewPushSub): Promise<void>;
  /** forget a device; with `email`, only if it belongs to that person */
  remove(endpoint: string, email?: string): Promise<void>;
  /** devices for these people in this company */
  forPeople(orgId: string, emails: string[]): Promise<PushSubRow[]>;
  touch(ids: string[], at: string): Promise<void>;
}

const enc = encodeURIComponent;
const COLS = 'id,org_id,email,endpoint,p256dh,auth,created_at,last_sent_at';

export function createSupabasePushStore(db: Db): PushStore {
  const ok = <T>(r: { status: number; data: T }, what: string): T => { if (r.status >= 300) throw new Error(`push store: ${what} failed (${r.status})`); return r.data; };
  return {
    async upsert(row) { ok(await db.rest('/push_subscriptions?on_conflict=endpoint', { method: 'POST', headers: { Prefer: 'return=minimal,resolution=merge-duplicates' }, body: { ...row, email: row.email.toLowerCase() } }), 'save'); },
    async remove(endpoint, email) { ok(await db.rest(`/push_subscriptions?endpoint=eq.${enc(endpoint)}${email ? `&email=eq.${enc(email.toLowerCase())}` : ''}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }), 'remove'); },
    async forPeople(orgId, emails) {
      const list = [...new Set(emails.map((e) => e.toLowerCase()))];
      if (!list.length) return [];
      const out: PushSubRow[] = [];
      for (let i = 0; i < list.length; i += 100) {
        const batch = list.slice(i, i + 100).map((e) => `"${e.replace(/"/g, '')}"`).map(enc).join(',');
        out.push(...(ok(await db.rest<PushSubRow[]>(`/push_subscriptions?org_id=eq.${enc(orgId)}&email=in.(${batch})&select=${COLS}&limit=5000`), 'list') ?? []));
      }
      return out;
    },
    async touch(ids, at) { if (ids.length) ok(await db.rest(`/push_subscriptions?id=in.(${ids.map(enc).join(',')})`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: { last_sent_at: at } }), 'touch'); },
  };
}
