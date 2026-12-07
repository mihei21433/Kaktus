/** Раздел папки VP: текст целиком; тренеру и владельцу — «Изменить». Внизу — соседние разделы. */
import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { GOLD, VpText } from '@/components/vp-folder';
import { useFolder, vpFill } from '@/data/folder';
import { Header, Screen, Small } from '@/ui';
import { colors, font } from '@/theme';

export default function FolderSectionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error } = useFolder();
  const list = data?.sections ?? [];
  const i = list.findIndex((s) => s.id === id);
  const s = list[i];
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const go = (to: string) => router.replace({ pathname: '/folder/[id]', params: { id: to } });

  return (
    <Screen
      header={
        <Header
          title="Папка VP"
          onBack={back}
          rightLabel={data?.canEdit && s ? 'Изменить' : undefined}
          onRight={() => s && router.push({ pathname: '/folder-edit', params: { id: s.id } })}
        />
      }>
      {!s ? (
        <Small>{data ? 'Раздел не найден — возможно, его убрали' : (error ?? 'Загружаем…')}</Small>
      ) : (
        <>
          <View style={{ gap: 4 }}>
            <Text style={{ color: GOLD, fontSize: 13, fontWeight: '700' }}>{String(i + 1).padStart(2, '0')}</Text>
            <Text style={font.h1}>{vpFill(s.title, data?.number)}</Text>
          </View>
          <VpText body={vpFill(s.body, data?.number)} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginTop: 8 }}>
            {i > 0 ? (
              <Pressable accessibilityRole="button" onPress={() => go(list[i - 1].id)} style={{ flex: 1 }}>
                <Small style={{ fontSize: 12 }}>‹ Назад</Small>
                <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600' }} numberOfLines={2}>
                  {vpFill(list[i - 1].title, data?.number)}
                </Text>
              </Pressable>
            ) : (
              <View style={{ flex: 1 }} />
            )}
            {i < list.length - 1 ? (
              <Pressable accessibilityRole="button" onPress={() => go(list[i + 1].id)} style={{ flex: 1, alignItems: 'flex-end' }}>
                <Small style={{ fontSize: 12 }}>Дальше ›</Small>
                <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600', textAlign: 'right' }} numberOfLines={2}>
                  {vpFill(list[i + 1].title, data?.number)}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </>
      )}
    </Screen>
  );
}
