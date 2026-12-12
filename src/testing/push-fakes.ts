import { randomUUID } from 'node:crypto';
import type { PushMessage, PushSender, SendResult } from '../modules/push/service.js';
import type { NewPushSub, PushStore, PushSubRow } from '../modules/push/store.js';

/** In-memory notification devices for tests and the local preview. */
export class FakePushStore implements PushStore {
  rows: PushSubRow[] = [];
  async upsert(row: NewPushSub) {
    this.rows = this.rows.filter((r) => r.endpoint !== row.endpoint);
    this.rows.push({ ...row, email: row.email.toLowerCase(), id: randomUUID(), created_at: new Date().toISOString(), last_sent_at: null });
  }
  async remove(endpoint: string, email?: string) { this.rows = this.rows.filter((r) => !(r.endpoint === endpoint && (!email || r.email === email.toLowerCase()))); }
  async forPeople(orgId: string, emails: string[]) { const set = new Set(emails.map((e) => e.toLowerCase())); return this.rows.filter((r) => r.org_id === orgId && set.has(r.email)); }
  async touch(ids: string[], at: string) { for (const r of this.rows) if (ids.includes(r.id)) r.last_sent_at = at; }
}

/** Records what would have been sent. Endpoints listed in `gone` answer as switched off. */
export function fakePushSender(gone: string[] = []): PushSender & { sent: Array<{ endpoint: string; msg: PushMessage }> } {
  const sent: Array<{ endpoint: string; msg: PushMessage }> = [];
  const f = async (sub: { endpoint: string }, msg: PushMessage): Promise<SendResult> => { if (gone.includes(sub.endpoint)) return 'gone'; sent.push({ endpoint: sub.endpoint, msg }); return 'sent'; };
  return Object.assign(f, { sent });
}
