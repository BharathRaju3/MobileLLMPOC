/**
 * Models offered for download. Public, ungated Hugging Face files
 * (litert-community). Sizes and SHA-256 come from the Hub's LFS metadata and
 * are verified while downloading (NFR #31 / #55); a corrupted or tampered file
 * is rejected before it is ever loaded.
 */
export interface CatalogModel {
  id: string;
  name: string;
  /** One line for a non-technical user. */
  blurb: string;
  url: string;
  sizeBytes: number;
  sha256: string;
  /** RAM the device needs to run it comfortably (library's published minimum). */
  minRamGb: number;
  license: string;
}

export const CATALOG: CatalogModel[] = [
  {
    id: 'gemma-4-e2b-it',
    name: 'Gemma 4 E2B',
    blurb: "Google's small Gemma 4. The best everyday pick for most phones.",
    url: 'https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it.litertlm',
    sizeBytes: 2588147712,
    sha256: '181938105e0eefd105961417e8da75903eacda102c4fce9ce90f50b97139a63c',
    minRamGb: 4,
    license: 'Apache 2.0',
  },
  {
    id: 'gemma-4-e4b-it',
    name: 'Gemma 4 E4B',
    blurb: 'Bigger Gemma 4: smarter answers, slower and needs more memory.',
    url: 'https://huggingface.co/litert-community/gemma-4-E4B-it-litert-lm/resolve/main/gemma-4-E4B-it.litertlm',
    sizeBytes: 3659530240,
    sha256: '0b2a8980ce155fd97673d8e820b4d29d9c7d99b8fa6806f425d969b145bd52e0',
    minRamGb: 6,
    license: 'Apache 2.0',
  },
  {
    id: 'lfm2.5-1.2b-instruct',
    name: 'LFM2.5 1.2B',
    blurb: 'Tiny and fast. Good for quick questions on older phones.',
    url: 'https://huggingface.co/litert-community/LFM2.5-1.2B-Instruct/resolve/main/LFM2.5-1.2B-Instruct_int4.litertlm',
    sizeBytes: 736015744,
    sha256: 'e904729a8a8a0160658cb7cd22992e270a0547c05cc45b08c47ece5c0e29425b',
    minRamGb: 3,
    license: 'LFM Open License',
  },
];

export function catalogModel(id: string): CatalogModel | undefined {
  return CATALOG.find((m) => m.id === id);
}
