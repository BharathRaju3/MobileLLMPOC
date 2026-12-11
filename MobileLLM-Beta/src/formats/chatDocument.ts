/** A chat to read outside the app: as plain text, or as a page for a PDF. */
import { escapeHtml, markdownToHtml, withoutTags } from './html';

export interface ChatDocument {
  title: string;
  /** e.g. "Mira and Sam". */
  between: string;
  date: string;
  messages: { author: string; isUser: boolean; content: string; replyTo?: { author: string; text: string } }[];
}

export const chatText = (doc: ChatDocument): string => {
  const messages = doc.messages.map((m) => {
    const quote = m.replyTo ? `(in reply to ${m.replyTo.author}: "${m.replyTo.text}")\n` : '';
    return `${m.author}:\n${quote}${m.content}`;
  });
  return `${[doc.title, ...messages].join('\n\n')}\n`;
};

/** Nothing in it is live: HTML in a message is reduced to its words. */
export const chatPage = (doc: ChatDocument): string => `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${escapeHtml(doc.title)}</title><style>
@page{size:A4;margin:18mm 16mm}
body{font:11pt/1.45 sans-serif;color:#111;margin:0;overflow-wrap:anywhere}
h1{font-size:18pt;margin:0}.about{color:#666;margin:2pt 0 14pt}
.message{margin:0 0 11pt}.author{font-weight:700;color:#1b5fa8;break-after:avoid}.user .author{color:#555}
.message p,.message pre,.message blockquote{margin:2pt 0 5pt}.message h1,.message h2,.message h3{font-size:13pt;margin:5pt 0 2pt}
i{color:#555}pre{white-space:pre-wrap;border:1px solid #ccc;border-radius:4pt;padding:5pt;font-size:9.5pt}
blockquote,.quote{border-left:2pt solid #bbb;padding-left:6pt;margin-left:0;color:#555}.quote{font-size:9.5pt}
.item{display:flex;gap:6pt}hr{border:0;border-top:1px solid #ccc}
</style></head><body><h1>${escapeHtml(doc.title)}</h1><div class="about">${escapeHtml(doc.between)} · ${escapeHtml(doc.date)}</div>
${doc.messages
  .map(
    (m) => `<div class="message${m.isUser ? ' user' : ''}"><div class="author">${escapeHtml(m.author)}</div>${
      m.replyTo ? `<div class="quote">${escapeHtml(m.replyTo.author)}: ${escapeHtml(m.replyTo.text)}</div>` : ''
    }${markdownToHtml(withoutTags(m.content))}</div>`,
  )
  .join('\n')}
</body></html>`;
