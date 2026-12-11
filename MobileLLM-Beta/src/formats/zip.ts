/** ZIP files: reading ones from strangers with care, and writing big ones piece by piece. */
import { strToU8, unzipSync, Zip, ZipDeflate, ZipPassThrough } from 'fflate';

import { FormatError } from './cards';

const MAX_FILES = 500;
const MAX_FILE_BYTES = 20 * 1024 * 1024;

export const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4;

export interface ZipEntry {
  /** Without the folders. */
  name: string;
  read: () => Uint8Array;
}

/** The files in a ZIP that can be a card or a lorebook. Each is only unpacked when it is read. */
export function zipEntries(zip: Uint8Array): ZipEntry[] {
  const found: string[] = [];
  const wanted = (path: string, size: number) => {
    const name = path.split('/').at(-1)!;
    return /\.(json|png)$/i.test(name) && !name.startsWith('.') && !path.startsWith('__MACOSX/') && size <= MAX_FILE_BYTES;
  };
  try {
    unzipSync(zip, {
      filter: (f) => {
        if (wanted(f.name, f.originalSize)) found.push(f.name);
        return false;
      },
    });
  } catch {
    throw new FormatError("This ZIP file can't be read. It may be damaged.");
  }
  if (found.length > MAX_FILES) throw new FormatError(`This ZIP file has more than ${MAX_FILES} characters and lorebooks. Split it up.`);
  return found.map((path) => ({
    name: path.split('/').at(-1)!,
    read: () => {
      try {
        const bytes = unzipSync(zip, { filter: (f) => f.name === path && wanted(f.name, f.originalSize) })[path];
        if (bytes) return bytes;
      } catch {
        // Said below.
      }
      throw new FormatError("It can't be unpacked.");
    },
  }));
}

/** Writes a ZIP through `write`, so it never has to be in memory as a whole. */
export function zipWriter(write: (bytes: Uint8Array) => void): { add: (name: string, content: string | Uint8Array) => void; finish: () => void } {
  let failed: Error | null = null;
  const zip = new Zip((error, chunk) => {
    if (error) failed = error;
    else if (chunk.length) write(chunk);
  });
  const used = new Set<string>();
  return {
    add(name, content) {
      const dot = name.lastIndexOf('.');
      let free = name;
      // Windows and Android folders don't tell "Mira" from "mira".
      for (let n = 2; used.has(free.toLowerCase()); n++) free = `${name.slice(0, dot)} (${n})${name.slice(dot)}`;
      used.add(free.toLowerCase());
      // Pictures and PDFs are packed already.
      const file = typeof content === 'string' ? new ZipDeflate(free, { level: 6 }) : new ZipPassThrough(free);
      zip.add(file);
      file.push(typeof content === 'string' ? strToU8(content) : content, true);
      if (failed) throw failed;
    },
    finish() {
      zip.end();
      if (failed) throw failed;
    },
  };
}
