/** HTML from strangers, and chats as documents. The viewer's own locks are native code, and need a phone. */
import { chatPage, chatText, type ChatDocument } from '@/formats/chatDocument';
import { hasHtml, htmlPage, markdownToHtml, pictureHosts, simpleTags, withoutTags } from '@/formats/html';

const COLORS = { text: '#000', secondary: '#555', link: '#00f', line: '#ccc' };
const body = (source: string, pictures = false) => /<body>([\s\S]*)<\/body>/.exec(htmlPage(source, COLORS, pictures))![1];

it('knows HTML from text that only looks like it', () => {
  for (const html of ['<div>a</div>', 'Hi <span style="color:red">you</span>', '<img src="x">', '<details><summary>a</summary>b</details>', '<p>']) expect(hasHtml(html)).toBe(true);
  for (const text of ['a < b > c', '<user> says', '<START>', '<b>hi</b><br>', '```html\n<div>a</div>\n```', 'use `<div>` here', 'i <3 p', '<pretend>', '<think>']) expect(hasHtml(text)).toBe(false);
  expect(simpleTags('<b>Hi</b><br><em>you</em> `<b>`')).toBe('**Hi**\n*you* `<b>`');
});

it('mixes HTML with Markdown, and keeps the structure', () => {
  expect(body('<div class="card">\n**Name:** Mira\n\n*smiles*\n</div>')).toBe('<div class="card">\n<b>Name:</b> Mira\n<br><br>\n<i>smiles</i>\n</div>');
  expect(body('<div>one\ntwo</div>\n\nthree')).toBe('<div>one<br>\ntwo</div>\n<p>three</p>');
  expect(body('a\n<span\nclass="x">b</span>')).toBe('<p>a<br>\n<span\nclass="x">b</span></p>');
  expect(body('<pre>1\n2</pre>')).toBe('<pre>1\n2</pre>');
  expect(body('Tom &amp; Jerry <span>2 < 3</span>')).toBe('<p>Tom &amp; Jerry <span>2 &lt; 3</span></p>');
  expect(body('<span title="a > b">x</span>')).toBe('<p><span title="a > b">x</span></p>');
  expect(body('<p>hi</p>\n```\n<div onclick="x()">\n```')).toContain('<pre>&lt;div onclick=&quot;x()&quot;&gt;</pre>');
  expect(body('<div><user> and <bot></div>')).toContain('&lt;user&gt; and &lt;bot&gt;');
  expect(body('<style>.a *{color:red}\n\n.b{margin:1px}</style><div class="a">x</div>')).toContain('<style>.a *{color:red}\n\n.b{margin:1px}</style>');
});

it('takes out what could do harm', () => {
  for (const bad of [
    '<script>alert(1)</script><p>x</p>',
    '<SCRIPT src=//e.com/x></SCRIPT ><p>x</p>',
    '<p onclick="steal()" ONLOAD=go>x</p>',
    '<iframe src="https://e.com"></iframe><p>x</p>',
    '<meta http-equiv="refresh" content="0;url=https://e.com"><p>x</p>',
    '<base href="https://e.com"><link rel=stylesheet href="https://e.com/a.css"><p>x</p>',
    '<form action="https://e.com"><p>x</p></form>',
  ]) {
    const page = body(bad);
    expect(page).not.toMatch(/script|iframe|<meta|<base|<link|<form|onclick|onload|e\.com/i);
    expect(page).toContain('x');
  }
  // Words that only look like an attribute stay.
  expect(body('<p>turn it on = yes, once = done</p>')).toContain('on = yes, once = done');
});

it('says no to the internet until pictures are allowed, and never to scripts', () => {
  const policy = (pictures: boolean) => /Content-Security-Policy" content="([^"]*)"/.exec(htmlPage('<p>x</p>', COLORS, pictures))![1];
  expect(policy(false)).toContain("default-src 'none'");
  expect(policy(false)).not.toContain('http');
  expect(policy(true)).toContain('img-src data: https:');
  expect(policy(true)).not.toContain('script-src');
  // The policy comes before anything of the writer's.
  const page = htmlPage('</style></head><img src="https://e.com/a.png">', COLORS, false);
  expect(page.indexOf('Content-Security-Policy')).toBeLessThan(page.indexOf('e.com'));
  expect(pictureHosts('<img src="https://a.com/1.png"><div style="background:url(http://B.org/x)"> ![x](https://c.net/y.gif) <img src="data:image/png;base64,AA">')).toEqual(['a.com', 'b.org', 'c.net']);
});

it('has no heights that depend on the viewer', () => {
  expect(body('<div style="min-height:100vh;width:50vw">x</div>')).toContain('min-height:640.0px;width:50vw');
  expect(body('<p>100vh is a unit</p>')).toContain('100vh is a unit');
});

it('reduces HTML to its words', () => {
  expect(withoutTags('<style>a{}</style><div>One</div><p>Two &amp; <b>three</b></p><script>x</script>')).toBe('One\nTwo & three');
  expect(withoutTags('plain *text*')).toBe('plain *text*');
});

it('stays fast on hostile text', () => {
  const started = Date.now();
  for (const piece of ['<div ', '<', '<!--', '<style>', '<script>', '<p a="', '</div>', ' on', '![](', '<p>*a ', '```', '1', ' onx=', '<form>']) {
    const text = `<p>${piece.repeat(5000)}`;
    hasHtml(text);
    pictureHosts(text);
    withoutTags(text);
    htmlPage(text, COLORS, true);
  }
  expect(Date.now() - started).toBeLessThan(6000);
});

const DOC: ChatDocument = {
  title: 'The <Isles>',
  between: 'Mira and Sam',
  date: '12 Dec 2026',
  messages: [
    { author: 'Mira', isUser: false, content: '*nods* **Aye.**\n<script>x</script><div onclick="y">Land</div>' },
    { author: 'Sam', isUser: true, content: '- a\n- b', replyTo: { author: 'Mira', text: 'Aye & "so"' } },
  ],
};

it('writes a chat as a page with nothing live in it, and as text', () => {
  const page = chatPage(DOC);
  expect(page).toContain('<h1>The &lt;Isles&gt;</h1>');
  expect(page).toContain('<i>nods</i> <b>Aye.</b>');
  expect(page).toContain('Land');
  expect(page).not.toMatch(/<script|onclick/);
  expect(page).toContain('Mira: Aye &amp; &quot;so&quot;');
  expect(chatText(DOC)).toContain('Sam:\n(in reply to Mira: "Aye & "so"")\n- a\n- b\n');
  expect(markdownToHtml('<b>x</b>')).toBe('<p>&lt;b&gt;x&lt;/b&gt;</p>');
});
