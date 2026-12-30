import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { createStore } from './store';
import { readJson, writeJson } from './storage';

const KEY = 'hotelos.server';

/** In development with nothing configured, assume the API runs on the computer serving this bundle. */
function developmentDefault(): string {
  if (!__DEV__) return '';
  if (Platform.OS === 'web') return typeof window === 'undefined' ? '' : `http://${window.location.hostname}:8080`;
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return host ? `http://${host}:8080` : '';
}
export const defaultServer = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '') || developmentDefault();

/** Where the API lives, without a trailing slash. Empty means nobody has set one yet. */
export const serverStore = createStore<string>(defaultServer);

export async function loadServer() {
  const saved = await readJson<string>(KEY);
  if (saved) serverStore.set(saved);
}
export function saveServer(url: string | null) {
  serverStore.set(url || defaultServer);
  void writeJson(KEY, url && url !== defaultServer ? url : null);
}

/** Accepts what people type ("hotel.example.com/") and returns a clean origin, or null when it can't be one. */
export function cleanServerAddress(input: string): string | null {
  const text = input.trim().replace(/\/+$/, '');
  if (!text || /\s/.test(text)) return null;
  const local = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(text);
  const full = /^https?:\/\//i.test(text) ? text : `${local ? 'http' : 'https'}://${text}`;
  return /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?(\/[\w./-]*)?$/i.test(full) ? full : null;
}
export const socketUrl = () => `${serverStore.get().replace(/^http/, 'ws')}/ws`;
