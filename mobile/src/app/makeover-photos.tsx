/** Фото Make Over: три кадра на каждый контрольный день и сравнение «до и после». */
import { router } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';

import { ACCENT, CheckpointChips, PhotoViewer, Thumb, checkpointTitle } from '@/components/makeover-ui';
import { LoadState } from '@/components/mod-ui';
import { errorText } from '@/data/analyses';
import { type MakeoverPhoto, photoUri, pickPhoto, useMakeover } from '@/data/makeover';
import { useApp } from '@/data/store';
import { SHOTS, type Shot } from '@/lib/makeover';
import { ActionSheet, Button, Caption, Card, ConfirmDialog, Header, Ionicons, LinkButton, Screen, Segmented, Small } from '@/ui';
import { colors, font } from '@/theme';

export default function MakeoverPhotos() {
  const { showError } = useApp();
  const { data, error, loading, reload, actions, demo } = useMakeover();
  const [cp, setCp] = useState<number | null>(null);
  const [mode, setMode] = useState<'shots' | 'compare'>('shots');
  const [menu, setMenu] = useState<{ shot: Shot; photo?: MakeoverPhoto } | null>(null);
  const [view, setView] = useState<string | null>(null);
  const [busy, setBusy] = useState<Shot | null>(null);
  const [withdraw, setWithdraw] = useState(false);

  const checkpoint = cp ?? data?.checkpoint ?? 1;
  const photo = (c: number, s: Shot) => data?.photos.find((p) => p.checkpoint === c && p.shot === s);

  const add = async (shot: Shot, from: 'camera' | 'library') => {
    setBusy(shot);
    // iOS не откроет камеру, пока закрывается меню действий
    await new Promise((r) => setTimeout(r, 400));
    try {
      const f = await pickPhoto(from);
      if (f === 'denied') showError('Нет доступа к камере. Разрешите его в настройках телефона или выберите фото из галереи.');
      else if (f) await actions.uploadPhoto(checkpoint, shot, f);
    } catch (e) {
      showError(errorText(e, 'Не удалось загрузить фото'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen header={<Header title="Фото «до и после»" onBack={() => router.back()} />}>
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      {data && !data.consent ? (
        <Card style={{ gap: 10 }}>
          <Text style={font.title}>Фото видите только вы и тренер</Text>
          <Small color={colors.text}>
            Фото хранятся на сервере программы в Казахстане. Их видят только вы и команда вашего потока — другие участники не видят. Каждый просмотр
            командой записывается в журнал доступа. Фото можно удалить в любой момент.
          </Small>
          <Small>
            Снимайте при дневном свете, без фильтров и ретуши, на нейтральном фоне. На каждом контрольном дне — одни и те же три кадра, чтобы сравнение было
            честным.
          </Small>
          <Button title="Согласен(на), продолжить" variant="blue" onPress={() => actions.consent().catch((e) => showError(errorText(e, 'Не удалось сохранить')))} />
        </Card>
      ) : null}
      {data && data.consent ? (
        <>
          <CheckpointChips value={checkpoint} onChange={setCp} mark={(c) => (SHOTS.every((s) => photo(c, s.id)) ? ' ✓' : '')} />
          <Text style={font.title}>{checkpointTitle(checkpoint)}</Text>
          {checkpoint > 1 ? (
            <Segmented
              options={[
                { value: 'shots', label: 'Кадры' },
                { value: 'compare', label: 'Сравнить с точкой А' },
              ]}
              value={mode}
              onChange={setMode}
            />
          ) : null}

          {mode === 'compare' && checkpoint > 1
            ? SHOTS.map((s) => (
                <View key={s.id} style={{ gap: 6 }}>
                  <Caption>{s.label}</Caption>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Thumb photo={photo(1, s.id)} label="День 1" height={220} />
                    <Thumb photo={photo(checkpoint, s.id)} label={`День ${checkpoint}`} height={220} />
                  </View>
                </View>
              ))
            : SHOTS.map((s) => {
                const p = photo(checkpoint, s.id);
                return (
                  <Card key={s.id} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                    <Pressable
                      onPress={() => (p ? setView(photoUri(p.url)) : setMenu({ shot: s.id }))}
                      style={{ width: 96, height: 128, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.cardAlt, alignItems: 'center', justifyContent: 'center' }}>
                      {p ? (
                        <Image source={{ uri: photoUri(p.url) }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                      ) : (
                        <Ionicons name="camera-outline" size={26} color={colors.textMuted} />
                      )}
                    </Pressable>
                    <View style={{ flex: 1, gap: 6 }}>
                      <Text style={font.title}>{s.label}</Text>
                      <Small style={{ fontSize: 12 }}>{s.hint}</Small>
                      {busy === s.id ? (
                        <Small>Загружаем…</Small>
                      ) : (
                        <LinkButton title={p ? 'Переснять или удалить' : 'Добавить фото'} color={ACCENT} onPress={() => setMenu({ shot: s.id, photo: p })} />
                      )}
                    </View>
                  </Card>
                );
              })}

          <Small style={{ fontSize: 12 }}>
            {demo ? 'Демо-режим: фото не отправляются и остаются только на этом телефоне.' : 'Фото видите вы и команда вашего потока. Другие участники их не видят.'}
          </Small>
          <LinkButton title="Отозвать согласие и удалить все фото" color={colors.red} onPress={() => setWithdraw(true)} />
        </>
      ) : null}

      <ActionSheet
        visible={!!menu}
        title={menu ? SHOTS.find((s) => s.id === menu.shot)?.label ?? '' : ''}
        onClose={() => setMenu(null)}
        items={
          menu
            ? [
                { label: 'Сфотографировать', color: ACCENT, onPress: () => void add(menu.shot, 'camera') },
                { label: 'Выбрать из галереи', onPress: () => void add(menu.shot, 'library') },
                ...(menu.photo
                  ? [
                      {
                        label: 'Удалить фото',
                        color: colors.red,
                        onPress: () => void actions.removePhoto(menu.photo!.id).catch((e) => showError(errorText(e, 'Не удалось удалить'))),
                      },
                    ]
                  : []),
              ]
            : []
        }
      />
      <PhotoViewer uri={view} onClose={() => setView(null)} />
      <ConfirmDialog
        visible={withdraw}
        title="Удалить все фото Make Over?"
        message="Все фото всех контрольных дней удалятся с сервера. Чтобы снова загружать фото, нужно будет заново дать согласие. Цветотип и план останутся."
        confirmLabel="Удалить"
        onCancel={() => setWithdraw(false)}
        onConfirm={() => {
          setWithdraw(false);
          actions.withdraw().catch((e) => showError(errorText(e, 'Не удалось удалить')));
        }}
      />
    </Screen>
  );
}
