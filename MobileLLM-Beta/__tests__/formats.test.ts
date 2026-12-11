/** Character cards and lorebooks from and to other apps. */
import { deflateSync, crc32 } from 'node:zlib';

import { fromBase64, fromUtf8, toBase64, toUtf8 } from '@/formats/bytes';
import { alternateGreetings, buildCardJson, cardPng, lorebookJson, missingFields, parseCard, parseLorebook, reminderOf, secondaryOf, withReminder, withSecondary } from '@/formats/cards';
import { readPngText, writePngText } from '@/formats/png';
import type { Character } from '@/types/ChatTypes';

/** A real 1×1 PNG, built with Node's own zlib. */
function tinyPng(): Uint8Array {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(Buffer.from([0, 255, 0, 0]))),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

const V2 = {
  spec: 'chara_card_v2',
  spec_version: '2.0',
  data: {
    name: 'Zoë 🚀',
    description: 'A pilot.',
    personality: 'Bold',
    scenario: 'Space',
    first_mes: 'Hi {{user}}',
    mes_example: '<START>\n{{char}}: Go!',
    system_prompt: '{{original}} Be brief.',
    alternate_greetings: ['Yo', 5, ''],
    creator: 'someone',
    tags: ['sf'],
    character_book: {
      entries: [
        { keys: ['ship'], content: 'Second', insertion_order: 2, enabled: true },
        { keys: ['moon'], content: 'First', insertion_order: 1, enabled: false, constant: true },
        { keys: ['x'], content: '' },
      ],
    },
  },
};

const character = (p: Partial<Character>): Character => ({
  id: 'c',
  kind: 'assistant',
  name: 'Zoë 🚀',
  definition: '',
  avatarUri: null,
  builtin: false,
  greeting: '',
  scenario: '',
  examples: '',
  systemPromptId: null,
  cardJson: null,
  createdAt: 0,
  updatedAt: 0,
  ...p,
});

it('base64 and UTF-8 match Node for every length', () => {
  for (let n = 0; n < 40; n++) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 91 + n) & 255);
    expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
    expect([...fromBase64(toBase64(bytes))]).toEqual([...bytes]);
  }
  const big = new Uint8Array(50000).map((_, i) => i & 255);
  expect(toBase64(big)).toBe(Buffer.from(big).toString('base64'));
  expect(fromUtf8(fromBase64(toBase64(toUtf8('Zoë 🚀'))))).toBe('Zoë 🚀');
  expect(fromUtf8(fromBase64('aGk\n='))).toBe('hi');
});

it('reads a V2 card, in JSON and inside a PNG', () => {
  const json = JSON.stringify(V2);
  for (const bytes of [toUtf8(json), toUtf8(`﻿${json}`), cardPng(tinyPng(), json)]) {
    const card = parseCard(bytes);
    expect(card).toMatchObject({
      name: 'Zoë 🚀',
      definition: 'A pilot.\n\nPersonality: Bold',
      greeting: 'Hi {{user}}',
      scenario: 'Space',
      systemPrompt: '{{original}} Be brief.',
    });
    expect(card.lorebook!.entries.map((e) => [e.content, e.enabled, e.always])).toEqual([
      ['First', false, true],
      ['Second', true, false],
    ]);
    expect(alternateGreetings(card.cardJson)).toEqual(['Yo']);
    expect(missingFields(card)).toEqual([]);
  }
});

it('reads V1 and V3 cards and prefers V3 in a picture with both', () => {
  expect(parseCard(toUtf8(JSON.stringify({ name: 'Old', description: 'd' })))).toMatchObject({ name: 'Old', definition: 'd', lorebook: null });
  const b64 = (o: object) => toBase64(toUtf8(JSON.stringify(o)));
  const png = writePngText(tinyPng(), { chara: b64({ name: 'Two' }), ccv3: b64({ spec: 'chara_card_v3', data: { name: 'Three' } }) });
  expect(parseCard(png).name).toBe('Three');
  expect(missingFields(parseCard(png))).toEqual(['personality', 'opening message', 'scenario']);
});

