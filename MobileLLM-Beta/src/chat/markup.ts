/**
 * Message formatting: the part of Markdown that models and character cards use.
 * **bold**, *italics and actions*, ~~struck~~, `code`, headings, lists, quotes,
 * code blocks and lines. Anything else stays as it was written, HTML included.
 */
export interface Span {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
}

export type Block =
  | { type: 'text' | 'quote' | 'code'; text: string }
  | { type: 'heading'; text: string; level: number }
  | { type: 'item'; text: string; marker: string; depth: number }
  | { type: 'rule' };

const FENCE = /^\s*```/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const ITEM = /^(\s*)([-*+•]|\d{1,3}[.)])\s+(\S.*)$/;

/**
 * "* She sighs.*": an action with a space after its first star, not a list item.
 * Only when those two are the line's only stars. A star without a partner is
 * shown as it was written: what the model wrote is never left out.
 */
const SPACED_ACTION = /^[^*]*[^\s*\\]\*$/;

export function parseBlocks(source: string): Block[] {
  const blocks: Block[] = [];
  /** Lines that follow directly belong to this block. */
  let open: Extract<Block, { text: string }> | null = null;
  let code: { type: 'code'; text: string } | null = null;
  /** List items that began with a star, at the start of the line. */
  const starred = new Set<Block>();
  const add = <B extends Block>(block: B): B => {
    blocks.push(block);
    return block;
  };

  for (const line of source.replace(/\r\n?/g, '\n').split('\n')) {
    if (FENCE.test(line)) {
      open = null;
      code = code ? null : add({ type: 'code', text: '' });
      continue;
    }
    if (code) {
      code.text += code.text ? `\n${line}` : line;
      continue;
    }
    if (!line.trim()) {
      open = null;
      continue;
    }
    const heading = HEADING.exec(line);
    const quote = QUOTE.exec(line);
    const item = ITEM.exec(line);
    if (heading) {
      open = null;
      add({ type: 'heading', level: heading[1].length, text: heading[2] });
    } else if (RULE.test(line)) {
      open = null;
      add({ type: 'rule' });
    } else if (quote) {
      if (open?.type === 'quote') open.text += `\n${quote[1]}`;
      else open = add({ type: 'quote', text: quote[1] });
    } else if (item) {
      const marker = /\d/.test(item[2]) ? item[2] : '•';
      const depth = Math.min(3, Math.floor(item[1].replace(/\t/g, '  ').length / 2));
      open = add({ type: 'item', marker, depth, text: item[3] });
      if (item[2] === '*' && depth === 0) starred.add(open);
    } else if (open?.type === 'text' || (open?.type === 'item' && /^\s{2,}/.test(line))) {
      open.text += `\n${open.type === 'item' ? line.trim() : line}`;
    } else {
      open = add({ type: 'text', text: line });
    }
  }
  return blocks.map((b) =>
    b.type === 'item' && starred.has(b) && SPACED_ACTION.test(b.text.trimEnd()) ? { type: 'text', text: `*${b.text.trimEnd()}` } : b,
  );
}

const isSpace = (ch: string | undefined) => ch === undefined || /\s/.test(ch);
/** Next to one of these, a mark is part of the word or sum: 2*3*4, snake_case. */
const joins = (mark: string, ch: string | undefined) =>
  ch !== undefined && (mark === '_' ? /[\p{L}\p{N}_]/u : /[A-Za-z0-9]/).test(ch);

function runLength(text: string, at: number): number {
  let end = at + 1;
  while (text[end] === text[at]) end++;
  return end - at;
}
const canOpen = (text: string, at: number, run: number) => !isSpace(text[at + run]) && !joins(text[at], text[at - 1]);
const canClose = (text: string, at: number, run: number) => !isSpace(text[at - 1]) && !joins(text[at], text[at + run]);

/** Where a code span that starts at `at` ends, or -1. */
function codeEnd(text: string, at: number, run: number): number {
  for (let i = at + run; i < text.length; ) {
    if (text[i] !== '`') i++;
    else {
      const closing = runLength(text, i);
      if (closing === run) return i;
      i += closing;
    }
  }
  return -1;
}

