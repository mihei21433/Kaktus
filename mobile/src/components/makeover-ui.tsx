/** Общие элементы Make Over: палитра, карточка цветотипа, фото с просмотром на весь экран, контрольные дни. */
import { useState } from 'react';
import { Image, Modal, Pressable, ScrollView, Text, View } from 'react-native';

import { photoUri, type MakeoverPhoto } from '@/data/makeover';
import { CHECKPOINT_LABEL, CHECKPOINTS, type Season, type Shot } from '@/lib/makeover';
import { Caption, Card, Chip, Ionicons, Small, Tag } from '@/ui';
import { colors, font } from '@/theme';

export const ACCENT = colors.blue;

export function Swatches({ list, size = 22 }: { list: string[]; size?: number }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {list.map((c, i) => (
        <View key={`${c}${i}`} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c, borderWidth: 1, borderColor: colors.borderStrong }} />
      ))}
    </View>
  );
}

/** Цветотип: название, палитра, что избегать, металлы, волосы, макияж. */
export function SeasonDetails({ season, confirmed }: { season: Season; confirmed: boolean }) {
  return (
    <Card style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={[font.h2, { flex: 1 }]}>{season.name}</Text>
        <Tag label={confirmed ? 'подтвердил тренер' : 'предварительно'} color={confirmed ? colors.green : colors.orange} />
      </View>
      <Small color={colors.text}>{season.about}</Small>
      <Caption>Ваши цвета</Caption>
      <Swatches list={season.palette} size={28} />
      <Caption>Лучше избегать у лица</Caption>
      <Swatches list={season.avoid} />
      <Small>
        <Text style={{ color: colors.text, fontWeight: '600' }}>Металлы: </Text>
        {season.metals}
      </Small>
      <Small>
        <Text style={{ color: colors.text, fontWeight: '600' }}>Волосы: </Text>
        {season.hair}
      </Small>
      <Small>
        <Text style={{ color: colors.text, fontWeight: '600' }}>Макияж: </Text>
        {season.makeup}
      </Small>
    </Card>
  );
}

export function CheckpointChips({ value, onChange, mark }: { value: number; onChange: (c: number) => void; mark?: (c: number) => string }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {CHECKPOINTS.map((c) => (
        <Chip key={c} label={`День ${c}${mark ? mark(c) : ''}`} color={ACCENT} selected={value === c} onPress={() => onChange(c)} />
      ))}
    </ScrollView>
  );
}

export const checkpointTitle = (c: number) => `День ${c} · ${CHECKPOINT_LABEL[c] ?? ''}`;

/** Миниатюра фото; нажатие открывает фото на весь экран. */
export function Thumb({ photo, label, height = 150, onPress }: { photo?: MakeoverPhoto; label?: string; height?: number; onPress?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ flex: 1, gap: 4 }}>
      <Pressable
        onPress={onPress ?? (photo ? () => setOpen(true) : undefined)}
        style={{ height, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.cardAlt, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}>
        {photo ? (
          <Image source={{ uri: photoUri(photo.url) }} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityLabel={label} />
        ) : (
          <Ionicons name="camera-outline" size={22} color={colors.textMuted} />
        )}
      </Pressable>
      {label ? <Small style={{ fontSize: 11, textAlign: 'center' }}>{label}</Small> : null}
      {photo && !onPress ? <PhotoViewer uri={open ? photoUri(photo.url) : null} onClose={() => setOpen(false)} /> : null}
    </View>
  );
}

export function PhotoViewer({ uri, onClose }: { uri: string | null; onClose: () => void }) {
  return (
    <Modal visible={!!uri} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.95)', justifyContent: 'center' }}>
        {uri ? <Image source={{ uri }} style={{ width: '100%', height: '85%' }} resizeMode="contain" /> : null}
        <View style={{ position: 'absolute', top: 48, right: 20 }}>
          <Ionicons name="close" size={30} color="#fff" />
        </View>
      </Pressable>
    </Modal>
  );
}

/** Ряд из трёх кадров контрольного дня. */
export function ShotRow({ photos, checkpoint, shots, height }: { photos: MakeoverPhoto[]; checkpoint: number; shots: { id: Shot; label: string }[]; height?: number }) {
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      {shots.map((s) => (
        <Thumb key={s.id} photo={photos.find((p) => p.checkpoint === checkpoint && p.shot === s.id)} label={s.label} height={height} />
      ))}
    </View>
  );
}

/** Индекс образа: значение и пояснение. */
export function BeautyIndexCard({ index, onPress }: { index: { checkpoint: number; value: number; marked: number } | null; onPress?: () => void }) {
  return (
    <Card onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 54, height: 54, borderRadius: 27, borderWidth: 3, borderColor: index ? colors.purple : colors.border, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>{index ? index.value : '—'}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={font.title}>Индекс образа</Text>
        <Small style={{ fontSize: 12 }}>
          {index ? `по отметкам тренера на день ${index.checkpoint}: волосы, уход, стиль, осанка, голос и другое` : 'Тренер отметит изменения на днях 14, 30, 60 и 90'}
        </Small>
      </View>
      {onPress ? <Ionicons name="chevron-forward" size={16} color={colors.textMuted} /> : null}
    </Card>
  );
}
