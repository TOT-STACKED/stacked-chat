import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { ChatModel, ChatTurn } from '../src/modules/chat/model.js';
import { FakeConversationStore } from '../src/testing/chat-fakes.js';
import { FakeCommsStore } from '../src/testing/comms-fakes.js';
import { FakeKnowledgeStore } from '../src/testing/knowledge-fakes.js';
import { FakeOpsStore } from '../src/testing/ops-fakes.js';
import { FakeRepo, fakeVerifier } from '../src/testing/fakes.js';
import { FakeTrainingStore } from '../src/testing/training-fakes.js';
import { testConfig } from './helpers.js';

class FakeModel implements ChatModel {
  calls: Array<{ system: string; messages: ChatTurn[] }> = [];
  async complete(i: { system: string; messages: ChatTurn[] }) { this.calls.push(i); return 'Here is what is on today.'; }
}

describe('the chat knows what a person has to do today (wired through the app)', () => {
  it('lists their checklists, unread updates and training, and not other venues\' lists', async () => {
    const repo = new FakeRepo(); const model = new FakeModel(); const kstore = new FakeKnowledgeStore(); const ops = new FakeOpsStore();
    const org = repo.addOrg('Acme'); const north = repo.addSite(org, 'North'); const south = repo.addSite(org, 'South'); const uid = randomUUID(); const mid = randomUUID();
    kstore.addOrg(org.id, 'acme', 'acme'); kstore.sites.push({ id: north.id, org_id: org.id }, { id: south.id, org_id: org.id }); ops.addSite(org.id, north.id); ops.addSite(org.id, south.id);
    repo.addMember(org, 'amy@a.com', 'staff', north, uid); repo.addMember(org, 'boss@a.com', 'owner', null, mid);
    const app = await buildApp(testConfig, { repo, knowledgeStore: kstore, conversationStore: new FakeConversationStore(), chatModel: model, opsStore: ops, commsStore: new FakeCommsStore(), trainingStore: new FakeTrainingStore(),
      verifyToken: fakeVerifier({ a: { userId: uid, email: 'amy@a.com' }, o: { userId: mid, email: 'boss@a.com' } }) });
    const h = { authorization: 'Bearer o' };
    const post = (url: string, payload: object) => app.inject({ method: 'POST', url, headers: h, payload });
    await post(`/api/v1/orgs/${org.id}/checklists`, { title: 'Opening checklist', kind: 'opening', items: ['Unlock', 'Ovens on'], due_time: '09:00' });
    await post(`/api/v1/orgs/${org.id}/checklists`, { title: 'South only', kind: 'custom', site_id: south.id, items: ['Check the cellar'] });
    await post(`/api/v1/orgs/${org.id}/announcements`, { title: 'New menu', body: 'Starts Monday.' });
    await post(`/api/v1/orgs/${org.id}/training`, { title: 'Fire safety', lessons: [{ title: 'Exits', body: 'Know them.' }], quiz: [], pass_percent: 80 });
    const r = await app.inject({ method: 'POST', url: '/api/v1/chat', headers: { authorization: 'Bearer a' }, payload: { site_id: north.id, message: 'what do i need to do today?' } });
    expect(r.statusCode).toBe(200);
    const sys = model.calls.at(-1)!.system;
    expect(sys).toContain('Checklist "Opening checklist" (opening): not started, due by 09:00');
    expect(sys).toContain('Update "New menu": not read yet');
    expect(sys).toContain('Training "Fire safety": not done yet');
    expect(sys).not.toContain('South only');

    // the pages themselves are searchable: checklist items, update text and lessons, but never quiz answers
    await post(`/api/v1/orgs/${org.id}/training`, { title: 'Food hygiene', lessons: [{ title: 'Fridges', body: 'Keep the fridge at five degrees or below.' }], quiz: [{ q: 'What is the secret code word?', options: ['plum', 'pear', 'fig'], answer: 1 }], pass_percent: 80 });
    const ask = async (message: string) => { await app.inject({ method: 'POST', url: '/api/v1/chat', headers: { authorization: 'Bearer a' }, payload: { site_id: north.id, message } }); return model.calls.at(-1)!.system; };
    expect(await ask('what are the opening checklist items? unlock ovens')).toContain('2. Ovens on');
    expect(await ask('when does the new menu start?')).toContain('Starts Monday.');
    const lesson = await ask('how cold should the fridge be?');
    expect(lesson).toContain('five degrees or below'); expect(lesson).not.toContain('secret code word');
    expect(await ask('what is on the south only cellar checklist?')).not.toContain('Check the cellar');
  });
});

