import { type LucideIcon } from 'lucide-react-native';
import { Children, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View, type PressableProps, type StyleProp, type TextInputProps, type TextProps, type ViewStyle } from 'react-native';
import { haptic } from '../lib/haptics';
import { font, radius, useC, type Colours } from '../theme';

type Size = 13 | 14 | 16 | 18 | 22 | 28 | 36;
const leading: Record<Size, number> = { 13: 18, 14: 20, 16: 23, 18: 25, 22: 28, 28: 34, 36: 42 };
export interface TProps extends TextProps { size?: Size; weight?: keyof typeof font; tone?: keyof Colours; colour?: string; centre?: boolean; tabular?: boolean }
/** All text. Scales with the phone's text size setting. */
export function T({ size = 16, weight = 'regular', tone = 'text', colour, centre, tabular, style, ...rest }: TProps) {
  const c = useC();
  return <Text {...rest} style={[{ fontFamily: font[weight], fontSize: size, lineHeight: leading[size], color: colour ?? c[tone] }, centre && { textAlign: 'center' }, tabular && { fontVariant: ['tabular-nums'] }, style]} />;
}
export const H1 = (p: TProps) => <T accessibilityRole="header" size={28} weight="bold" {...p} />;
export const H2 = (p: TProps) => <T accessibilityRole="header" size={18} weight="bold" {...p} />;

export function Row({ children, gap = 8, style, wrap, between }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle>; wrap?: boolean; between?: boolean }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, wrap && { flexWrap: 'wrap' }, between && { justifyContent: 'space-between' }, style]}>{children}</View>;
}

type Variant = 'primary' | 'secondary' | 'quiet' | 'danger';
interface ButtonProps extends Omit<PressableProps, 'children' | 'style'> { label: string; variant?: Variant; size?: 'md' | 'lg' | 'xl'; busy?: boolean; icon?: LucideIcon; block?: boolean; style?: StyleProp<ViewStyle> }
export function Button({ label, variant = 'secondary', size = 'md', busy, icon: Icon, block, style, disabled, onPress, ...rest }: ButtonProps) {
  const c = useC(); const [focus, setFocus] = useState(false);
  const off = !!disabled || !!busy;
  const ink = { primary: c.onBrand, secondary: c.text, quiet: c.brand, danger: c.surface }[variant];
  const fill = { primary: c.brand, secondary: c.surface, quiet: 'transparent', danger: c.bad }[variant];
  const height = { md: 48, lg: 56, xl: 68 }[size];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off, busy: !!busy }} {...rest} disabled={off}
      onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
      onPress={(e) => { haptic.tap(); onPress?.(e); }}
      style={({ pressed }) => [{
        minHeight: height, paddingHorizontal: size === 'md' ? 16 : 20, paddingVertical: 8, borderRadius: radius.md, borderWidth: 1,
        borderColor: variant === 'secondary' ? c.lineStrong : 'transparent', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
        backgroundColor: pressed ? { primary: c.brandPressed, secondary: c.surface2, quiet: c.surface2, danger: c.bad }[variant] : fill,
        opacity: disabled ? 0.5 : 1, alignSelf: block ? 'stretch' : 'flex-start',
      }, focus && { outlineColor: c.focus, outlineWidth: 2, outlineStyle: 'solid', outlineOffset: 2 }, style]}>
      {busy ? <ActivityIndicator color={ink} /> : Icon ? <Icon size={size === 'md' ? 19 : 22} color={ink} /> : null}
      <T size={size === 'md' ? 16 : 18} weight="semi" colour={ink} centre style={{ flexShrink: 1 }} maxFontSizeMultiplier={1.8}>{label}</T>
    </Pressable>
  );
}
export function IconButton({ icon: Icon, label, onPress, tone = 'text', badge, style }: { icon: LucideIcon; label: string; onPress: () => void; tone?: keyof Colours; badge?: boolean; style?: StyleProp<ViewStyle> }) {
  const c = useC();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => { haptic.tap(); onPress(); }} hitSlop={4}
      style={({ pressed }) => [{ width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? c.surface2 : 'transparent' }, style]}>
      <Icon size={23} color={c[tone]} />
      {badge ? <View style={{ position: 'absolute', top: 9, right: 9, width: 10, height: 10, borderRadius: 5, backgroundColor: c.bad, borderWidth: 2, borderColor: c.bg }} /> : null}
    </Pressable>
  );
}

export function Panel({ children, style, flush }: { children: ReactNode; style?: StyleProp<ViewStyle>; flush?: boolean }) {
  const c = useC();
  return <View style={[{ backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, overflow: 'hidden' }, !flush && { padding: 16, gap: 12 }, style]}>{children}</View>;
}
/** Rows separated by hairlines, inside one panel. */
export function Rows({ children }: { children: ReactNode }) {
  const c = useC();
  return <Panel flush>{Children.toArray(children).map((child, i) => <View key={(child as { key?: string }).key ?? i} style={i ? { borderTopWidth: 1, borderTopColor: c.line } : undefined}>{child}</View>)}</Panel>;
}
export function Section({ title, side, children }: { title?: string; side?: ReactNode; children: ReactNode }) {
  return <View style={{ gap: 10 }}>{title ? <Row between style={{ minHeight: 28 }}><H2 style={{ flexShrink: 1 }}>{title}</H2>{side}</Row> : null}{children}</View>;
}

