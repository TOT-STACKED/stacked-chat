import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { extractAsks, questionKey } from '../src/modules/insights/analyze.js';
import type { ChatModel, ChatTurn } from '../src/modules/chat/model.js';
import { mergePassages, passagesToRead } from '../src/modules/chat/retrieve.js';
import { createChat, type ChatDeps, type Who } from '../src/modules/chat/service.js';
import { createAnthropicReader, keepsEssentials, parseUnderstanding, type QuestionReader, type Understanding } from '../src/modules/chat/understand.js';
import type { ItemRow } from '../src/modules/knowledge/store.js';
import { CONFIRM_LINE, TOPIC_IDS, topicById } from '../src/modules/sensitive/topics.js';
import { FakeConversationStore } from '../src/testing/chat-fakes.js';

const item = (title: string, body: string, o: Partial<ItemRow> = {}): ItemRow => ({
  id: randomUUID(), org_id: 'o', kind: 'document', title, status: 'published', site_id: null, team_id: null, body, url: null, description: null,
  doc_filename: null, video_id: null, image_id: null, source: 'manager', source_question: null, created_by: null, created_at: '', updated_at: '', published_at: null, ...o,
});
const who: Who = { email: 'ana@x.com', name: 'Ana', orgId: 'o', orgName: 'Org', siteId: 'north', siteName: 'North', teamIds: [], botName: null };
const leave = item('Handbook', 'Annual leave needs four weeks notice.');
const allergens = item('Allergen matrix', 'Chicken burger: wheat, milk, egg, sesame.');

class Model implements ChatModel {
  calls: Array<{ system: string; messages: ChatTurn[] }> = []; constructor(public reply = 'Answer.\nSource: Handbook') {}
  async complete(i: { system: string; messages: ChatTurn[] }) { this.calls.push(i); return this.reply; }
}
class Reader implements QuestionReader {
  seen: Array<Parameters<QuestionReader['read']>[0]> = [];
  constructor(public out: Understanding | null | Error, public theirs: string | null = 'TRADUCIDO') {}
  async read(i: Parameters<QuestionReader['read']>[0]) { this.seen.push(i); if (this.out instanceof Error) throw this.out; return this.out; }
  async translate() { return this.theirs; }
}
const setup = (reader: Reader, model = new Model(), extra: Partial<ChatDeps> = {}, items = [leave, allergens]) => {
  const conversations = new FakeConversationStore();
  return { model, conversations, chat: createChat({ items: async () => items, conversations, model, reader, ...extra }) };
};
const u = (o: Partial<Understanding>): Understanding => ({ language: 'es', english: 'How do I ask for holiday?', topic: null, passages: [], ...o });

describe('answers by meaning, in any language', () => {
  it('gives the assistant the passage the reader picked, even with no word in common', async () => {
    const { chat, model } = setup(new Reader(u({ language: 'en', english: 'How do I book holiday?', passages: [0] })));
    const a = await chat.ask(who, { message: 'How do I book holiday?' });
    expect(model.calls[0]!.system).toContain('Annual leave needs four weeks notice.');
    expect(a.sources.map((s) => s.title)).toEqual(['Handbook']);
  });
  it('works for another language, and keeps the English for managers', async () => {
    const { chat, model, conversations } = setup(new Reader(u({ passages: [0] })));
    await chat.ask(who, { message: '¿Cómo pido vacaciones?' });
    expect(model.calls[0]!.system).toContain('Annual leave');
    expect(model.calls[0]!.messages.at(-1)!.content).toBe('¿Cómo pido vacaciones?'); // the assistant sees their own words
    expect(conversations.rows[0]!.messages![0]).toEqual({ role: 'user', content: '¿Cómo pido vacaciones?', en: 'How do I ask for holiday?' });
  });
  it('never shows the reader a draft or another venue\'s page', async () => {
    const reader = new Reader(u({}));
    const { chat } = setup(reader, new Model(), {}, [leave, item('Secret', 'draft text', { status: 'draft' }), item('South', 'south text', { site_id: 'south' })]);
    await chat.ask(who, { message: 'hola' });
    expect(reader.seen[0]!.passages.map((p) => p.title)).toEqual(['Handbook']);
  });
  it.each([[null], [new Error('down')]])('falls back to word search when the reader fails', async (out) => {
    const { chat, model } = setup(new Reader(out));
    await chat.ask(who, { message: 'How much notice for annual leave?' });
    expect(model.calls[0]!.system).toContain('Annual leave needs four weeks notice.');
  });
  it('notices a gap whatever the language, and never shows the mark', async () => {
    const { chat, conversations } = setup(new Reader(u({ english: 'What is the wifi password?' })), new Model('No tengo esa información.\n[GAP]'));
    const a = await chat.ask(who, { message: '¿Cuál es la clave del wifi?' });
    expect(a).toMatchObject({ unanswered: true, reply: 'No tengo esa información.' });
    const c = conversations.rows[0]!;
    expect(extractAsks([{ id: 1, venue_id: 'north', email: null, created_at: 'x', messages: c.messages }])).toMatchObject([{ text: 'What is the wifi password?', unanswered: true, key: questionKey('What is the wifi password?') }]);
  });
});

