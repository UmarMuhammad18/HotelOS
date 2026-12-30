import { SendHorizontal } from 'lucide-react-native';
import { useRef, useState, type ReactNode } from 'react';
import { Pressable, TextInput, View, type ScrollViewInstance } from 'react-native';
import { day, time } from '../lib/format';
import { haptic } from '../lib/haptics';
import type { Message } from '../lib/types';
import { font, radius, useC } from '../theme';
import { Row, T } from './base';

/** Messages between a guest and the hotel, from either side. */
export function Bubbles({ messages, side, tz, renderTask }: { messages: Message[]; side: 'guest' | 'hotel'; tz?: string; renderTask?: (taskId: string) => ReactNode }) {
  const c = useC(); let last = '';
  return (
    <View style={{ gap: 10 }}>
      {messages.map((m) => {
        const own = (m.author === 'guest') === (side === 'guest');
        const d = day(m.createdAt, tz); const heading = d !== last; last = d;
        const from = m.author === 'assistant' ? 'Automatic reply' : own && side === 'guest' ? 'You' : m.authorName;
        return (
          <View key={m.id} style={{ gap: 10 }}>
            {heading ? <T size={13} weight="semi" tone="text2" centre style={{ marginTop: 8 }}>{d}</T> : null}
            <View style={{ alignSelf: own ? 'flex-end' : 'flex-start', maxWidth: '84%', gap: 4, alignItems: own ? 'flex-end' : 'flex-start' }}>
              <View accessible accessibilityLabel={`${from}, ${time(m.createdAt, tz)}. ${m.text}`} style={{ backgroundColor: own ? c.brand : c.surface, borderWidth: 1, borderColor: own ? c.brand : c.line, borderRadius: 16, borderBottomRightRadius: own ? 4 : 16, borderBottomLeftRadius: own ? 16 : 4, paddingHorizontal: 14, paddingVertical: 10 }}>
                <T colour={own ? c.onBrand : c.text} selectable>{m.text}</T>
              </View>
              <Row gap={6} wrap><T size={13} tone="text2">{`${from}, ${time(m.createdAt, tz)}`}</T>{m.taskId && m.author === 'guest' && renderTask ? renderTask(m.taskId) : null}</Row>
            </View>
          </View>
        );
      })}
    </View>
  );
}
/** Keeps a conversation scrolled to its newest message. */
export function useStickToEnd() {
  const ref = useRef<ScrollViewInstance>(null); const first = useRef(true);
  return { scrollRef: ref, onContentSizeChange: () => { ref.current?.scrollToEnd({ animated: !first.current }); first.current = false; } };
}
export function Composer({ label, busy, onSend, initial = '' }: { label: string; busy: boolean; onSend: (text: string) => Promise<unknown>; initial?: string }) {
  const c = useC(); const [text, setText] = useState(initial); const ready = !!text.trim() && !busy;
  const send = () => { if (!ready) return; const t = text.trim(); haptic.press(); setText(''); onSend(t).catch(() => setText((now) => now || t)); };
  return (
    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
      <TextInput accessibilityLabel={label} placeholder={label} placeholderTextColor={c.text3} value={text} onChangeText={setText} multiline rows={1}
        style={{ flex: 1, minHeight: 52, maxHeight: 140, borderWidth: 1, borderColor: c.lineStrong, borderRadius: radius.md, backgroundColor: c.surface, color: c.text, paddingHorizontal: 14, paddingTop: 14, paddingBottom: 12, fontFamily: font.regular, fontSize: 16 }} />
      <Pressable accessibilityRole="button" accessibilityLabel="Send" accessibilityState={{ disabled: !ready, busy }} disabled={!ready} onPress={send} style={{ width: 52, height: 52, borderRadius: radius.md, backgroundColor: ready ? c.brand : c.surface2, alignItems: 'center', justifyContent: 'center' }}><SendHorizontal size={22} color={ready ? c.onBrand : c.text3} /></Pressable>
    </View>
  );
}
