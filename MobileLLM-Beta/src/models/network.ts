/**
 * What kind of connection a download would use (NFR #57: heavy downloads on a
 * metered network need the user's approval, with a clear warning).
 */
import * as Network from 'expo-network';

import { formatBytes } from '@/models/compatibility';

export type Connection = 'offline' | 'mobile' | 'wifi' | 'unknown';

export async function currentConnection(): Promise<Connection> {
  try {
    const s = await Network.getNetworkStateAsync();
    if (s.isConnected === false || s.isInternetReachable === false) return 'offline';
    if (s.type === Network.NetworkStateType.CELLULAR) return 'mobile';
    if (s.type === Network.NetworkStateType.WIFI || s.type === Network.NetworkStateType.ETHERNET) return 'wifi';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

/** The line for the download confirmation, or null when there's nothing to say. */
export function connectionNote(c: Connection, sizeBytes: number): string {
  const size = formatBytes(sizeBytes);
  switch (c) {
    case 'mobile':
      return `You're on mobile data. This ${size} download may use up your data plan or cost extra; Wi-Fi is better.`;
    case 'wifi':
      return `${size} download over Wi-Fi.`;
    default:
      return `${size} download. Use Wi-Fi to avoid mobile data charges.`;
  }
}
