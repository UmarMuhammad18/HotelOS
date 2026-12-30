/** The same values as hotelos-web/src/styles/tokens.css. Screens use these names and never a raw colour. */
const light = {
  bg: '#f5f4f8', surface: '#ffffff', surface2: '#eeecf3', surface3: '#e3e0ea',
  line: '#dcd8e4', lineStrong: '#8d859b',
  text: '#21182b', text2: '#5d5569', text3: '#6f677c',
  brand: '#6d1433', brandPressed: '#83203f', onBrand: '#ffffff', brandSoft: '#fae7eb', onBrandSoft: '#6d1433', focus: '#3a5bd9',
  ok: '#17694c', okSoft: '#dcf1e7', warn: '#855100', warnSoft: '#fdeccb', bad: '#b3202c', badSoft: '#fde4e4',
  info: '#2a4fb8', infoSoft: '#e2e9fc', idle: '#5d5569', idleSoft: '#eae7f0',
  roomReady: '#1f7a59', roomOccupied: '#6d1433', roomDirty: '#c98717', roomCleaning: '#4668cf', roomOoo: '#77707f',
  onKey: '#ffffff', onKeyDirty: '#21182b',
  scrim: 'rgba(33,24,43,0.5)', toast: '#21182b', toastBad: '#8f1722', onToast: '#ffffff',
};
export type Colours = typeof light;
const dark: Colours = {
  bg: '#17111f', surface: '#211a2b', surface2: '#2b2337', surface3: '#382e46',
  line: '#3a3047', lineStrong: '#8f839f',
  text: '#f4f0f7', text2: '#bdb3c9', text3: '#a398b1',
  brand: '#f0a7b5', brandPressed: '#f6bfc9', onBrand: '#3d0a1c', brandSoft: '#452033', onBrandSoft: '#fbd5dc', focus: '#9db3ff',
  ok: '#7ed3ae', okSoft: '#173b30', warn: '#f0be66', warnSoft: '#43310f', bad: '#ff9c9c', badSoft: '#4d1d25',
  info: '#a9bcff', infoSoft: '#26315c', idle: '#bdb3c9', idleSoft: '#332a3f',
  roomReady: '#4fae88', roomOccupied: '#d9748a', roomDirty: '#e0a742', roomCleaning: '#8ba3f2', roomOoo: '#8f8699',
  onKey: '#17111f', onKeyDirty: '#17111f',
  scrim: 'rgba(8,5,12,0.66)', toast: '#f4f0f7', toastBad: '#8f1722', onToast: '#21182b',
};
export const palettes = { light, dark };
/** Uniform and brass: the same in both themes, for the few places that wear the brand outright. */
export const uniform = { claret: '#6d1433', claretDeep: '#4a0c22', blush: '#f6cfd6', brass: '#d9a441', window: '#ffd98a', white: '#ffffff', hairline: 'rgba(255,255,255,0.2)' };
export const space = { s1: 4, s2: 8, s3: 12, s4: 16, s5: 24, s6: 32, s7: 48 };
export const radius = { sm: 4, md: 8, lg: 14 };
/** A room key: square shoulders, rounded foot. */
export const keyShape = { borderTopLeftRadius: 3, borderTopRightRadius: 3, borderBottomLeftRadius: 9, borderBottomRightRadius: 9 };
