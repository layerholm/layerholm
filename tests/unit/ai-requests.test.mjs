// Requests to the AI services with a stand-in for fetch

import test from 'node:test';
import assert from 'node:assert/strict';
import { llmChat, API_DEFAULTS, llmVision } from '../../layerholm/lib/ai/llm.js';

// ---------- ai answers ----------
// Unit test: requests to the AI services and their failures, with a stand-in for fetch.
// Request and answer shapes: Anthropic https://platform.claude.com/docs/en/api/messages (no sampling parameters:
// https://platform.claude.com/docs/en/models/haiku-5-5/migration-guide#remove-sampling-parameters ; an answer can start with a "thinking" block;
// stop_reason "refusal"), OpenAI https://platform.openai.com/docs/api-reference/chat , Ollama https://github.com/ollama/ollama/blob/main/docs/api.md

const realFetch = globalThis.fetch;
test.after(() => { globalThis.fetch = realFetch; });
const configs = {
  anthropic: { provider: 'anthropic', url: 'https://api.anthropic.invalid', model: API_DEFAULTS.anthropic.model, key: 'k-secret' },
  openai: { provider: 'openai', url: 'https://api.openai.invalid/v1', model: 'gpt-4o-mini', key: 'k-secret' },
  ollama: { provider: 'ollama', url: 'http://192.0.2.9:11434', model: 'llama3.2' },
};
/** One question to the service. */
const ask = (cfg, more = {}) => llmChat(cfg, { messages: [{ role: 'user', content: 'hi' }], ...more });
/** Let the service answer with this body and status. */
const answers = (body, status = 200) => { globalThis.fetch = async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }); };

test('Anthropic: no sampling parameters in the request (the migration guide says to leave them out)', async () => {
  let sent;
  /** Stand-in for the service: keeps the request. */
  globalThis.fetch = async (_url, init) => {
    sent = JSON.parse(init.body);
    return Response.json({ content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: 'ok' }], stop_reason: 'end_turn' });
  };
  assert.equal(await ask(configs.anthropic), 'ok');
  for (const field of ['temperature', 'top_p', 'top_k']) assert.equal(field in sent, false, field);
});

test('Anthropic: JSON comes from the tool call', async () => {
  answers({ content: [{ type: 'tool_use', name: 'answer', input: { a: 1 } }], stop_reason: 'tool_use' });
  assert.equal(await ask(configs.anthropic, { json: true }), '{"a":1}');
});

test('refusal and empty answers are errors, never an empty result', async () => {
  answers({ content: [], stop_reason: 'refusal' });
  await assert.rejects(ask(configs.anthropic), /abgelehnt/);
  for (const [name, body] of [['anthropic', { content: [], stop_reason: 'end_turn' }], ['openai', { choices: [] }], ['ollama', { done: true }]]) {
    answers(body);
    await assert.rejects(ask(configs[name]), /ohne Inhalt/, name);
  }
});

const FAILURES = [
  ['not reachable', () => Promise.reject(new TypeError('fetch failed')), /nicht erreichbar/],
  ['too slow', () => Promise.reject(new DOMException('aborted', 'TimeoutError')), /zu lange/],
  ['wrong key', () => Response.json({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, { status: 401 }), /Schlüssel ungültig/],
  ['rate limit', () => new Response('{}', { status: 429 }), /Zu viele Anfragen/],
  ['login page', () => new Response('<html>Anmelden</html>'), /nicht lesbar/],
  /** A body whose connection breaks while it is read. */
  ['connection cut', () => new Response(new ReadableStream({ start(c) { c.error(new Error('terminated')); } })), /unvollständig/],
];
for (const [what, answer, words] of FAILURES) {
  test(`all three services: ${what}`, async () => {
    globalThis.fetch = async () => answer();
    for (const cfg of Object.values(configs)) {
      await assert.rejects(ask(cfg), (e) => words.test(e.message) && !/k-secret|fetch failed/.test(e.message), cfg.provider);
    }
  });
}

// ---------- ai limits answers ----------
// Unit test: the length limit of the AI services and the settings only some of their models reject. Stand-in for fetch.
// Sources:
//  - Claude thinks by default and the thinking counts against max_tokens; blocks are chosen by type; a prefilled assistant turn is rejected:
//    https://platform.claude.com/docs/en/models/haiku-5-5/migration-guide
//  - stop_reason "max_tokens" and "model_context_window_exceeded": https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons
//  - forced tool use answers 400 on some models, with this text: https://platform.claude.com/docs/en/api/errors#forced-tool-use-not-supported
//  - OpenAI finish_reason "length", max_tokens deprecated and rejected by some models: https://developers.openai.com/api/reference/resources/chat
//  - Ollama done_reason "length": https://github.com/ollama/ollama/blob/main/llm/server.go

const realFetchLimitsAnswers = globalThis.fetch;
test.after(() => { globalThis.fetch = realFetchLimitsAnswers; });
const configsLimitsAnswers = {
  anthropic: { provider: 'anthropic', url: 'https://api.anthropic.invalid', model: API_DEFAULTS.anthropic.model, key: 'k' },
  openai: { provider: 'openai', url: 'https://api.openai.invalid/v1', model: 'gpt-4o-mini', key: 'k' },
  ollama: { provider: 'ollama', url: 'http://192.0.2.9:11434', model: 'llama3.2' },
};
/** One question to the service. */
const askLimitsAnswers = (cfg, more = {}) => llmChat(cfg, { messages: [{ role: 'user', content: 'hi' }], maxTokens: 80, ...more });

/** The service answers the requests one after the other; returns the sent bodies. @param {...[any, number?]} answers */
function service(...answers) {
  const sent = [];
  /** Stand-in: keeps the request and gives the next answer. */
  globalThis.fetch = async (_url, init) => {
    sent.push(JSON.parse(init.body));
    const [body, status = 200] = answers[Math.min(sent.length, answers.length) - 1];
    return Response.json(body, { status });
  };
  return sent;
}

/** An answer of each service that stopped at the limit, with this text. */
const CUT = {
  anthropic: (text) => ({ content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text }], stop_reason: 'max_tokens' }),
  openai: (text) => ({ choices: [{ message: { content: text }, finish_reason: 'length' }] }),
  ollama: (text) => ({ message: { content: text }, done: true, done_reason: 'length' }),
};

