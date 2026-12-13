import { describe, expect, it } from 'vitest';
import { createAnthropicChatModel, explainModelError } from '../src/modules/chat/model.js';

const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;

describe('when the AI cannot answer', () => {
  it('says why in plain words', () => {
    expect(explainModelError(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.')).toMatch(/run out of credit/);
    expect(explainModelError(401, 'authentication_error', 'invalid x-api-key')).toMatch(/does not recognise this key/);
    expect(explainModelError(404, 'not_found_error', 'model: claude-x')).toMatch(/model name/);
    expect(explainModelError(429, 'rate_limit_error', '')).toMatch(/limiting requests/);
    expect(explainModelError(529, 'overloaded_error', 'Overloaded')).toMatch(/busy/);
    expect(explainModelError(null, 'timeout', '')).toMatch(/too long/);
  });
  it('remembers the last failure, never the key, and clears it after an answer', async () => {
    const bad = createAnthropicChatModel({ apiKey: 'sk-secret', model: 'm', fetchImpl: reply(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }) });
    expect(await bad.complete({ system: 's', messages: [{ role: 'user', content: 'hi' }] })).toBeNull();
    expect(bad.lastError!()).toMatchObject({ status: 401, type: 'authentication_error' });
    expect(JSON.stringify(bad.lastError!())).not.toContain('sk-secret');
    expect(await bad.check!()).toMatchObject({ ok: false });
    const good = createAnthropicChatModel({ apiKey: 'k', model: 'm', fetchImpl: reply(200, { content: [{ type: 'text', text: 'OK' }] }) });
    expect(await good.check!()).toEqual({ ok: true, detail: 'The AI answered (model m).' });
    expect(good.lastError!()).toBeNull();
  });
});
