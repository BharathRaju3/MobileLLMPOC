/**
 * HTML in messages and creator notes, made ready for modules/html-view, and
 * Markdown as HTML for a PDF.
 *
 * It comes from strangers. What keeps it harmless is the viewer: no scripts, no
 * network, no files, no way to another page. The page's own policy below says
 * the same once more, and tags that could only do harm are taken out.
 */
import { parseBlocks, parseSpans } from '@/chat/markup';

/** Tags that make text worth the viewer. Cards also write <user>, <bot> and <START>, which aren't HTML. */
const RICH =
  /<(?:div|p|span|font|center|img|table|tr|td|ul|ol|li|h[1-6]|hr|style|details|summary|section|article|header|footer|blockquote|pre|a|small|big|sup|sub|mark|figure|svg)(?=[\s/>])[^<>]*>/i;
/** Tags our own formatting can show. */
const SIMPLE: [RegExp, string][] = [
  [/<br\s*\/?>/gi, '\n'],
  [/<\/?(?:b|strong)>/gi, '**'],
  [/<\/?(?:i|em)>/gi, '*'],
  [/<\/?(?:s|del|strike)>/gi, '~~'],
];
const CODE = /```[\s\S]*?(?:```|$)|`[^`\n]+`/g;

/** Whether `text` needs the viewer. HTML shown as code doesn't. */
export const hasHtml = (text: string): boolean => text.includes('<') && RICH.test(text.replace(CODE, ''));

/** <b>, <i>, <br> and the like as the marks they stand for. Code stays as it is. */
export function simpleTags(text: string): string {
  if (!text.includes('<')) return text;
  let out = '';
  let from = 0;
  const convert = (part: string) => SIMPLE.reduce((t, [tag, mark]) => t.replace(tag, mark), part);
  for (const code of text.matchAll(CODE)) {
    out += convert(text.slice(from, code.index)) + code[0];
    from = code.index + code[0].length;
  }
  return out + convert(text.slice(from));
}

export const escapeHtml = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const HARMFUL = 'script|iframe|frame|frameset|object|embed|applet|form|portal|template';
const withoutHarmful = (html: string): string =>
  html
    .replace(new RegExp(`<(${HARMFUL})\\b[^>]*>[\\s\\S]*?</\\1\\s*>`, 'gi'), (whole, tag: string) =>
      // A form's fields do nothing, but the text around them may be worth reading.
      tag.toLowerCase() === 'form' ? whole.replace(/<\/?form\b[^>]*>/gi, '') : '',
    )
    .replace(new RegExp(`</?(?:${HARMFUL}|meta|link|base)\\b[^>]*>`, 'gi'), '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, (m, at: number, all: string) =>
      all.lastIndexOf('<', at) > all.lastIndexOf('>', at) ? '' : m,
    );

/** The viewer grows with the page, so a page that grows with the viewer would never end. */
const fixedHeights = (css: string): string => css.replace(/(\d*\.?\d+)[dsl]?v(?:h|max|min|b)\b/gi, (_, n: string) => `${(Number(n) * 6.4).toFixed(1)}px`);

/** Stand-ins for tags while the text around them is formatted: private characters, so no text has them. */
const OPEN = '';
const CLOSE = '';
const HELD = /(\d+)/g;
const BLOCK_TAG =
  /^<\/?(?:div|p|center|table|thead|tbody|tfoot|tr|td|th|caption|colgroup|col|ul|ol|li|dl|dt|dd|h[1-6]|hr|style|details|summary|section|article|aside|main|nav|header|footer|blockquote|pre|figure|figcaption|svg|g|path|rect|circle|html|head|body|title|!)/i;

/** What the held tags turn back into, and which of them start a line of their own. */
interface Held {
  html: (n: number) => string;
  isBlock: (n: number) => boolean;
}
const NOTHING_HELD: Held = { html: () => '', isBlock: () => false };

/** Formatted text as HTML, with its line breaks, except next to a tag that breaks the line anyway. */
function inline(text: string, held: Held): string {
  const breaks = (t: string) =>
    t.replace(/(\uE000(\d+)\uE001)?\n(?=\uE000(\d+)\uE001|)/g, (_, tag: string | undefined, before?: string, after?: string) => {
      const beside = (before !== undefined && held.isBlock(Number(before))) || (after !== undefined && held.isBlock(Number(after)));
      return `${tag ?? ''}${beside ? '' : '<br>'}\n`;
    });
  return parseSpans(text)
    .map((s) => {
      const html = breaks(escapeHtml(s.text)).replace(HELD, (_, n: string) => held.html(Number(n)));
      if (s.code) return `<code>${html}</code>`;
      const marks = [s.bold && 'b', s.italic && 'i', s.strike && 's'].filter(Boolean);
      return marks.reduceRight<string>((inner, m) => `<${m}>${inner}</${m}>`, html);
    })
    .join('');
}

function blocksToHtml(source: string, held: Held = NOTHING_HELD): string {
  let out = '';
  // Whether what was written last is bare text, which a paragraph after it would run into.
  let bare = false;
  for (const b of parseBlocks(source)) {
    if (b.type === 'text') {
      const tags = [...b.text.matchAll(HELD)];
      const isBlock = (m: RegExpMatchArray | undefined) => m !== undefined && held.isBlock(Number(m[1]));
      if (tags.some(isBlock)) {
        // Around a tag like <div>, a paragraph of our own would break what it belongs to.
        const text = b.text.trim();
        const last = tags.at(-1);
        if (bare && !(text.startsWith(OPEN) && isBlock(tags[0]))) out += '<br><br>\n';
        out += `${inline(text, held)}\n`;
        bare = !(text.endsWith(CLOSE) && isBlock(last));
        continue;
      }
    }
    bare = false;
    if (b.type === 'rule') out += '<hr>\n';
    else if (b.type === 'code') out += `<pre>${escapeHtml(b.text).replace(HELD, (_, n: string) => escapeHtml(held.html(Number(n))))}</pre>\n`;
    else {
      const html = inline(b.text, held);
      if (b.type === 'heading') out += `<h${b.level}>${html}</h${b.level}>\n`;
      else if (b.type === 'quote') out += `<blockquote>${html}</blockquote>\n`;
      else if (b.type === 'item') out += `<div class="item" style="margin-left:${b.depth * 16}px"><span>${escapeHtml(b.marker)}</span><div>${html}</div></div>\n`;
      else out += `<p>${html}</p>\n`;
    }
  }
  return out.trimEnd();
}

/** Markdown as HTML. Tags in it are shown as text. */
export const markdownToHtml = (source: string): string => blocksToHtml(source.replace(/[]/g, ''));

/** Only the words. For a preview, and for what can't show HTML. */
export function withoutTags(text: string): string {
  if (!hasHtml(text)) return simpleTags(text);
  return withoutHarmful(text)
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<style\b[\s\S]*?(?:<\/style\s*>|$)/gi, '')
    .replace(/<br\s*\/?>|<\/(?:div|p|li|tr|h[1-6]|summary|blockquote)\s*>/gi, '\n')
    .replace(/<\/?[a-z][^<>]*>/gi, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, '&')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The servers pictures would come from. Empty when there are none, or they are part of the text. */
export function pictureHosts(html: string): string[] {
  const hosts = new Set<string>();
  for (const m of html.matchAll(/(?:\bsrc\s*=\s*["']?|\bsrcset\s*=\s*["']?|\burl\(\s*["']?|!\[[^\]]*\]\(\s*)https?:\/\/([^/\s"'()<>?#]+)/gi)) {
    hosts.add(m[1].replace(/^.*@/, '').toLowerCase());
  }
  return [...hosts];
}

export interface PageColors {
  text: string;
  secondary: string;
  link: string;
  line: string;
}

/** A page for the viewer: HTML and Markdown mixed, as roleplay apps write it. `pictures`: from the internet too. */
export function htmlPage(source: string, colors: PageColors, pictures: boolean): string {
  const held: string[] = [];
  const hold = (html: string) => `${OPEN}${held.push(html) - 1}${CLOSE}`;
  // Code first: what is inside is text, whatever it looks like.
  const codes: string[] = [];
  const body = source
    .replace(/[]/g, '')
    .replace(CODE, (code) => `${codes.push(code) - 1}`);
  const text = withoutHarmful(body)
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<style\b[^>]*>[\s\S]*?(?:<\/style\s*>|$)/gi, (css) => hold(/<\/style\s*>$/i.test(css) ? fixedHeights(css) : `${fixedHeights(css)}</style>`))
    // Its line breaks are shown as they are.
    .replace(/<pre\b[^>]*>[\s\S]*?<\/pre\s*>/gi, (pre) => hold(pre.replace(/\uE002(\d+)\uE002/g, (_, n: string) => escapeHtml(codes[Number(n)]))))
    .replace(/!\[([^\]\n]*)\]\(\s*(https?:\/\/[^\s()]+)[^)\n]*\)/g, (_, alt: string, url: string) => hold(`<img src="${escapeHtml(url)}" alt="${escapeHtml(alt)}">`))
    .replace(/<\/?[a-z][a-z0-9-]*(?:\s(?:"[^"]*"|'[^']*'|[^'">])*)?\/?>/gi, (tag) => (/^<\/?(?:user|bot|char|start)>/i.test(tag) ? tag : hold(fixedHeights(tag))))
    .replace(/(\d+)/g, (_, n: string) => codes[Number(n)]);
  // Entities in the text are the writer's: &amp; is an ampersand, not five letters.
  const html = blocksToHtml(text, {
    html: (n) => held[n] ?? '',
    isBlock: (n) => BLOCK_TAG.test(held[n] ?? ''),
  }).replace(/&amp;(#?\w{1,10};)/g, '&$1');
  const policy = `default-src 'none'; style-src 'unsafe-inline'; img-src data:${pictures ? ' https: http:' : ''}; font-src data:; base-uri 'none'; form-action 'none'`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><style>
html,body{margin:0;padding:0;background:transparent;height:auto!important;min-height:0!important}
body{color:${colors.text};font:16px/1.45 sans-serif;overflow-wrap:anywhere}
p{margin:0 0 8px}i{color:${colors.secondary}}a{color:${colors.link}}hr{border:0;border-top:1px solid ${colors.line}}
img,svg,video{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap;border:1px solid ${colors.line};border-radius:8px;padding:8px;margin:0 0 8px}
blockquote{margin:0 0 8px;padding-left:8px;border-left:3px solid ${colors.line}}.item{display:flex;gap:8px}
</style></head><body>${html}</body></html>`;
}