for (const [name, cfg] of Object.entries(configsLimitsAnswers)) {
  test(`${name}: a cut answer is never taken as data, a text says that it is cut`, async () => {
    service([CUT[name]('{"price": 1')]);
    await assert.rejects(askLimitsAnswers(cfg, { json: true }), /abgeschnitten/);
    service([CUT[name]('{"price": 12}')]); // even if it happens to parse
    await assert.rejects(askLimitsAnswers(cfg, { json: true }), /abgeschnitten/);
    service([CUT[name]('Du hast noch drei')]);
    assert.equal(await askLimitsAnswers(cfg), 'Du hast noch drei … (Antwort abgeschnitten)');
    service([CUT[name]('')]);
    await assert.rejects(askLimitsAnswers(cfg), /abgeschnitten/);
  });
}

test('Anthropic: a cut tool call and a full context window are refused too', async () => {
  service([{ content: [{ type: 'tool_use', name: 'answer', input: {} }], stop_reason: 'max_tokens' }]);
  await assert.rejects(askLimitsAnswers(configsLimitsAnswers.anthropic, { json: true }), /abgeschnitten/);
  service([{ content: [{ type: 'text', text: '' }], stop_reason: 'model_context_window_exceeded' }]);
  await assert.rejects(askLimitsAnswers(configsLimitsAnswers.anthropic), /abgeschnitten/);
});

test('Anthropic: room to think on top of the wanted length, the request ends with the user turn', async () => {
  const sent = service([{ content: [{ type: 'tool_use', name: 'answer', input: { a: 1 } }], stop_reason: 'tool_use' }]);
  await askLimitsAnswers(configsLimitsAnswers.anthropic, { json: true });
  await llmVision(configsLimitsAnswers.anthropic, { prompt: 'p', images: [{ b64: 'AA==' }], json: true });
  assert.ok(sent[0].max_tokens >= 80 + 4000 && sent[1].max_tokens >= 800 + 4000, `${sent[0].max_tokens} ${sent[1].max_tokens}`);
  assert.ok(sent.every((body) => body.messages.at(-1).role === 'user'));
});

test('Anthropic: a model without forced tool use is asked again with tool_choice auto', async () => {
  const refused = { type: 'error', error: { type: 'invalid_request_error', message: 'tool_choice: type "tool" and "any" are not supported for this model.' } };
  const sent = service([refused, 400], [{ content: [{ type: 'thinking', thinking: '' }, { type: 'tool_use', name: 'answer', input: { a: 1 } }], stop_reason: 'tool_use' }]);
  assert.equal(await askLimitsAnswers(configsLimitsAnswers.anthropic, { json: true }), '{"a":1}');
  assert.deepEqual(sent.map((b) => b.tool_choice.type), ['tool', 'auto']);
  assert.match(sent[1].system, /answer/);
});

test('OpenAI: a model that rejects max_tokens is asked with max_completion_tokens', async () => {
  const refused = { error: { message: "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead." } };
  const sent = service([refused, 400], [{ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }]);
  assert.equal(await askLimitsAnswers(configsLimitsAnswers.openai), 'ok');
  assert.equal('max_tokens' in sent[1] || 'temperature' in sent[1], false);
  assert.ok(sent[1].max_completion_tokens > 80);
});

test('another 400 is reported, not repeated', async () => {
  for (const cfg of [configsLimitsAnswers.anthropic, configsLimitsAnswers.openai]) {
    const sent = service([{ error: { message: 'bad image' } }, 400]);
    await assert.rejects(askLimitsAnswers(cfg, { json: true }), /bad image/);
    assert.equal(sent.length, 1, cfg.provider);
  }
});
