/** The API for other apps, without the network: modules/api-server needs a phone. */
import { EngineManager } from '@/engine/manager';
import { MockEngine } from '@/engine/mock';
import { ModelServer, readChatRequest, stopFilter } from '@/engine/server';

const MODEL = { id: 'm', name: 'Gemma', filePath: '/m' };

beforeEach(() => void jest.spyOn(console, 'log').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

function setup(reply: (text: string) => string = () => 'alpha beta gamma') {
  const mock = new MockEngine(reply);
  const engine = new EngineManager(mock, undefined, () => false);
  const server = new ModelServer(engine, MODEL);
  const ask = async (method: string, path: string, body: unknown = '', signal = new AbortController().signal) => {
    const out = { status: 0, json: null as any, events: [] as string[], opened: false, closed: false };
    await server.handle(
      { method, path, body: typeof body === 'string' ? body : JSON.stringify(body), signal },
      {
        json: (status, json) => Object.assign(out, { status, json }),
        open: () => (out.opened = true),
        event: (data) => out.events.push(data),
        close: () => (out.closed = true),
      },
    );
    return out;
  };
  const chat = (extra: object = {}, signal?: AbortSignal) => ask('POST', '/v1/chat/completions', { messages: [{ role: 'user', content: 'hi' }], ...extra }, signal);
  return { mock, engine, ask, chat };
}

it('lists its one model and refuses what it does not have', async () => {
  const { ask } = setup();
  expect((await ask('GET', '/v1/models')).json.data.map((m: { id: string }) => m.id)).toEqual(['Gemma']);
  expect((await ask('GET', '/v1/embeddings')).status).toBe(404);
  expect((await ask('GET', '/v1/chat/completions')).status).toBe(405);
  for (const body of ['nope', '{}', '[]', { messages: [] }, { messages: ['x'] }, { messages: [{ role: 'user', content: [{ type: 'image_url' }] }] }, { messages: [{ role: 'tool', content: 'x' }] }]) {
    expect((await ask('POST', '/v1/chat/completions', body)).status).toBe(400);
  }
});

it('answers in one piece, with the conversation as given', async () => {
  const { mock, chat } = setup();
  const { status, json } = await chat({
    model: 'whatever',
    temperature: 9,
    messages: [
      { role: 'system', content: 'Be brief.' },
      { role: 'assistant', content: 'Welcome.' },
      { role: 'user', content: 'a' },
      { role: 'user', content: [{ type: 'text', text: 'b' }] },
      { role: 'assistant', content: 'c' },
      { role: 'user', content: 'd' },
    ],
  });
  expect(status).toBe(200);
  expect(json).toMatchObject({ object: 'chat.completion', model: 'Gemma', choices: [{ message: { role: 'assistant', content: 'alpha beta gamma' }, finish_reason: 'stop' }] });
  expect(mock.systemPrompt).toBe('Be brief.\n\nYou opened the conversation with:\nWelcome.');
  expect(mock.context.map((m) => m.content)).toEqual(['a\n\nb', 'c', 'd', 'alpha beta gamma']);
  expect(mock.sampler!.temperature).toBe(2);
});

it('streams, and ends as apps expect', async () => {
  const { chat } = setup();
  const { opened, closed, events, status } = await chat({ stream: true, stream_options: { include_usage: true } });
  expect({ opened, closed, status }).toEqual({ opened: true, closed: true, status: 0 });
  expect(events.at(-1)).toBe('[DONE]');
  const chunks = events.slice(0, -1).map((e) => JSON.parse(e));
  expect(chunks.map((c) => c.choices[0]?.delta.content ?? '').join('')).toBe('alpha beta gamma');
  expect(chunks.at(-2).choices[0].finish_reason).toBe('stop');
  expect(chunks.at(-1).usage.completion_tokens).toBe(3);
});

it('stops at a stop text or the length asked for', async () => {
  const { chat } = setup();
  expect((await chat({ stop: 'ta g' })).json.choices[0]).toMatchObject({ message: { content: 'alpha be' }, finish_reason: 'stop' });
  expect((await chat({ max_tokens: 2 })).json.choices[0]).toMatchObject({ message: { content: 'alpha beta ' }, finish_reason: 'length' });
  // And the model is ready for the next one.
  expect((await chat()).json.choices[0].message.content).toBe('alpha beta gamma');
  const filter = stopFilter(['\nUser:']);
  expect(filter.push('Hi\nUs') + filter.push('eless') + filter.push('\nUser: x') + filter.rest()).toBe('Hi\nUseless');
  expect(readChatRequest(JSON.stringify({ messages: [{ role: 'user', content: 'x' }] })).maxTokens).toBe(Infinity);
});

it('passes on failures, hang-ups, and that it is busy', async () => {
  const { mock, chat } = setup();
  await chat();
  mock.failNext = new Error('Out of memory');
  expect(await chat()).toMatchObject({ status: 500, json: { error: { message: 'Out of memory' } } });
  mock.failNext = new Error('Out of memory');
  const streamed = await chat({ stream: true });
  expect(JSON.parse(streamed.events.at(-1)!).error.message).toBe('Out of memory');
  expect(streamed.closed).toBe(true);
  expect((await chat({ messages: [{ role: 'user', content: 'x'.repeat(200_000) }] })).json.error.code).toBe('context_length_exceeded');

  let open = () => {};
  mock.gate = new Promise((r) => (open = r));
  const gone = new AbortController();
  const first = chat({}, gone.signal);
  const others = [chat(), chat(), chat()];
  expect((await chat()).status).toBe(429);
  gone.abort();
  expect(await first).toMatchObject({ status: 0, closed: true });
  open();
  expect((await Promise.all(others)).map((o) => o.status)).toEqual([200, 200, 200]);
});