describe('sensitive topics in any language', () => {
  const hurt = '¡Me he cortado la mano, sangra mucho!';
  it('hands an injury to a person when the reader sees it, in their language with the English below', async () => {
    const { chat, model, conversations } = setup(new Reader(u({ english: 'It is my hand, there is blood', topic: 'incidents' })));
    const a = await chat.ask(who, { message: hurt });
    expect(model.calls).toHaveLength(0);
    expect(a.sensitive).toMatchObject({ topic: 'incidents', mode: 'manager' });
    expect(a.reply).toBe(`TRADUCIDO\n\n${topicById('incidents').routedReply}`);
    expect(conversations.rows[0]!.messages!.at(-1)).toMatchObject({ topic: 'incidents' });
  });
  it('also catches it from the English version when the reader misses the topic', async () => {
    const { chat, model } = setup(new Reader(u({ english: 'I cut my hand and it is bleeding a lot', topic: null })));
    expect((await chat.ask(who, { message: hurt })).sensitive?.topic).toBe('incidents');
    expect(model.calls).toHaveLength(0);
  });
  it('and from the assistant itself when the reader is down', async () => {
    const { chat, model } = setup(new Reader(null), new Model('[ROUTE:incidents]'));
    const a = await chat.ask(who, { message: hurt });
    expect(model.calls[0]!.system).toContain('[ROUTE:incidents]');
    expect(a.reply).toBe(topicById('incidents').routedReply); expect(a.sensitive?.topic).toBe('incidents');
  });
  it('uses the English when the translation fails', async () => {
    const { chat } = setup(new Reader(u({ topic: 'hr', english: 'My boss is unkind' }), null));
    expect((await chat.ask(who, { message: 'x y z' })).reply).toBe(topicById('hr').routedReply);
  });
  it('an allergic reaction beats an allergen question', async () => {
    const { chat } = setup(new Reader(u({ language: 'en', english: 'x', topic: 'incidents' })));
    expect((await chat.ask(who, { message: 'she had sesame and her lips are swelling' })).sensitive?.topic).toBe('incidents');
  });
  it('answers allergens from the documents and adds the reminder', async () => {
    const { chat } = setup(new Reader(u({ english: 'Does the burger contain sesame?', topic: 'allergens', passages: [1] })), new Model('Sí, lleva sésamo.\nSource: Allergen matrix'));
    const a = await chat.ask(who, { message: '¿La hamburguesa lleva sésamo?' });
    expect(a.reply).toContain(`TRADUCIDO (${CONFIRM_LINE})`); expect(a.sensitive?.mode).toBe('confirm'); expect(a.sources[0]!.title).toBe('Allergen matrix');
  });
  it('respects a topic an admin has switched off', async () => {
    const on = new Set(TOPIC_IDS.filter((t) => t !== 'hr'));
    const { chat, model } = setup(new Reader(u({ topic: 'hr', english: 'My boss is unkind' })), new Model(), { sensitive: async () => on });
    expect((await chat.ask(who, { message: 'x y z' })).sensitive).toBeNull();
    expect(model.calls[0]!.system).not.toContain('[ROUTE:hr]');
  });
  it('English emergencies never wait for the reader', async () => {
    const reader = new Reader(new Error('down')); const { chat } = setup(reader);
    expect((await chat.ask(who, { message: 'I cut my hand' })).sensitive?.topic).toBe('incidents'); expect(reader.seen).toHaveLength(0);
  });
});

