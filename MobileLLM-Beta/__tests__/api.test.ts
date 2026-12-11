/** Models behind an OpenAI-compatible API, against a real local HTTP server. */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import * as repo from '@/db/repo';
import { ApiEngine, isPrivateHost, listApiModels, normalizeBaseUrl, RoutingEngine, type StreamFetch } from '@/engine/api';
import { MockEngine } from '@/engine/mock';
import type { ApiConfig } from '@/engine/types';

import { memoryDb } from './helpers/memoryDb';

const fetchIt = globalThis.fetch as unknown as StreamFetch;
let server: Server;
let api: ApiConfig;
let handle: (body: Record<string, unknown>, res: ServerResponse, req: IncomingMessage) => void;

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => handle(body ? JSON.parse(body) : {}, res, req));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  api = { baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, model: 'm1', key: 'secret', contextTokens: 8192 };
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

const event = (o: object) => `data: ${JSON.stringify(o)}\n\n`;
const delta = (content: string, finish: string | null = null) => event({ choices: [{ delta: { content }, finish_reason: finish }] });

async function loaded(setup?: Parameters<ApiEngine['setContext']>[1]) {
  const engine = new ApiEngine(fetchIt);
  await engine.load('api:x', { api });
  engine.setContext([], setup);
  return engine;
}

it('streams a reply split anywhere, even inside a character, and remembers the conversation', async () => {
  const bodies: Record<string, unknown>[] = [];
  handle = (body, res, req) => {
    bodies.push(body);
    expect(req.url).toBe('/v1/chat/completions');
    expect(req.headers.authorization).toBe('Bearer secret');
    const bytes = Buffer.from(`: ping\n\n${delta('Héllo ')}${delta('🚀')}${delta('', 'stop')}data: [DONE]\n\n`);
    let i = 0;
    const next = () => {
      if (i >= bytes.length) return void res.end();
      res.write(bytes.subarray(i, (i += 7)));
      setImmediate(next);
    };
    next();
  };
  const engine = await loaded({ systemPrompt: 'Be nice', sampler: { temperature: 0.5, topK: 5, topP: 0.9 } });
  const tokens: string[] = [];
  const r = await engine.send('hi', (t) => tokens.push(t));
  expect(r).toMatchObject({ text: 'Héllo 🚀', stopped: false, truncated: false });
  expect(tokens).toEqual(['Héllo ', '🚀']);
  await engine.send('more', () => {});
  expect(bodies[0]).toEqual({
    model: 'm1',
    stream: true,
    temperature: 0.5,
    top_p: 0.9,
    messages: [{ role: 'system', content: 'Be nice' }, { role: 'user', content: 'hi' }],
  });
  expect((bodies[1].messages as object[]).slice(1)).toEqual([
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: 'Héllo 🚀' },
    { role: 'user', content: 'more' },
  ]);
});

it('accepts a server that does not stream, and reports a cut reply', async () => {
  handle = (_b, res) => void res.end(JSON.stringify({ choices: [{ message: { content: 'whole' }, finish_reason: 'length' }] }, null, 2));
  expect(await (await loaded()).send('hi', () => {})).toMatchObject({ text: 'whole', truncated: true });
});

it('stops in the middle, and before the first word', async () => {
  handle = (_b, res) => void res.write(delta('part'));
  let engine = await loaded();
  const r = await engine.send('hi', () => engine.stop());
  expect(r).toMatchObject({ text: 'part', stopped: true });

  handle = () => {}; // never answers
  engine = await loaded();
  const waiting = engine.send('hi', () => {});
  setTimeout(() => engine.stop(), 20);
  expect(await waiting).toMatchObject({ text: '', stopped: true });
});

it('tries again without the sampler when the model refuses it', async () => {
  let calls = 0;
  handle = (body, res) => {
    calls++;
    if ('temperature' in body) {
      res.statusCode = 400;
      return void res.end('{"error":{"message":"Unsupported parameter: temperature"}}');
    }
    res.end(delta('ok', 'stop'));
  };
  const engine = await loaded({ sampler: { temperature: 1, topK: 1, topP: 1 } });
  expect((await engine.send('hi', () => {})).text).toBe('ok');
  expect(calls).toBe(2);
});