/** Where the mark of `size` characters that opened before `from` closes, or -1. */
function closeOf(text: string, mark: string, size: number, from: number): number {
  let inner = false; // the other size is open inside: **a *b***
  for (let i = from; i < text.length; ) {
    if (text[i] === '\\') i += 2;
    else if (text[i] === '`') {
      const run = runLength(text, i);
      const end = codeEnd(text, i, run);
      i = end < 0 ? i + run : end + run;
    } else if (text[i] !== mark) i++;
    else {
      const run = runLength(text, i);
      const closes = canClose(text, i, run);
      if (closes && run === 3 && size < 3) return inner ? i + 3 - size : i;
      if (closes && run === size) return i;
      if (size < 3 && run === 3 - size) inner = inner ? !closes : canOpen(text, i, run);
      i += run;
    }
  }
  return -1;
}

/**
 * The styled pieces of one block's text. `writing`: the text is still being
 * written, so a mark without an end yet counts for everything after it.
 */
export function parseSpans(text: string, writing = false, style: Omit<Span, 'text'> = {}): Span[] {
  const spans: Span[] = [];
  let plain = '';
  const flush = () => {
    if (plain) spans.push({ ...style, text: plain });
    plain = '';
  };
  /** Marks that have no end from here on, so a text full of them isn't searched again and again. */
  const endless = new Set<string>();

  for (let i = 0; i < text.length; ) {
    const ch = text[i];
    if (ch === '\\' && /[\\`*_~#>[\]().!+-]/.test(text[i + 1] ?? '')) {
      plain += text[i + 1];
      i += 2;
      continue;
    }
    if (ch !== '`' && ch !== '*' && ch !== '_' && ch !== '~') {
      plain += ch;
      i++;
      continue;
    }
    const run = runLength(text, i);
    if (ch === '`') {
      const end = endless.has(ch + run) ? -1 : codeEnd(text, i, run);
      if (end < 0) {
        endless.add(ch + run);
        plain += text.slice(i, i + run);
        i += run;
      } else {
        flush();
        spans.push({ ...style, code: true, text: text.slice(i + run, end).trim() || text.slice(i + run, end) });
        i = end + run;
      }
      continue;
    }
    let size = 0;
    let end = -1;
    // A mark inside its own style changes nothing, and this keeps the nesting three deep.
    const adds = ch === '~' ? run === 2 && !style.strike : run === 1 ? !style.italic : run === 2 ? !style.bold : !style.bold && !style.italic;
    if (adds && run <= 3 && canOpen(text, i, run)) {
      const find = (n: number) => {
        const at = endless.has(ch + n) ? -1 : closeOf(text, ch, n, i + n);
        if (at < 0) endless.add(ch + n);
        return at;
      };
      size = run;
      end = find(run);
      if (end < 0 && run === 3) {
        // Two marks that end apart, ***a** b*: the one that ends last is the outer one.
        const [one, two] = [find(1), find(2)];
        end = Math.max(one, two);
        size = end === -1 ? 3 : one > two ? 1 : 2;
      }
      if (end < 0 && writing) end = text.length;
    }
    if (end < 0) {
      plain += text.slice(i, i + run);
      i += run;
      continue;
    }
    flush();
    const inside = {
      ...style,
      ...(ch === '~' ? { strike: true } : { ...(size >= 2 && { bold: true }), ...(size !== 2 && { italic: true }) }),
    };
    spans.push(...parseSpans(text.slice(i + size, end), writing && end === text.length, inside));
    i = end + size;
  }
  flush();
  return spans;
}

/** The words without the marks, for a preview. */
export const plainText = (source: string): string =>
  parseBlocks(source)
    .map((b) => (b.type === 'rule' ? '' : b.type === 'code' ? b.text : parseSpans(b.text).map((s) => s.text).join('')))
    .filter(Boolean)
    .join('\n');
