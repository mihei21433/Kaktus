/** Публикация участника: ссылка, лайки и комментарии, кто из команды поддержал. */
import { router, useLocalSearchParams } from 'expo-router';
import { Linking, Text, View } from 'react-native';

import { LoadState } from '@/components/mod-ui';
import { KIND, type MemberBlog } from '@/data/blog';
import { useQuery } from '@/data/mod';
import { formatDayMonth, formatNumber } from '@/lib/date';
import { Button, Caption, Card, Header, Screen, Small, ui } from '@/ui';
import { colors, font } from '@/theme';

export default function BlogPostScreen() {
  const { id, member } = useLocalSearchParams<{ id: string; member?: string }>();
  const path = member ? `/v1/mod/members/${member}/blog?period=stream` : '/v1/me/blog?period=stream';
  const { data, error, loading, reload } = useQuery<MemberBlog>(path);
  const m = data?.media.find((x) => x.id === id);

  return (
    <Screen header={<Header title="Публикация" onBack={() => router.back()} />}>
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      {data && !m ? <Small>Публикация не найдена.</Small> : null}
      {m ? (
        <>
          <Card style={{ gap: 6 }}>
            <Text style={[font.title, { fontSize: 16 }]}>
              {KIND[m.kind]} · {formatDayMonth(m.publishedAt.slice(0, 10))}
            </Text>
            {m.likeCount !== null ? (
              <Small>
                {formatNumber(m.likeCount ?? 0)} лайков · {formatNumber(m.commentsCount ?? 0)} комментариев
              </Small>
            ) : null}
            <Button title="Открыть в Instagram ↗" variant="secondary" small onPress={() => void Linking.openURL(m.permalink)} />
          </Card>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[
              { n: m.commented.length, label: 'прокомментировали', c: colors.green, bg: colors.greenDim },
              { n: m.liked.length, label: 'лайкнули', c: colors.red, bg: '#3A1A1E' },
              { n: m.notSupported.length, label: 'не поддержали', c: colors.orange, bg: colors.orangeDim },
            ].map((x) => (
              <View key={x.label} style={{ flex: 1, backgroundColor: x.bg, borderRadius: 12, padding: 10, alignItems: 'center' }}>
                <Text style={{ color: x.c, fontSize: 20, fontWeight: '800' }}>{x.n}</Text>
                <Small style={{ fontSize: 11, textAlign: 'center' }}>{x.label}</Small>
              </View>
            ))}
          </View>
          <Caption>Команда · {m.team.length}</Caption>
          <Card style={{ gap: 0, paddingVertical: 4 }}>
            <View style={[ui.row, { paddingVertical: 6 }]}>
              <Small style={{ flex: 1, fontSize: 11 }}>Участник</Small>
              <Small style={{ width: 56, textAlign: 'center', fontSize: 11 }}>Комм.</Small>
              <Small style={{ width: 56, textAlign: 'center', fontSize: 11 }}>Лайк</Small>
            </View>
            {m.team.map((t) => (
              <View key={t.name} style={[ui.row, { paddingVertical: 9, borderTopWidth: 1, borderTopColor: colors.border }]}>
                <Text style={{ flex: 1, color: colors.text, fontSize: 14 }}>{t.name}</Text>
                <Text style={{ width: 56, textAlign: 'center', color: t.comment ? colors.green : colors.textMuted }}>{t.comment ? '✓' : '—'}</Text>
                <Text style={{ width: 56, textAlign: 'center', color: t.like ? colors.green : colors.textMuted }}>{t.like ? '✓' : '—'}</Text>
              </View>
            ))}
          </Card>
          <Small style={{ fontSize: 11 }}>«Комм.» и «Лайк» коллеги отмечают в «Кактусе» после того, как поставили их в Instagram.</Small>
        </>
      ) : null}
    </Screen>
  );
}
