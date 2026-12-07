/** Примерка образа: сетка картинок и просмотр «до / после». Общая для участника и тренера. */
import { useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, Text, View } from 'react-native';

import { ACCENT } from '@/components/makeover-ui';
import { type Look, type MakeoverPhoto, photoUri } from '@/data/makeover';
import { Ionicons, Segmented, Small } from '@/ui';
import { colors, font } from '@/theme';

export const LOOK_KIND: Record<string, string> = { hair: 'Причёска', face: 'Лицо', style: 'Стиль' };

/**
 * Пока что-то готовится, экран обновляется раз в несколько секунд, и сервер каждый раз выдаёт новые
 * подписанные ссылки. Чтобы картинки не перезагружались, держим первую ссылку, пока она жива (20 минут).
 */
function useStableUrls() {
  const cache = useRef(new Map<string, { url: string; at: number }>());
  return (id: string, url: string | null) => {
    if (!url) return null;
    const hit = cache.current.get(id);
    if (hit && Date.now() - hit.at < 20 * 60_000) return hit.url;
    cache.current.set(id, { url, at: Date.now() });
    return url;
  };
}

/** Исходное фото для сравнения: для стиля — полный рост, иначе анфас; самый свежий кадр. */
function sourcePhoto(photos: MakeoverPhoto[], look: Look) {
  const shot = look.kind === 'style' ? 'full' : 'front';
  return photos.filter((p) => p.shot === shot).sort((a, b) => b.checkpoint - a.checkpoint)[0] ?? null;
}

export function LookGrid({
  looks,
  photos,
  onChoose,
  onRemove,
}: {
  looks: Look[];
  photos: MakeoverPhoto[];
  onChoose?: (look: Look) => void;
  onRemove?: (look: Look) => void;
}) {
  const stable = useStableUrls();
  const [open, setOpen] = useState<Look | null>(null);
  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {looks.map((l) => {
          const url = stable(l.id, l.url);
          return (
            <View key={l.id} style={{ width: '48%', gap: 4 }}>
              <Pressable
                onPress={() => (l.status === 'done' ? setOpen(l) : undefined)}
                style={{
                  aspectRatio: 3 / 4,
                  borderRadius: 14,
                  overflow: 'hidden',
                  backgroundColor: colors.cardAlt,
                  borderWidth: l.chosen ? 2 : 1,
                  borderColor: l.chosen ? colors.orange : colors.border,
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: l.status === 'done' ? 0 : 10,
                }}>
                {l.status === 'done' && url ? (
                  <Image source={{ uri: photoUri(url) }} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityLabel={l.label} />
                ) : l.status === 'pending' ? (
                  <>
                    <ActivityIndicator color={ACCENT} />
                    <Small style={{ fontSize: 11, textAlign: 'center', marginTop: 8 }}>Примеряем… обычно до минуты</Small>
                  </>
                ) : (
                  <>
                    <Ionicons name="alert-circle-outline" size={22} color={colors.red} />
                    <Small style={{ fontSize: 11, textAlign: 'center', marginTop: 6 }}>{l.error}</Small>
                  </>
                )}
                {l.chosen ? (
                  <View style={{ position: 'absolute', top: 8, left: 8, backgroundColor: colors.orange, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 }}>
                    <Text style={{ color: '#000', fontSize: 11, fontWeight: '800' }}>Мой выбор</Text>
                  </View>
                ) : null}
              </Pressable>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ flex: 1 }}>
                  <Small style={{ fontSize: 10 }}>{LOOK_KIND[l.kind]}</Small>
                  <Small color={colors.text} style={{ fontSize: 12 }}>
                    {l.label}
                  </Small>
                </View>
                {onChoose && l.status === 'done' ? (
                  <Pressable hitSlop={8} onPress={() => onChoose(l)} accessibilityLabel={l.chosen ? 'Убрать из моего выбора' : 'В мой выбор'}>
                    <Ionicons name={l.chosen ? 'star' : 'star-outline'} size={20} color={l.chosen ? colors.orange : colors.textMuted} />
                  </Pressable>
                ) : null}
                {onRemove && l.status !== 'pending' ? (
                  <Pressable hitSlop={8} onPress={() => onRemove(l)} accessibilityLabel="Удалить">
                    <Ionicons name="trash-outline" size={18} color={colors.textMuted} />
                  </Pressable>
                ) : null}
              </View>
            </View>
          );
        })}
      </View>
      <LookViewer key={open?.id ?? 'none'} look={open} url={open ? stable(open.id, open.url) : null} source={open ? sourcePhoto(photos, open) : null} onClose={() => setOpen(null)} />
    </>
  );
}

/** Картинка на весь экран с переключателем «до / после». */
function LookViewer({ look, url, source, onClose }: { look: Look | null; url: string | null; source: MakeoverPhoto | null; onClose: () => void }) {
  const [side, setSide] = useState<'after' | 'before'>('after');
  const uri = side === 'before' && source ? photoUri(source.url) : url ? photoUri(url) : null;
  return (
    <Modal visible={!!look} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.95)', paddingTop: 56, paddingBottom: 32, paddingHorizontal: 16, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={[font.title, { flex: 1, color: '#fff' }]}>{look?.label}</Text>
          <Pressable hitSlop={10} onPress={onClose} accessibilityLabel="Закрыть">
            <Ionicons name="close" size={28} color="#fff" />
          </Pressable>
        </View>
        {uri ? <Image source={{ uri }} style={{ flex: 1, width: '100%' }} resizeMode="contain" /> : <View style={{ flex: 1 }} />}
        {source ? (
          <Segmented
            options={[
              { value: 'before', label: 'До' },
              { value: 'after', label: 'После' },
            ]}
            value={side}
            onChange={setSide}
          />
        ) : null}
        <Small style={{ fontSize: 11, textAlign: 'center' }}>Примерка ИИ: настоящий результат у мастера может отличаться.</Small>
      </View>
    </Modal>
  );
}