it('says what is wrong with other files', () => {
  expect(() => parseCard(toUtf8('not json'))).toThrow(/valid JSON/);
  expect(() => parseCard(toUtf8('[1]'))).toThrow(/character/);
  expect(() => parseCard(toUtf8('{"a":1}'))).toThrow(/no character name/);
  expect(() => parseCard(tinyPng())).toThrow(/no character inside/);
  expect(() => parseLorebook('{"a":1}', 'x.json')).toThrow(/isn't a lorebook/);
  expect(() => parseLorebook('{"entries":{}}', 'x.json')).toThrow(/no entries/);
});

it('writes pictures with correct checksums, replacing an older card', () => {
  const once = cardPng(tinyPng(), '{"name":"A"}');
  const twice = cardPng(once, '{"name":"B"}');
  expect(parseCard(twice).name).toBe('B');
  expect(Object.keys(readPngText(twice))).toEqual(['chara']);
  const buf = Buffer.from(twice);
  for (let at = 8; at < buf.length; ) {
    const length = buf.readUInt32BE(at);
    expect(buf.readUInt32BE(at + 8 + length)).toBe(crc32(buf.subarray(at + 4, at + 8 + length)));
    at += 12 + length;
  }
});

it('exports what was edited and keeps the fields this app does not use', () => {
  const imported = parseCard(toUtf8(JSON.stringify(V2)));
  const c = character({ definition: 'Edited', greeting: 'Hey', cardJson: imported.cardJson });
  const out = JSON.parse(buildCardJson(c, 'SP', imported.lorebook));
  expect(out.spec).toBe('chara_card_v2');
  expect(out.data).toMatchObject({ description: 'Edited', personality: '', first_mes: 'Hey', system_prompt: 'SP', creator: 'someone', tags: ['sf'] });
  const again = parseCard(toUtf8(JSON.stringify(out)));
  expect(again).toMatchObject({ definition: 'Edited', greeting: 'Hey' });
  expect(again.lorebook!.entries).toEqual(imported.lorebook!.entries);
  expect(JSON.parse(buildCardJson(c, '', null)).data.character_book).toBeUndefined();
});

it('lorebooks survive a round trip and open from World Info and cards', () => {
  const entries = [
    { name: 'Ship', keys: ['heron', 'ship'], content: 'A fact', enabled: true, always: false, extraJson: null },
    { name: '', keys: [], content: 'Always', enabled: false, always: true, extraJson: null },
  ];
  expect(parseLorebook(lorebookJson({ name: 'World', entries }), 'f.json')).toEqual({ name: 'World', author: '', info: '', entries });
  expect(parseLorebook('{"entries":{"0":{"key":"a, b","content":"c"}}}', 'My lore.json')).toMatchObject({
    name: 'My lore',
    entries: [{ keys: ['a', 'b'], enabled: true }],
  });
  expect(parseLorebook(JSON.stringify(V2), 'x.json').entries).toHaveLength(2);
  expect(parseLorebook(JSON.stringify({ spec: 'lorebook_v3', data: { name: 'N', entries: [{ keys: ['k'], content: 'c' }] } }), 'x').name).toBe('N');
});

it('edits secondary keywords and the reminder without touching the rest of the card', () => {
  const extra = JSON.stringify({ card: { secondary_keys: ['a'], selective: true, position: 'x', extensions: { selectiveLogic: 2, depth: 3 } } });
  expect(secondaryOf(extra)).toEqual({ keys: ['a'], rule: 'none', active: true });
  expect(JSON.parse(withSecondary(extra, ['b', 'c'])!)).toEqual({
    card: { secondary_keys: ['b', 'c'], selective: true, position: 'x', extensions: { selectiveLogic: 2, depth: 3 } },
  });
  expect(JSON.parse(withSecondary(extra, [])!).card).toEqual({ position: 'x', extensions: { selectiveLogic: 2, depth: 3 } });
  expect(withSecondary(null, ['b'])).toBe('{"world":{"keysecondary":["b"],"selective":true}}');
  expect(withSecondary(withSecondary(null, ['b']), [])).toBeNull();
  expect(secondaryOf('broken')).toMatchObject({ keys: [], active: false });

  expect(withReminder(null, ' ')).toBeNull();
  const card = withReminder('{"tags":["sea"],"post_history_instructions":"Old"}', 'New');
  expect(reminderOf(card)).toBe('New');
  expect(JSON.parse(buildCardJson({ name: 'A', cardJson: card } as Character, '', null)).data).toMatchObject({ tags: ['sea'], post_history_instructions: 'New' });
});

it('keeps the lorebook fields it does not use for the export', () => {
  const world = { key: ['king'], keysecondary: ['castle'], selective: true, probability: 0, depth: 2, position: 4, group: '', comment: 'Old name', content: 'c', order: 5 };
  const book = parseLorebook(JSON.stringify({ name: 'W', entries: { 0: { uid: 7, ...world } } }), 'w.json');
  book.entries[0] = { ...book.entries[0], name: 'New name', keys: ['queen'] };
  const { group: _, ...kept } = world;
  expect(JSON.parse(lorebookJson({ name: 'W', entries: book.entries })).entries[0]).toEqual({ ...kept, uid: 0, key: ['queen'], comment: 'New name', constant: false, order: 0, disable: false });
  // A card has other fields: only the secondary keywords carry over.
  const inCard = (entries: typeof book.entries) => JSON.parse(buildCardJson({ name: 'A', cardJson: null } as Character, '', { name: 'W', entries })).data.character_book.entries[0];
  expect(inCard(book.entries)).toMatchObject({ keys: ['queen'], secondary_keys: ['castle'], selective: true, extensions: {} });
  expect(inCard(book.entries)).not.toHaveProperty('position');

  const card = { keys: ['k'], secondary_keys: ['s'], selective: true, content: 'c', position: 'before_char', extensions: { depth: 3 } };
  const fromCard = parseLorebook(JSON.stringify({ data: { name: 'A', character_book: { entries: [card] } } }), 'x').entries;
  expect(inCard(fromCard)).toMatchObject(card);
  expect(JSON.parse(lorebookJson({ name: 'W', entries: fromCard })).entries[0]).toMatchObject({ keysecondary: ['s'], selective: true, position: 0 });
  // Nothing extra: nothing stored.
  expect(parseLorebook(lorebookJson({ name: 'W', entries: [{ name: '', keys: ['a'], content: 'c', enabled: true, always: false }] }), 'x').entries[0].extraJson).toBeNull();
});
