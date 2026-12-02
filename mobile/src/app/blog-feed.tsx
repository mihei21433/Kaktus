/**
 * Лента команды: новые рилсы и посты коллег по потоку за 14 дней.
 * Комментарии «Кактус» видит сам (из Instagram). Лайк: открываем публикацию в Instagram, по возвращении — «Поставили лайк?».
 */
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Text, View } from 'react-native';

import { Avatar, LoadState } from '@/components/mod-ui';
import { ApiError, api } from '@/data/api';
import { type Feed, type FeedItem, KIND } from '@/data/blog';
import { useQuery } from '@/data/mod';
import { useApp } from '@/data/store';
import { formatDayMonth } from '@/lib/date';
import { Button, Card, ConfirmDialog, Header, LinkButton, ProgressBar, Screen, Small, ui } from '@/ui';
import { colors, font } from '@/theme';

export default function BlogFeedScreen() {
  const { showError } = useApp();
  const { data, error, loading, reload } = useQuery<Feed>('/v1/me/blog/feed');
  const [ask, setAsk] = useState<FeedItem | null>(null);
  const pending = useRef<FeedItem | null>(null);

  // Вернулись из Instagram — спросить про лайк
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active' && pending.current) {
        setAsk(pending.current);
        pending.current = null;
      }
    });
    return () => sub.remove();
  }, []);

  const like = (it: FeedItem) => {
    pending.current = it;
    void Linking.openURL(it.permalink).catch(() => {
      pending.current = null;
      setAsk(it);
    });
  };
  const mark = async (it: FeedItem, done: boolean) => {
    try {
      await api('PUT', `/v1/me/blog/media/${it.id}/like`, { done });
      await reload();
    } catch (e) {
      showError(e instanceof ApiError ? e.message : 'Не удалось отметить');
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
                <LinkButton title="Открыть ↗" color={colors.blue} onPress={() => void Linking.openURL(it.permalink)} />
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {it.myLike ? (
                  <View style={{ flex: 1, height: 44, borderRadius: 12, backgroundColor: colors.greenDim, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: colors.green, fontWeight: '600', fontSize: 13 }}>❤ Лайк есть</Text>
                  </View>
                ) : (
                  <Button title="❤ Лайкнуть" variant="secondary" small style={{ flex: 1 }} onPress={() => like(it)} />
                )}
                <View
                  style={{
                    flex: 1,
                    height: 44,
                    borderRadius: 12,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: it.myComment ? colors.greenDim : 'transparent',
                    borderWidth: it.myComment ? 0 : 1,
                    borderColor: colors.border,
                  }}>
                  <Text style={{ color: it.myComment ? colors.green : colors.textSecondary, fontSize: 13, fontWeight: it.myComment ? '600' : '400' }}>
                    {it.myComment ? 'Комментарий есть ✓' : 'Комментария нет'}
                  </Text>
                </View>
              </View>
            </Card>
          ))}
          <Small style={{ fontSize: 11 }}>
            Комментарии «Кактус» находит сам — оставляйте их в Instagram как обычно, они появятся здесь в течение получаса. Лайк: нажмите «Лайкнуть»,
            поставьте его в Instagram и вернитесь.
          </Small>
        </>
      ) : null}
      <ConfirmDialog
        visible={!!ask}
        title="Поставили лайк?"
        message={ask ? `Публикация: ${ask.author.name}, ${KIND[ask.kind].toLowerCase()}` : ''}
        confirmLabel="Да, поставил(а)"
        cancelLabel="Нет"
        destructive={false}
        onCancel={() => setAsk(null)}
        onConfirm={() => {
          const it = ask!;
          setAsk(null);
          void mark(it, true);
        }}
      />
    </Screen>
  );
}