describe('the reader itself', () => {
  it('checks what comes back', () => {
    const ok = { language: 'es', english: 'Hi there', topic: 'none', passages: [2, 2, 9, 0, 1] };
    expect(parseUnderstanding(JSON.stringify(ok), 3)).toEqual({ language: 'es', english: 'Hi there', topic: null, passages: [1, 0] });
    for (const bad of ['', 'nope', 'null', '{}', JSON.stringify({ ...ok, topic: 'made-up' }), JSON.stringify({ ...ok, english: '' })]) expect(parseUnderstanding(bad, 3), bad).toBeNull();
  });
  it('sends what the API expects, and reports failures without the key', async () => {
    let sent: { headers: Record<string, string>; body: Record<string, unknown> } | null = null;
    const answer = { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ language: 'es', english: 'Holiday?', topic: 'none', passages: [1] }) }] };
    const f = (status: number, body: unknown) => (async (_u: string, i: RequestInit) => { sent = { headers: i.headers as Record<string, string>, body: JSON.parse(String(i.body)) }; return new Response(JSON.stringify(body), { status }); }) as unknown as typeof fetch;
    const input = { question: '¿Vacaciones?', previous: null, passages: [{ title: 'H', text: 'Annual leave' }] };
    expect(await createAnthropicReader({ apiKey: 'k', model: 'm', fetchImpl: f(200, answer) }).read(input)).toMatchObject({ passages: [0] });
    expect(sent!.body).toMatchObject({ model: 'm', thinking: { type: 'disabled' }, output_config: { effort: 'low', format: { type: 'json_schema' } } });
    const bad = createAnthropicReader({ apiKey: 'sk-secret', model: 'm', fetchImpl: f(400, { error: { type: 'invalid_request_error', message: 'nope' } }) });
    expect(await bad.read(input)).toBeNull(); expect(bad.lastError!()).toMatchObject({ status: 400 }); expect(JSON.stringify(bad.lastError!())).not.toContain('sk-secret');
    expect(await createAnthropicReader({ apiKey: 'k', model: 'm', fetchImpl: f(200, { ...answer, stop_reason: 'max_tokens' }) }).read(input)).toBeNull();
  });
  it('refuses a translation that loses the emergency number or the button', async () => {
    const say = (text: string) => (async () => new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text }] }), { status: 200 })) as unknown as typeof fetch;
    const from = topicById('incidents').routedReply!;
    expect(keepsEssentials(from, 'Llama al 999 y pulsa "Ask my manager"')).toBe(true);
    expect(await createAnthropicReader({ apiKey: 'k', model: 'm', fetchImpl: say('Llama al 112') }).translate(from, 'es')).toBeNull();
  });
  it('keeps within the reading limit, best word matches first', () => {
    const many = Array.from({ length: 50 }, (_, i) => item(`Doc ${i}`, i === 40 ? 'The wifi password is on the board.' : 'x'.repeat(800)));
    const r = passagesToRead(many, 'wifi password', 5000);
    expect(r[0]!.title).toBe('Doc 40'); expect(r.reduce((n, p) => n + p.text.length, 0)).toBeLessThanOrEqual(5000);
    expect(mergePassages([r[0]!], [r[0]!, r[1]!])).toHaveLength(2);
  });
});
