import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createOps } from '../src/modules/operations/service.js';
import { createReminders } from '../src/modules/operations/reminders.js';
import { createPush, isPushEndpoint } from '../src/modules/push/service.js';
import { FakeCommsStore } from '../src/testing/comms-fakes.js';
import { FakeOpsStore } from '../src/testing/ops-fakes.js';
import { FakePushStore, fakePushSender } from '../src/testing/push-fakes.js';
import { FakeRepo, fakeVerifier } from '../src/testing/fakes.js';
import { testConfig } from './helpers.js';

const KEY = 'BPublicKeyForTests';
const FCM = (n: number) => `https://fcm.googleapis.com/fcm/send/device-${n}`;
const keys = { p256dh: 'p256', auth: 'auth' };

describe('notification addresses', () => {
  it('only accepts the browser makers’ push services', () => {
    expect(isPushEndpoint(FCM(1))).toBe(true);
    expect(isPushEndpoint('https://web.push.apple.com/abc')).toBe(true);
    expect(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true);
    expect(isPushEndpoint('https://wns2-par02p.notify.windows.com/w/?token=x')).toBe(true);
    expect(isPushEndpoint('http://fcm.googleapis.com/x')).toBe(false);
    expect(isPushEndpoint('https://evil.example.com/fcm.googleapis.com')).toBe(false);
    expect(isPushEndpoint('https://169.254.169.254/latest')).toBe(false);
    expect(isPushEndpoint('not a url')).toBe(false);
  });
  it('forgets a phone that has turned notifications off', async () => {
    const store = new FakePushStore(); const send = fakePushSender([FCM(2)]);
    await store.upsert({ org_id: 'o', email: 'A@x.co', endpoint: FCM(1), ...keys }); await store.upsert({ org_id: 'o', email: 'a@x.co', endpoint: FCM(2), ...keys });
    const push = createPush({ store, send, publicKey: KEY });
    expect(await push.notify('o', ['a@x.co'], { title: 'Hi', body: 'There', url: '/chat/' })).toBe(1);
    expect(store.rows.map((r) => r.endpoint)).toEqual([FCM(1)]);
    expect(store.rows[0]!.last_sent_at).not.toBeNull();
  });
});

describe('phone notifications', () => {
  let repo: FakeRepo; let app: FastifyInstance; let store: FakePushStore; let send: ReturnType<typeof fakePushSender>;
  const U = { owner: randomUUID(), s1: randomUUID(), s3: randomUUID(), other: randomUUID() };
  let org: ReturnType<FakeRepo['addOrg']>; let n: ReturnType<FakeRepo['addSite']>; let s: ReturnType<FakeRepo['addSite']>;
  const build = (on = true) => buildApp({ ...testConfig, VAPID_PUBLIC_KEY: on ? KEY : undefined }, {
    repo, commsStore: new FakeCommsStore(), pushStore: store, pushSender: on ? send : null,
    verifyToken: fakeVerifier({ o: { userId: U.owner, email: 'owner@a.com' }, a: { userId: U.s1, email: 'one@a.com' }, c: { userId: U.s3, email: 'three@a.com' }, x: { userId: U.other, email: 'x@b.com' } }),
  });
  beforeEach(async () => {
    repo = new FakeRepo(); store = new FakePushStore(); send = fakePushSender();
    org = repo.addOrg('Acme'); n = repo.addSite(org, 'North'); s = repo.addSite(org, 'South');
    repo.addMember(org, 'owner@a.com', 'owner', null, U.owner); repo.addMember(org, 'one@a.com', 'staff', n, U.s1); repo.addMember(org, 'three@a.com', 'staff', s, U.s3);
    const other = repo.addOrg('Other'); repo.addMember(other, 'x@b.com', 'staff', repo.addSite(other, 'Elsewhere'), U.other);
    app = await build();
  });
  const call = (tok: string, method: 'GET' | 'POST' | 'DELETE', url: string, payload?: unknown) =>
    app.inject({ method, url, headers: { authorization: 'Bearer ' + tok }, ...(payload !== undefined ? { payload: payload as object } : {}) });
  const subscribe = (tok: string, endpoint: string, orgId = org.id) => call(tok, 'POST', '/api/v1/push/subscriptions', { org_id: orgId, endpoint, keys });

  it('gives the browser the public key, and nothing when notifications are off', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/v1/push/key' })).json()).toEqual({ public_key: KEY });
    expect((await app.inject({ method: 'GET', url: '/chat/config.json' })).json().pushKey).toBe(KEY);
    const off = await build(false);
    expect((await off.inject({ method: 'GET', url: '/api/v1/push/key' })).json()).toEqual({ public_key: null });
    expect((await off.inject({ method: 'GET', url: '/chat/config.json' })).json().pushKey).toBeNull();
  });

  it('saves a phone for its signed-in owner, only in a company they belong to, only to a real push service', async () => {
    expect((await subscribe('a', FCM(1))).statusCode).toBe(204);
    expect(store.rows).toMatchObject([{ org_id: org.id, email: 'one@a.com', endpoint: FCM(1) }]);
    expect((await subscribe('x', FCM(2))).statusCode).toBe(403); // not part of Acme
    expect((await subscribe('a', 'https://attacker.example.com/hook')).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/v1/push/subscriptions', payload: { org_id: org.id, endpoint: FCM(3), keys } })).statusCode).toBe(401);
  });

  it('lets a person turn off only their own phone', async () => {
    await subscribe('a', FCM(1));
    expect((await call('c', 'DELETE', '/api/v1/push/subscriptions', { endpoint: FCM(1) })).statusCode).toBe(204);
    expect(store.rows).toHaveLength(1); // someone else's phone: untouched
    await call('a', 'DELETE', '/api/v1/push/subscriptions', { endpoint: FCM(1) });
    expect(store.rows).toHaveLength(0);
  });

  it('notifies the people an update is for, and no one else', async () => {
    await subscribe('a', FCM(1)); await subscribe('c', FCM(3));
    const r = await call('o', 'POST', `/api/v1/orgs/${org.id}/announcements`, { title: 'Fire drill', body: 'Friday at 3pm.', site_id: n.id });
    expect(r.statusCode).toBe(201); expect(r.json().pushed).toBe(1);
    expect(send.sent).toEqual([{ endpoint: FCM(1), msg: expect.objectContaining({ title: 'Fire drill', body: 'Friday at 3pm.', url: '/chat/#updates' }) }]);
  });

  it('notifies a venue manager when a checklist is late, even without email', async () => {
    const ops = new FakeOpsStore(); ops.addSite(org.id, n.id); ops.addSite(org.id, s.id);
    const t = new Date('2026-03-10T09:30:00Z');
    await createOps({ store: ops, now: () => t }).create(org.id, { title: 'Opening', kind: 'opening', site_id: n.id, items: ['Unlock'], due_time: '09:00', by: 'o@a.com' });
    await store.upsert({ org_id: org.id, email: 'owner@a.com', endpoint: FCM(9), ...keys });
    const push = createPush({ store, send, publicKey: KEY });
    const out = await createReminders({ store: ops, repo, mailer: null, push, publicUrl: 'https://stackedchat.io', now: () => t }).run();
    expect(out.sent).toBe(1);
    expect(send.sent[0]).toMatchObject({ endpoint: FCM(9), msg: { title: 'Opening not finished', url: '/chat/#checklists' } });
  });
});
