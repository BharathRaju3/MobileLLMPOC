import { parseBlocks, parseSpans, plainText, type Span } from '@/chat/markup';

/** Spans as short text: b, i, s and c for the styles. */
const spans = (text: string, writing = false) =>
  parseSpans(text, writing).map((s: Span) => {
    const style = `${s.bold ? 'b' : ''}${s.italic ? 'i' : ''}${s.strike ? 's' : ''}${s.code ? 'c' : ''}`;
    return style ? `${style}:${s.text}` : s.text;
  });

it('styles bold, actions, code and struck text', () => {
  expect(spans('*She looks up.* "Hello," she says.')).toEqual(['i:She looks up.', ' "Hello," she says.']);
  expect(spans('**bold** and __bold__ and _so_')).toEqual(['b:bold', ' and ', 'b:bold', ' and ', 'i:so']);
  expect(spans('***both*** ~~gone~~ `a*b*c`')).toEqual(['bi:both', ' ', 's:gone', ' ', 'c:a*b*c']);
  expect(spans('``a ` b``')).toEqual(['c:a ` b']);
  expect(spans('*an action\nover two lines*')).toEqual(['i:an action\nover two lines']);
  expect(spans('他*笑*了')).toEqual(['他', 'i:笑', '了']);
});

it('nests', () => {
  expect(spans('*He says **no** again*')).toEqual(['i:He says ', 'bi:no', 'i: again']);
  expect(spans('**a *b***')).toEqual(['b:a ', 'bi:b']);
  expect(spans('*a **b***')).toEqual(['i:a ', 'bi:b']);
  expect(spans('***a** b*')).toEqual(['bi:a', 'i: b']);
  expect(spans('***a* b**')).toEqual(['bi:a', 'b: b']);
});

it('leaves everything that is not a mark alone', () => {
  for (const text of ['2*3*4 = 24', 'a * b * c', 'snake_case_name', 'five stars *****', '* not closed', '*open', '**', '~5 minutes', '<b>hi</b> &amp;', '`open']) {
    expect(spans(text)).toEqual([text]);
  }
  expect(spans('\\*not an action\\*')).toEqual(['*not an action*']);
  expect(spans('C:\\new')).toEqual(['C:\\new']);
});

it('styles what is still being written', () => {
  expect(spans('Hi. *She loo', true)).toEqual(['Hi. ', 'i:She loo']);
  expect(spans('*a **b', true)).toEqual(['i:a ', 'bi:b']);
  expect(spans('done *x* **', true)).toEqual(['done ', 'i:x', ' **']);
});

it('splits a message into blocks', () => {
  const text = '# Title #\nFirst line\nsecond\n\nNew\n- one\n  more\n  - deep\n2. two\n> said\n> so\n---\n```js\na  = *1*\n\n# b\n```\nend';
  expect(parseBlocks(text)).toEqual([
    { type: 'heading', level: 1, text: 'Title' },
    { type: 'text', text: 'First line\nsecond' },
    { type: 'text', text: 'New' },
    { type: 'item', marker: '•', depth: 0, text: 'one\nmore' },
    { type: 'item', marker: '•', depth: 1, text: 'deep' },
    { type: 'item', marker: '2.', depth: 0, text: 'two' },
    { type: 'quote', text: 'said\nso' },
    { type: 'rule' },
    { type: 'code', text: 'a  = *1*\n\n# b' },
    { type: 'text', text: 'end' },
  ]);
  expect(parseBlocks('*smiles*\n**Note:** x\n#hashtag\n1984. A year')).toHaveLength(1);
  expect(parseBlocks('```\nstill writing')).toEqual([{ type: 'code', text: 'still writing' }]);
  expect(parseBlocks(' \n\n')).toEqual([]);
});

it('shows an action with a space after its first star as an action', () => {
  expect(parseBlocks('* She sighs.*\nHello.\n* She leaves*')).toEqual([
    { type: 'text', text: '*She sighs.*' },
    { type: 'text', text: 'Hello.' },
    { type: 'text', text: '*She leaves*' },
  ]);
  expect(spans('*She sighs.*')).toEqual(['i:She sighs.']);
});

it('keeps a star without a partner, and lists as lists', () => {
  for (const text of ['**Title:** It ends.*', '*She sighs.*', '**Title:** *It ends.*', 'so.\\*', '`a.*`', 'It ends. *', 'five stars *****', '2*3', 'one']) {
    expect(parseBlocks(`* ${text}`)).toEqual([{ type: 'item', marker: '•', depth: 0, text }]);
  }
  expect(parseBlocks('- It ends.*')).toEqual([{ type: 'item', marker: '•', depth: 0, text: 'It ends.*' }]);
  expect(plainText('* **Title:** It ends.*')).toBe('Title: It ends.*');
});

it('loses no words and stays fast on hostile text', () => {
  expect(plainText('# A\n\n*b* **c**\n- d')).toBe('A\nb c\nd');
  const started = Date.now();
  for (const piece of ['*a ', '**a *b ', '`', '` `` ', '***a', '_a* ', '[', '\\', '*a* ', '> ', '~~a ', '* *a.*\n', '* a.* *b.*']) {
    parseBlocks(piece.repeat(3000)).forEach((b) => b.type !== 'rule' && parseSpans(b.text, true));
  }
  expect(Date.now() - started).toBeLessThan(2000);
});
