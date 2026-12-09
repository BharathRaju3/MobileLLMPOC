import { checkStorage, estimateMinRamGb, formatBytes, rateModel, type DeviceSpecs } from '@/models/compatibility';
import { CATALOG } from '@/models/catalog';

const GiB = 1024 ** 3;
const phone = (ramGiB: number, arch = ['arm64-v8a', 'armeabi-v7a']): DeviceSpecs => ({
  totalRamBytes: ramGiB * GiB,
  cpuArchitectures: arch,
  isEmulator: false,
});

describe('rateModel', () => {
  it('rates by RAM headroom', () => {
    expect(rateModel(phone(8), 4).rating).toBe('optimal');
    expect(rateModel(phone(6), 4).rating).toBe('good');
    expect(rateModel(phone(4), 4).rating).toBe('poor');
    expect(rateModel(phone(3), 4).rating).toBe('unsupported');
  });

  it('rejects non-ARM64 devices such as x86 emulators', () => {
    const r = rateModel({ totalRamBytes: 16 * GiB, cpuArchitectures: ['x86_64'], isEmulator: true }, 1);
    expect(r.rating).toBe('unsupported');
    expect(r.summary).toMatch(/emulator/);
  });

  it('rates the catalog sensibly on a 12 GB phone (reports ~10.7 GiB)', () => {
    const poco = phone(10.7);
    const ratings = Object.fromEntries(CATALOG.map((m) => [m.id, rateModel(poco, m.minRamGb).rating]));
    expect(ratings).toEqual({ 'gemma-4-e2b-it': 'optimal', 'gemma-4-e4b-it': 'good', 'lfm2.5-1.2b-instruct': 'optimal' });
  });

  it('estimates RAM for imported files from their size', () => {
    expect(estimateMinRamGb(2.5 * GiB)).toBe(5);
  });
});

describe('checkStorage', () => {
  it('blocks when the model cannot fit', () => {
    const v = checkStorage(3e9, 2e9);
    expect(v.kind).toBe('insufficient');
    if (v.kind !== 'ok') expect(v.message).toBe('3.0 GB needed, 2.0 GB available. Free up some space and try again.');
  });
  it('asks first when it fits but leaves under 2x the model size', () => {
    expect(checkStorage(3e9, 5e9).kind).toBe('tight');
  });
  it('allows plenty of room', () => {
    expect(checkStorage(3e9, 7e9).kind).toBe('ok');
  });
  it('formats sizes', () => {
    expect(formatBytes(2588147712)).toBe('2.6 GB');
    expect(formatBytes(736015744)).toBe('736 MB');
    expect(formatBytes(64e9)).toBe('64 GB');
  });
});
