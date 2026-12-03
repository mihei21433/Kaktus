/**
 * Лента команды: новые рилсы и посты коллег по потоку за 14 дней.
 * Открываем публикацию в Instagram, ставим лайк и комментарий там, возвращаемся и отмечаем здесь.
 * Вернулись из Instagram — подсказка «Отметьте, что сделали».
 */
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Pressable, Text, View } from 'react-native';

import { Avatar, LoadState } from '@/components/mod-ui';
import { ApiError, api } from '@/data/api';
import { type Feed, type FeedItem, KIND } from '@/data/blog';
import { useQuery } from '@/data/mod';
import { useApp } from '@/data/store';
import { formatDayMonth } from '@/lib/date';
import { Card, Header, LinkButton, ProgressBar, Screen, Small, ui } from '@/ui';
import { colors, font } from '@/theme';

export default function BlogFeedScreen() {
  const { showError } = useApp();
  const { data, error, loading, reload } = useQuery<Feed>('/v1/me/blog/feed');
  const [justBack, setJustBack] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const pending = useRef<string | null>(null);

  // Вернулись из Instagram — подсветить эту публикацию
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active' && pending.current) {
        setJustBack(pending.current);
        pending.current = null;
      }
    });
    return () => sub.remove();
  }, []);

  const open = (it: FeedItem) => {
    pending.current = it.id;
    void Linking.openURL(it.permalink).catch(() => (pending.current = null));
  };
  const toggle = async (it: FeedItem, kind: 'like' | 'comment') => {
    const key = `${it.id}|${kind}`;
    if (saving) return;
    setSaving(key);
    try {
      await api('PUT', `/v1/me/blog/media/${it.id}/${kind}`, { done: kind === 'like' ? !it.myLike : !it.myComment });
      await reload();
    } catch (e) {
      showError(e instanceof ApiError ? e.message : 'Не удалось отметить');
    } finally {
      setSaving(null);
    }
  };

  return (
    <Screen header={<Header title="Лента команды" onBack={() => router.back()} />}>
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      {data ? (
        <>
          <Card style={{ gap: 8 }}>
            <View style={[ui.row, { justifyContent: 'space-between' }]}>
              <Text style={[font.title, { fontSize: 14 }]}>Вы поддержали на этой неделе</Text>
              <Text style={{ color: colors.text, fontWeight: '700' }}>
                {data.week.supported} из {data.week.total}
              </Text>
            </View>
            <ProgressBar value={data.week.total ? data.week.supported / data.week.total : 0} />
            {data.week.total - data.week.supported > 0 ? (
              <Small style={{ fontSize: 12 }} color={colors.orange}>
                Ещё без вашего лайка или комментария: {data.week.total - data.week.supported}
              </Small>
            ) : null}
          </Card>
          {!data.items.length ? <Small>У коллег пока нет новых публикаций.</Small> : null}
          {data.items.map((it) => (
            <Card key={it.id} style={{ gap: 10 }}>
              <View style={[ui.row, { gap: 10 }]}>
                <Avatar name={it.author.name} size={36} uri={it.author.avatarUrl} />
                <View style={{ flex: 1 }}>
                  <Text style={[font.title, { fontSize: 14 }]}>{it.author.name}</Text>
                  <Small style={{ fontSize: 12 }}>
                    {KIND[it.kind]} · {formatDayMonth(it.publishedAt.slice(0, 10))}
                  </Small>
                </View>
                <LinkButton title="Открыть ↗" color={colors.blue} onPress={() => open(it)} />
              </View>
              {justBack === it.id && !(it.myLike && it.myComment) ? (
                <Small style={{ fontSize: 12 }} color={colors.orange}>
                  Отметьте, что сделали в Instagram:
                </Small>
              ) : null}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Mark on={it.myLike} label={it.myLike ? '❤ Лайк есть' : '❤ Лайкнул(а)'} busy={saving === `${it.id}|like`} onPress={() => void toggle(it, 'like')} />
                <Mark
                  on={it.myComment}
                  label={it.myComment ? '💬 Комментарий есть' : '💬 Прокомментировал(а)'}
                  busy={saving === `${it.id}|comment`}
                  onPress={() => void toggle(it, 'comment')}
                />
              </View>
            </Card>
          ))}
          <Small style={{ fontSize: 11 }}>
            Нажмите «Открыть», поставьте лайк и напишите комментарий в Instagram, вернитесь и отметьте здесь. Отметку можно снять, нажав ещё раз.
          </Small>
        </>
      ) : null}
    </Screen>
  );
}

function Mark({ on, label, busy, onPress }: { on: boolean; label: string; busy: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on, busy }}
      style={{
        flex: 1,
        minHeight: 44,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 6,
        backgroundColor: on ? colors.greenDim : 'transparent',
        borderWidth: on ? 0 : 1,
        borderColor: colors.border,
        opacity: busy ? 0.6 : 1,
      }}>
      <Text style={{ color: on ? colors.green : colors.text, fontSize: 13, fontWeight: '600', textAlign: 'center' }}>{label}</Text>
    </Pressable>
  );
}