export type Tone = 'idle' | 'ok' | 'warn' | 'bad' | 'info' | 'brand';
export const toneColours = (c: Colours, t: Tone) => ({ idle: [c.idleSoft, c.idle], ok: [c.okSoft, c.ok], warn: [c.warnSoft, c.warn], bad: [c.badSoft, c.bad], info: [c.infoSoft, c.info], brand: [c.brandSoft, c.onBrandSoft] })[t] as [string, string];
export function Tag({ tone = 'idle', children, icon: Icon }: { tone?: Tone; children: ReactNode; icon?: LucideIcon }) {
  const [bg, ink] = toneColours(useC(), tone);
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: bg, borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 3, alignSelf: 'flex-start' }}>{Icon ? <Icon size={14} color={ink} /> : null}<T size={13} weight="semi" colour={ink}>{children}</T></View>;
}
/** A message that matters now: icon, words, and optionally what to do about it. */
export function Notice({ tone = 'info', icon: Icon, title, children }: { tone?: Tone; icon: LucideIcon; title: string; children?: ReactNode }) {
  const [bg, ink] = toneColours(useC(), tone);
  return (
    <View style={{ backgroundColor: bg, borderRadius: radius.md, padding: 14, flexDirection: 'row', gap: 12 }}>
      <Icon size={22} color={ink} style={{ marginTop: 1 }} />
      <View style={{ flex: 1, gap: 6 }}><T weight="bold" colour={ink}>{title}</T>{typeof children === 'string' ? <T size={14}>{children}</T> : children}</View>
    </View>
  );
}

export function Field({ label, hint, error, style, onFocus, onBlur, ...rest }: TextInputProps & { label: string; hint?: string; error?: string | null }) {
  const c = useC(); const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <T weight="semi">{label}</T>
      <TextInput accessibilityLabel={label} accessibilityHint={error ?? hint} placeholderTextColor={c.text3} {...rest}
        onFocus={(e) => { setFocus(true); onFocus?.(e); }} onBlur={(e) => { setFocus(false); onBlur?.(e); }}
        style={[{ minHeight: rest.multiline ? 104 : 52, textAlignVertical: rest.multiline ? 'top' : 'center', paddingHorizontal: 14, paddingVertical: 12, borderWidth: focus ? 2 : 1, margin: focus ? 0 : 1, borderColor: error ? c.bad : focus ? c.focus : c.lineStrong, borderRadius: radius.md, backgroundColor: c.surface, color: c.text, fontFamily: font.regular, fontSize: 16, outlineWidth: 0 }, style]} />
      {hint && !error ? <T size={14} tone="text2">{hint}</T> : null}
      {error ? <T size={14} weight="semi" tone="bad" accessibilityLiveRegion="polite" accessibilityRole="alert">{error}</T> : null}
    </View>
  );
}

export function Segmented<V extends string>({ label, value, options, onChange }: { label: string; value: V; options: { value: V; label: string }[]; onChange: (v: V) => void }) {
  const c = useC();
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={{ flexDirection: 'row', backgroundColor: c.surface2, borderRadius: radius.md, padding: 3, gap: 2 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="tab" accessibilityState={{ selected: on }} aria-selected={on} onPress={() => { haptic.tap(); onChange(o.value); }}
            style={{ flex: 1, minHeight: 44, paddingHorizontal: 6, paddingVertical: 6, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.surface : 'transparent', borderWidth: 1, borderColor: on ? c.line : 'transparent' }}>
            <T size={14} weight="semi" tone={on ? 'text' : 'text2'} centre maxFontSizeMultiplier={1.4}>{o.label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}
/** A wrapping set of choices, for picking one of several. */
export function Choices<V extends string>({ label, value, options, onChange }: { label?: string; value: V | null; options: { value: V; label: string }[]; onChange: (v: V) => void }) {
  const c = useC();
  return (
    <View style={{ gap: 8 }}>
      {label ? <T weight="semi">{label}</T> : null}
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable key={o.value} accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on} onPress={() => { haptic.tap(); onChange(o.value); }}
              style={{ minHeight: 46, paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.md, justifyContent: 'center', borderWidth: on ? 2 : 1, margin: on ? 0 : 1, borderColor: on ? c.brand : c.lineStrong, backgroundColor: on ? c.brandSoft : c.surface }}>
              <T weight={on ? 'bold' : 'medium'} colour={on ? c.onBrandSoft : c.text}>{o.label}</T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
export function Toggle({ label, hint, value, onChange, busy }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; busy?: boolean }) {
  const c = useC();
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: value, busy: !!busy }} aria-checked={value} accessibilityLabel={label} accessibilityHint={hint} disabled={busy}
      onPress={() => { haptic.press(); onChange(!value); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 60, paddingVertical: 10, opacity: busy ? 0.6 : 1 }}>
      <View style={{ flex: 1 }}><T weight="semi">{label}</T>{hint ? <T size={14} tone="text2">{hint}</T> : null}</View>
      <View style={{ width: 54, height: 32, borderRadius: 16, padding: 3, backgroundColor: value ? c.brand : c.lineStrong, alignItems: value ? 'flex-end' : 'flex-start' }}><View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: c.surface }} /></View>
    </Pressable>
  );
}
