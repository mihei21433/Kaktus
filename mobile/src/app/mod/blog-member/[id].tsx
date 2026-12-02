/** Команда: публикации участника за период и поддержка от коллег. */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';

import { LoadState } from '@/components/mod-ui';
import { type BlogPeriod, KIND, type MemberBlog, PERIODS } from '@/data/blog';
import { useQuery } from '@/data/mod';
import { formatDayMonth } from '@/lib/date';
import { Card, Header, LinkButton, Screen, Segmented, Small, ui } from '@/ui';
import { colors, font } from '@/theme';

export default function MemberBlogScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const [period, setPeriod] = useState<BlogPeriod>('week');
  const { data, error, loading, reload } = useQuery<MemberBlog>(`/v1/mod/members/${id}/blog?period=${period}`);

  return (
    <Screen header={<Header title={name ?? 'Блог участника'} onBack={() => router.back()} />}>
      <Segmented<BlogPeriod> value={period} onChange={setPeriod} options={PERIODS} />
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      {data ? (
        <>
          <Small style={{ fontSize: 12 }}>{data.instagram ? `@${data.instagram}` : 'Instagram не подключён'}</Small>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Card style={{ flex: 1 }}>
              <Small style={{ fontSize: 11 }}>Рилсы</Small>
              <Text style={[font.h2, { fontSize: 24 }]}>{data.counts.reels}</Text>
            </Card>
            <Card style={{ flex: 1 }}>
              <Small style={{ fontSize: 11 }}>Посты</Small>
              <Text style={[font.h2, { fontSize: 24 }]}>{data.counts.posts}</Text>
            </Card>
          </View>
          {!data.media.length ? <Small>За этот период публикаций нет.</Small> : null}
          {data.media.map((m) => (
            <Pressable key={m.id} onPress={() => router.push({ pathname: '/blog-post/[id]', params: { id: m.id, member: id } })}>
              <Card style={{ gap: 4 }}>
                <View style={[ui.row, { justifyContent: 'space-between' }]}>
                  <Text style={[font.title, { fontSize: 14 }]}>
                    {KIND[m.kind]} · {formatDayMonth(m.publishedAt.slice(0, 10))}
                  </Text>
                  <LinkButton title="Открыть ↗" color={colors.blue} onPress={() => void Linking.openURL(m.permalink)} />
                </View>
                <Small style={{ fontSize: 12 }} color={colors.text}>
                  <Text style={{ color: colors.green, fontWeight: '600' }}>Комментарии: </Text>
                  {m.commented.join(', ') || '—'}
                </Small>
                <Small style={{ fontSize: 12 }} color={colors.text}>
                  <Text style={{ color: colors.red, fontWeight: '600' }}>Лайки: </Text>
                  {m.liked.join(', ') || '—'}
                </Small>
                {m.notSupported.length ? (
                  <Small style={{ fontSize: 12 }} color={colors.orange}>
                    Не поддержали: {m.notSupported.join(', ')}
                  </Small>
                ) : null}
              </Card>
            </Pressable>
          ))}
        </>
      ) : null}
    </Screen>
  );
}