describe('who did it is shown by name', () => {
  it('checklists and updates come with names for the people on screen only, never the rest of the company', async () => {
    const repo = new FakeRepo(); const kstore = new FakeKnowledgeStore(); const ops = new FakeOpsStore();
    const org = repo.addOrg('Acme'); const north = repo.addSite(org, 'North'); const uid = randomUUID(); const mid = randomUUID();
    kstore.addOrg(org.id, 'acme', 'acme'); kstore.sites.push({ id: north.id, org_id: org.id }); ops.addSite(org.id, north.id);
    repo.addMember(org, '447700900777@phone.invalid', 'staff', north, uid).display_name = 'Pat Phone';
    repo.addMember(org, 'boss@a.com', 'owner', null, mid).display_name = 'Olivia Owner';
    repo.addMember(org, 'bystander@a.com', 'staff', north, randomUUID()).display_name = 'Not On Screen';
    const app = await buildApp(testConfig, { repo, knowledgeStore: kstore, conversationStore: new FakeConversationStore(), chatModel: new FakeModel(), opsStore: ops, commsStore: new FakeCommsStore(), trainingStore: new FakeTrainingStore(),
      verifyToken: fakeVerifier({ a: { userId: uid, email: '447700900777@phone.invalid' }, o: { userId: mid, email: 'boss@a.com' } }) });
    const asOwner = { authorization: 'Bearer o' }; const asStaff = { authorization: 'Bearer a' };
    const list = (await app.inject({ method: 'POST', url: `/api/v1/orgs/${org.id}/checklists`, headers: asOwner, payload: { title: 'Close', kind: 'closing', items: ['Lock up'] } })).json();
    await app.inject({ method: 'POST', url: `/api/v1/orgs/${org.id}/announcements`, headers: asOwner, payload: { title: 'New menu', body: 'Starts Monday.' } });
    const today = (await app.inject({ method: 'GET', url: `/api/v1/chat/checklists?site_id=${north.id}`, headers: asStaff })).json();
    const item = today.data.find((t: { checklist: { id: string } }) => t.checklist.id === list.id).checklist.items[0].id;
    await app.inject({ method: 'POST', url: `/api/v1/chat/checklists/${list.id}/tick`, headers: asStaff, payload: { site_id: north.id, item_id: item, done: true } });

    const lists = (await app.inject({ method: 'GET', url: `/api/v1/chat/checklists?site_id=${north.id}`, headers: asStaff })).json();
    expect(lists.names).toEqual({ '447700900777@phone.invalid': 'Pat Phone' });
    const updates = (await app.inject({ method: 'GET', url: `/api/v1/chat/updates?site_id=${north.id}`, headers: asStaff })).json();
    expect(updates.names).toEqual({ 'boss@a.com': 'Olivia Owner' });
    const board = (await app.inject({ method: 'GET', url: `/api/v1/orgs/${org.id}/checklists/board`, headers: asOwner })).json();
    expect(board.names).toEqual({ '447700900777@phone.invalid': 'Pat Phone' });
    const sent = (await app.inject({ method: 'GET', url: `/api/v1/orgs/${org.id}/announcements`, headers: asOwner })).json();
    expect(sent.names).toEqual({ 'boss@a.com': 'Olivia Owner' });
    expect(JSON.stringify([lists, updates, board, sent])).not.toContain('Not On Screen');
  });
});