it('explains what went wrong', async () => {
  const fail = async (status: number, body: string) => {
    handle = (_b, res) => {
      res.statusCode = status;
      res.end(body);
    };
    return (await loaded()).send('hi', () => {}).catch((e) => e);
  };
  expect(await fail(401, '{"error":{"message":"bad key"}}')).toMatchObject({ code: 'API_KEY', message: expect.stringContaining('bad key') });
  expect(await fail(404, 'nope')).toMatchObject({ code: 'API_NOT_FOUND' });
  expect(await fail(429, '')).toMatchObject({ code: 'API_LIMIT' });
  expect(await fail(400, '{"error":"maximum context length is 4096"}')).toMatchObject({ code: 'CONTEXT_FULL' });
  expect(await fail(200, '')).toMatchObject({ code: 'API_EMPTY' });
  expect(await fail(200, event({ error: { message: 'overloaded' } }))).toMatchObject({ message: expect.stringContaining('overloaded') });

  handle = (_b, res) => {
    res.write(delta('half'));
    setTimeout(() => res.destroy(), 20);
  };
  expect(await (await loaded()).send('hi', () => {}).catch((e) => e)).toMatchObject({ code: 'CONNECTION' });

  const engine = new ApiEngine(fetchIt);
  await engine.load('', { api: { ...api, baseUrl: 'http://127.0.0.1:1/v1' } });
  engine.setContext([]);
  expect(await engine.send('hi', () => {}).catch((e) => e)).toMatchObject({ code: 'CONNECTION', message: expect.stringContaining('computer') });
});

it('lists the models on the server', async () => {
  handle = (_b, res) => void res.end('{"data":[{"id":"a"},{"id":"b"},{}]}');
  expect(await listApiModels(fetchIt, api)).toEqual(['a', 'b']);
  handle = (_b, res) => void res.end('<html>');
  await expect(listApiModels(fetchIt, api)).rejects.toThrow(/isn't a chat API/);
});

it('tidies addresses and refuses plain http over the internet', () => {
  expect(normalizeBaseUrl(' https://openrouter.ai/api/v1/ ')).toBe('https://openrouter.ai/api/v1');
  expect(normalizeBaseUrl('192.168.1.5:1234')).toBe('http://192.168.1.5:1234/v1');
  expect(normalizeBaseUrl('api.openai.com')).toBe('https://api.openai.com/v1');
  expect(normalizeBaseUrl('http://my-pc:11434/v1/chat/completions')).toBe('http://my-pc:11434/v1');
  for (const bad of ['', 'ftp://x.com', 'https://a b', 'http://api.openai.com/v1', 'http://192.168.1.5.evil.com', 'https://user:pw@x.com']) {
    expect(() => normalizeBaseUrl(bad)).toThrow();
  }
  expect(['10.0.0.1', '172.20.1.1', 'localhost', 'pc.local'].every(isPrivateHost)).toBe(true);
  expect(['8.8.8.8', '172.32.0.1', 'example.com', ''].some(isPrivateHost)).toBe(false);
});

it('switching between local and API models frees the local one', async () => {
  const local = new MockEngine();
  const routing = new RoutingEngine(local, new ApiEngine(fetchIt));
  await routing.load('/m.litertlm', {});
  expect(local.isLoaded()).toBe(true);
  expect(await routing.load('api:1', { api, maxContextTokens: 4096 })).toMatchObject({ backend: 'your network', contextTokens: 8192 });
  expect(local.isLoaded()).toBe(false);
  expect(routing.isLoaded()).toBe(true);
  await routing.load('/m.litertlm', {});
  expect(local.isLoaded()).toBe(true);
});

it('keeps API models in the database next to files', async () => {
  const db = await memoryDb();
  const id = await repo.saveApiModel(db, null, 'PC', api);
  await repo.saveApiModel(db, null, 'PC 2', api); // same server twice is fine
  await repo.saveApiModel(db, id, 'Desk', { ...api, model: 'm2' });
  expect(await repo.getModel(db, id)).toMatchObject({ name: 'Desk', source: 'api', api: { model: 'm2', key: 'secret' } });
  const chat = await repo.createChat(db, { modelId: id });
  await repo.removeModel(db, id);
  expect((await repo.getChat(db, chat.id))!.modelId).toBeNull();
});

it('never sends two messages in a row from the same side', async () => {
  let messages: unknown;
  handle = (body, res) => {
    messages = body.messages;
    res.end(event({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }));
  };
  const engine = await loaded();
  engine.setContext([{ role: 'user', content: 'one' }]); // its reply was deleted
  await engine.send('two', () => {});
  expect(messages).toEqual([{ role: 'user', content: 'one\n\ntwo' }]);
});
