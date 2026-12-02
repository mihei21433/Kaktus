/** Тренер и команда: «Блог потока» — рилсы, посты и поддержка коллег по каждому участнику за период. */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { LoadState } from '@/components/mod-ui';
import { type BlogPeriod, PERIODS, type StreamBlog } from '@/data/blog';
import { useQuery } from '@/data/mod';
import { Card, Header, Screen, Segmented, Small, ui } from '@/ui';
import { colors, font } from '@/theme';

const share = (n: number, of: number) => (of ? `${n}/${of}` : '—');
const tone = (n: number, of: number) => (!of ? colors.textMuted : n / of >= 0.7 ? colors.green : n / of >= 0.4 ? colors.text : colors.orange);

export default function StreamBlogScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [period, setPeriod] = useState<BlogPeriod>('week');
  const { data, error, loading, reload } = useQuery<StreamBlog>(`/v1/mod/streams/${id}/blog?period=${period}`);

  return (
    <Screen header={<Header title="Блог потока" onBack={() => router.back()} />}>
      <Segmented<BlogPeriod> value={period} onChange={setPeriod} options={PERIODS} />
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      {data ? (
        <>
          <Small style={{ fontSize: 12 }}>
            {data.total} участников · Instagram подключили {data.connected}
            {!data.configured ? ' · подключение Instagram ещё не настроено' : ''}
          </Small>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[
              { label: 'Рилсы', value: String(data.totals.reels) },
              { label: 'Посты', value: String(data.totals.posts) },
              { label: 'Поддержка', value: data.totals.supportRate === null ? '—' : `${Math.round(data.totals.supportRate * 100)}%` },
            ].map((x) => (
              <Card key={x.label} style={{ flex: 1, gap: 2, padding: 10 }}>
                <Small style={{ fontSize: 11 }}>{x.label}</Small>
                <Text style={[font.h2, { fontSize: 22 }]}>{x.value}</Text>
              </Card>
            ))}
          </View>
          <Card style={{ gap: 0, paddingVertical: 4 }}>
            <View style={[ui.row, { paddingVertical: 6, gap: 4 }]}>
              <Small style={{ flex: 1, fontSize: 10 }}>Участник</Small>
              <Small style={{ width: 40, textAlign: 'center', fontSize: 10 }}>Рилсы</Small>
              <Small style={{ width: 40, textAlign: 'center', fontSize: 10 }}>Посты</Small>
              <Small style={{ width: 54, textAlign: 'center', fontSize: 10 }}>Комм. коллегам</Small>
              <Small style={{ width: 54, textAlign: 'center', fontSize: 10 }}>Лайки коллегам</Small>
            </View>
            {data.members.map((m) => (
              <Pressable
                key={m.membershipId}
                onPress={() => router.push({ pathname: '/mod/blog-member/[id]', params: { id: m.membershipId, name: m.name } })}
                style={[ui.row, { paddingVertical: 10, gap: 4, borderTopWidth: 1, borderTopColor: colors.border }]}>
                <Text style={{ flex: 1, color: colors.text, fontSize: 13, fontWeight: '600' }} numberOfLines={1}>
                  {m.name}
                </Text>
                {m.instagram ? (
                  <>
                    <Text style={{ width: 40, textAlign: 'center', color: m.reels ? colors.text : colors.red, fontSize: 13 }}>{m.reels}</Text>
                    <Text style={{ width: 40, textAlign: 'center', color: colors.text, fontSize: 13 }}>{m.posts}</Text>
                    <Text style={{ width: 54, textAlign: 'center', color: tone(m.commentsGiven, m.teamMedia), fontSize: 13 }}>{share(m.commentsGiven, m.teamMedia)}</Text>
                    <Text style={{ width: 54, textAlign: 'center', color: tone(m.likesGiven, m.teamMedia), fontSize: 13 }}>{share(m.likesGiven, m.teamMedia)}</Text>
                  </>
                ) : (
                  <Text style={{ width: 196, textAlign: 'center', color: colors.textMuted, fontSize: 12 }}>Instagram не подключён</Text>
                )}
              </Pressable>
            ))}
          </Card>
          <Small style={{ fontSize: 11 }}>
            Нажмите на участника — его публикации со ссылками и кто из команды прокомментировал и лайкнул каждую. «7/14» — поддержал 7 из 14
            публикаций коллег за период.
          </Small>
        </>
      ) : null}
    </Screen>
  );
}
