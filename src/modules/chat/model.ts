/** The language model behind the chat. Behind an interface so tests never call a real model. */
export interface ChatTurn { role: 'user' | 'assistant'; content: string }
/** Why the last call failed, in words an owner can act on. Never contains the key. */
export interface ModelError { status: number | null; type: string | null; message: string; at: string }
export interface ChatModel {
  /** the model's reply, or null if it could not answer (timeout, outage, no key) */
  complete(input: { system: string; messages: ChatTurn[] }): Promise<string | null>;
  /** the last failure since the server started, if any (shown in the Console) */
  lastError?(): ModelError | null;
  /** a tiny real request, for the Console's "Send a test now" */
  check?(): Promise<{ ok: boolean; detail: string }>;
}

/** Anthropic's error, put plainly. */
export function explainModelError(status: number | null, type: string | null, message: string): string {
  const m = message.toLowerCase();
  if (status === null) return type === 'timeout' ? 'Anthropic took too long to answer.' : 'Could not reach Anthropic.';
  if (m.includes('credit balance')) return 'The Anthropic account has run out of credit. Add credit at console.anthropic.com (Billing).';
  if (status === 401) return 'Anthropic does not recognise this key. Check ANTHROPIC_API_KEY, or make a new key at console.anthropic.com.';
  if (status === 403) return 'This key is not allowed to use the model. Check the key’s workspace and permissions in console.anthropic.com.';
  if (status === 404) return `Anthropic does not recognise the model name. ${message}`;
  if (status === 429) return 'Anthropic is limiting requests (rate or spend limit). Check Limits in console.anthropic.com.';
  if (status === 529 || type === 'overloaded_error') return 'Anthropic is busy right now. It usually clears in a minute or two.';
  return `Anthropic said: ${message || `error ${status}`}`;
}

export function createAnthropicChatModel(opts: { apiKey: string; model: string; fetchImpl?: typeof fetch; timeoutMs?: number; log?: { warn: (o: object, m: string) => void } }): ChatModel {
  const f = opts.fetchImpl ?? fetch;
  let last: ModelError | null = null;
  const fail = (status: number | null, type: string | null, message: string): null => {
    last = { status, type, message: explainModelError(status, type, message), at: new Date().toISOString() };
    opts.log?.warn({ status, type, model: opts.model }, `AI call failed: ${last.message}`);
    return null;
  };
  async function call(system: string, messages: ChatTurn[], maxTokens: number): Promise<string | null> {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 40_000);
    try {
      const res = await f('https://api.anthropic.com/v1/messages', {
        method: 'POST', signal: ctl.signal,
        headers: { 'x-api-key': opts.apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: opts.model, max_tokens: maxTokens, system, messages }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { type?: string; message?: string } } | null;
        return fail(res.status, body?.error?.type ?? null, String(body?.error?.message ?? '').slice(0, 300));
      }
      const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
      const out = (data.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('').trim();
      if (out) last = null;
      return out || null;
    } catch (e) { return fail(null, (e as Error).name === 'AbortError' ? 'timeout' : 'network', ''); } finally { clearTimeout(timer); }
  }
  return {
    complete: ({ system, messages }) => call(system, messages, 800),
    lastError: () => last,
    async check() {
      const out = await call('Reply with the single word OK.', [{ role: 'user', content: 'Test' }], 16);
      return out ? { ok: true, detail: `The AI answered (model ${opts.model}).` } : { ok: false, detail: last?.message ?? 'No answer came back.' };
    },
  };
}
