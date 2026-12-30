import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/** Ordinary, non-secret values. Failures (full disk, private browsing) never break a screen. */
export async function readJson<T>(key: string): Promise<T | null> {
  try { const raw = await AsyncStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : null; } catch { return null; }
}
export async function writeJson(key: string, value: unknown): Promise<void> {
  try { if (value === null || value === undefined) await AsyncStorage.removeItem(key); else await AsyncStorage.setItem(key, JSON.stringify(value)); } catch { /* keep going in memory */ }
}

/** The sign-in token. Keychain on iOS, Keystore on Android, localStorage in a browser. */
const TOKEN = 'hotelos.token';
export async function readToken(): Promise<string | null> {
  try { return Platform.OS === 'web' ? localStorage.getItem(TOKEN) : await SecureStore.getItemAsync(TOKEN); } catch { return null; }
}
export async function writeToken(token: string | null): Promise<void> {
  try {
    if (Platform.OS === 'web') { if (token) localStorage.setItem(TOKEN, token); else localStorage.removeItem(TOKEN); return; }
    if (token) await SecureStore.setItemAsync(TOKEN, token, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
    else await SecureStore.deleteItemAsync(TOKEN);
  } catch { /* the session still works until the app closes */ }
}
