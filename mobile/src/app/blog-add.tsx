/**
 * «Блог» без Meta: участник добавляет свою публикацию ссылкой.
 * В Instagram: «Поделиться» (➤) → «Копировать ссылку» → здесь «Вставить».
 */
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { ApiError, api } from '@/data/api';
import { KIND, linkKind } from '@/data/blog';
import { useApp } from '@/data/store';
import { addDays, formatDayMonth, todayKey } from '@/lib/date';
import { Button, Caption, Card, Chip, Field, Header, LinkButton, Screen, Small, ui } from '@/ui';
import { colors } from '@/theme';

export default function BlogAddScreen() {
  const { showError } = useApp();
  const [url, setUrl] = useState('');
  const [kindPick, setKindPick] = useState<'reel' | 'post' | null>(null);
  const isStory = linkKind(url) === 'story';
  const today = todayKey();
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const detected = linkKind(url);
  const kind = isStory ? 'story' : (kindPick ?? detected);
  const days = [0, 1, 2, 3].map((n) => addDays(today, -n));

  const paste = async () => {
    const t = (await Clipboard.getStringAsync().catch(() => '')).trim();
    if (t) {
      setUrl(t);
      setKindPick(null);
    } else showError('В буфере пусто. В Instagram нажмите «Поделиться» → «Копировать ссылку».');
  };

  const save = async () => {
    setBusy(true);
    try {
      await api('POST', '/v1/me/blog/media', { url: url.trim(), kind: kind ?? undefined, date });
      router.back();
    } catch (e) {
      showError(e instanceof ApiError ? e.message : 'Не получилось добавить');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      header={<Header title="Новая публикация" backLabel="Отмена" onBack={() => router.back()} />}
      footer={<Button title={busy ? 'Добавляем…' : 'Добавить'} disabled={busy || !detected} onPress={save} />}>
      <Card style={{ gap: 6 }}>
        <Small color={colors.text}>1. Откройте свой рилс, пост или сторис в Instagram.</Small>
        <Small color={colors.text}>2. Нажмите «Поделиться» (➤) → «Копировать ссылку».</Small>
        <Small color={colors.text}>3. Вернитесь сюда и нажмите «Вставить».</Small>
      </Card>
      <Field
        label="Ссылка"
        value={url}
        onChangeText={(v) => {
          setUrl(v);
          setKindPick(null);
        }}
        placeholder="https://www.instagram.com/reel/…"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
      />
      <View style={[ui.row, { justifyContent: 'space-between' }]}>
        <LinkButton title="Вставить из буфера" color={colors.blue} onPress={() => void paste()} />
        {url && !detected ? (
          <Small style={{ fontSize: 12 }} color={colors.orange}>
            Это не ссылка на рилс, пост или сторис
          </Small>
        ) : null}
      </View>
      {detected ? (
        <>
          <Caption>Что это</Caption>
          {isStory ? (
            <View style={ui.wrap}>
              <Chip label={KIND.story} selected />
            </View>
          ) : (
            <View style={ui.wrap}>
              {(['reel', 'post'] as const).map((k) => (
                <Chip key={k} label={KIND[k]} selected={kind === k} onPress={() => setKindPick(k)} />
              ))}
            </View>
          )}
          <Caption>Когда опубликовано</Caption>
          <View style={ui.wrap}>
            {days.map((d, i) => (
              <Chip key={d} label={i === 0 ? 'Сегодня' : i === 1 ? 'Вчера' : formatDayMonth(d)} selected={date === d} onPress={() => setDate(d)} />
            ))}
          </View>
          <Small style={{ fontSize: 12 }}>
            {isStory
              ? 'Сторис засчитается в «Блоге» и у тренера. В ленту поддержки сторис не попадают — они исчезают через сутки.'
              : 'Публикация появится в ленте команды: коллеги откроют её в Instagram, поставят лайк и комментарий и отметят это в «Кактусе».'}
          </Small>
        </>
      ) : null}
    </Screen>
  );
}
