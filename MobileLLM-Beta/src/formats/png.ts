/**
 * Text hidden in a PNG picture: how roleplay apps share characters as images.
 * A PNG is a signature and then chunks: length, type, data, CRC-32.
 */
const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function latin1(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 4096) parts.push(String.fromCharCode(...bytes.subarray(i, i + 4096)));
  return parts.join('');
}

function fromLatin1(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
  return out;
}

export const isPng = (bytes: Uint8Array) => SIGNATURE.every((b, i) => bytes[i] === b);

interface Chunk {
  type: string;
  data: Uint8Array;
  /** The whole chunk, as it is in the file. */
  raw: Uint8Array;
}

function chunksOf(png: Uint8Array): Chunk[] {
  if (!isPng(png)) throw new Error('This is not a PNG picture.');
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const chunks: Chunk[] = [];
  let at = SIGNATURE.length;
  while (at + 12 <= png.length) {
    const length = view.getUint32(at);
    const end = at + 12 + length;
    if (end > png.length) break; // cut off
    chunks.push({
      type: latin1(png.subarray(at + 4, at + 8)),
      data: png.subarray(at + 8, at + 8 + length),
      raw: png.subarray(at, end),
    });
    at = end;
  }
  return chunks;
}

/** The uncompressed text entries, by lower-case keyword. */
export function readPngText(png: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {};
  for (const { type, data } of chunksOf(png)) {
    if (type !== 'tEXt') continue;
    const zero = data.indexOf(0);
    if (zero > 0) out[latin1(data.subarray(0, zero)).toLowerCase()] = latin1(data.subarray(zero + 1));
  }
  return out;
}

function textChunk(keyword: string, value: string): Uint8Array {
  const body = fromLatin1(`tEXt${keyword}\0${value}`); // type and data: what the CRC covers
  const chunk = new Uint8Array(body.length + 8);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, body.length - 4);
  chunk.set(body, 4);
  view.setUint32(4 + body.length, crc32(body));
  return chunk;
}

/** The same picture with `entries` as its only text (each value must be Latin-1, e.g. base64). */
export function writePngText(png: Uint8Array, entries: Record<string, string>): Uint8Array {
  const kept = chunksOf(png).filter((c) => c.type !== 'tEXt');
  const end = kept.findIndex((c) => c.type === 'IEND');
  if (end < 0) throw new Error('This picture is damaged.');
  const pieces = [
    Uint8Array.from(SIGNATURE),
    ...kept.slice(0, end).map((c) => c.raw),
    ...Object.entries(entries).map(([keyword, value]) => textChunk(keyword, value)),
    kept[end].raw,
  ];
  const out = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of pieces) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
