/**
 * "Will this run on my phone?" (PRD story 2 and US-44, NFR #22 / #23).
 * Pure functions so they are unit-tested; the UI only renders the verdicts.
 */

export type Rating = 'optimal' | 'good' | 'poor' | 'unsupported';

export interface DeviceSpecs {
  totalRamBytes: number;
  /** e.g. ['arm64-v8a', 'armeabi-v7a'] */
  cpuArchitectures: string[];
  isEmulator: boolean;
}

export interface Compatibility {
  rating: Rating;
  /** What the user should expect, in plain words. */
  summary: string;
}

const GiB = 1024 ** 3;

/** RAM an imported model probably needs: weights plus working memory. */
export function estimateMinRamGb(fileSizeBytes: number): number {
  return Math.ceil((fileSizeBytes * 1.5) / GiB + 1);
}

export function rateModel(device: DeviceSpecs, minRamGb: number): Compatibility {
  if (!device.cpuArchitectures.includes('arm64-v8a')) {
    return {
      rating: 'unsupported',
      summary: device.isEmulator
        ? 'Models only run on a real ARM phone, not on this emulator.'
        : 'This phone’s processor is not supported (needs 64-bit ARM).',
    };
  }
  const ratio = device.totalRamBytes / (minRamGb * GiB);
  if (ratio >= 2) return { rating: 'optimal', summary: 'Runs smoothly on your phone.' };
  if (ratio >= 1.5) return { rating: 'good', summary: 'Runs well. Close other apps for the best speed.' };
  if (ratio >= 1)
    return {
      rating: 'poor',
      summary:
        'Will run, but slowly, and may close other apps. Smaller models keep getting better, so a lighter one may serve you well today.',
    };
  return {
    rating: 'unsupported',
    summary: 'Needs more memory than your phone has. Lighter models are coming quickly; try a smaller one for now.',
  };
}

export type StorageVerdict =
  | { kind: 'ok' }
  /** Fits, but leaves little room (less than 2x the model size free, NFR #22). Ask first. */
  | { kind: 'tight'; message: string }
  /** Can't fit at all. Block. */
  | { kind: 'insufficient'; message: string };

/** Space the downloader keeps free no matter what (react-native-litert-lm refuses below 64 MB). */
const RESERVE_BYTES = 64 * 1024 * 1024;

export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(bytes >= 1e10 ? 0 : 1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.max(0, Math.round(bytes / 1e3))} KB`;
}

export function checkStorage(requiredBytes: number, freeBytes: number): StorageVerdict {
  const need = formatBytes(requiredBytes);
  const free = formatBytes(freeBytes);
  if (freeBytes < requiredBytes + RESERVE_BYTES) {
    return { kind: 'insufficient', message: `${need} needed, ${free} available. Free up some space and try again.` };
  }
  if (freeBytes < requiredBytes * 2) {
    return {
      kind: 'tight',
      message: `${need} needed, ${free} available. It fits, but leaves only ${formatBytes(freeBytes - requiredBytes)} free on your phone.`,
    };
  }
  return { kind: 'ok' };
}
