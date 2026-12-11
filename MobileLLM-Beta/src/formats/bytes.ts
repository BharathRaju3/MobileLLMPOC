/** Base64 and UTF-8 for files read and written through expo-file-system. Pure, so it is unit-tested. */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const VALUES = new Int16Array(128).fill(-1);
for (let i = 0; i < 64; i++) VALUES[ALPHABET.charCodeAt(i)] = i;
VALUES['-'.charCodeAt(0)] = 62; // the URL-safe alphabet
VALUES['_'.charCodeAt(0)] = 63;

export function fromBase64(text: string): Uint8Array {
  const out = new Uint8Array(Math.floor((text.length * 3) / 4));
  let n = 0;
  let bits = 0;
  let held = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const value = code < 128 ? VALUES[code] : -1;
    if (value < 0) continue; // padding and line breaks
    held = ((held << 6) | value) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[n++] = (held >> bits) & 0xff;
    }
  }
  return out.slice(0, n);
}

export function toBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  let chunk = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : null;
    const c = i + 2 < bytes.length ? bytes[i + 2] : null;
    chunk +=
      ALPHABET[a >> 2] +
      ALPHABET[((a & 3) << 4) | ((b ?? 0) >> 4)] +
      (b === null ? '=' : ALPHABET[((b & 15) << 2) | ((c ?? 0) >> 6)]) +
      (c === null ? '=' : ALPHABET[c & 63]);
    if (chunk.length > 8192) {
      parts.push(chunk);
      chunk = '';
    }
  }
  return parts.join('') + chunk;
}

export const fromUtf8 = (bytes: Uint8Array): string => new TextDecoder().decode(bytes).replace(/^﻿/, '');
export const toUtf8 = (text: string): Uint8Array => new TextEncoder().encode(text);
