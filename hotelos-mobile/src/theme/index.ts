import { useColorScheme } from 'react-native';
import { createStore } from '../lib/store';
import { readJson, writeJson } from '../lib/storage';
import { palettes, type Colours } from './tokens';

export * from './tokens';
export type Appearance = 'system' | 'light' | 'dark';
const KEY = 'hotelos.appearance';
export const appearanceStore = createStore<Appearance>('system');
export async function loadAppearance() { const a = await readJson<Appearance>(KEY); if (a) appearanceStore.set(a); }
export function setAppearance(a: Appearance) { appearanceStore.set(a); void writeJson(KEY, a); }

export function useTheme(): { c: Colours; dark: boolean } {
  const system = useColorScheme(); const chosen = appearanceStore.use();
  const dark = chosen === 'system' ? system === 'dark' : chosen === 'dark';
  return { c: dark ? palettes.dark : palettes.light, dark };
}
/** Colours only, which is what most components want. */
export const useC = () => useTheme().c;

export const font = {
  regular: 'HankenGrotesk_400Regular', medium: 'HankenGrotesk_500Medium', semi: 'HankenGrotesk_600SemiBold', bold: 'HankenGrotesk_700Bold', display: 'YoungSerif_400Regular',
} as const;
