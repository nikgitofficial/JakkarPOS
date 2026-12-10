import Constants from 'expo-constants';

export const API_URL: string = (
  process.env.EXPO_PUBLIC_API_URL ||
  (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl ||
  'http://10.0.2.2:4000/api/v1'
).replace(/\/+$/, '');

export const SYNC_INTERVAL_MS = 30_000;
export const REQUEST_TIMEOUT_MS = 20_000;
