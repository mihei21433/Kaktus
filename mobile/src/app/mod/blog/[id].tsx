/** Тренер и команда: «Блог потока» — рилсы, посты, сторис, подписчики и поддержка коллег по каждому участнику за период. */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { LoadState } from '@/components/mod-ui';
import { type BlogPeriod, PERIODS, type StreamBlog } from '@/data/blog';
import { useQuery } from '@/data/mod';
import { formatNumber } from '@/lib/date';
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
            {data.total} участников · публиковались за период: {data.active} · Instagram подключён: {data.connected}
          </Small>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {[
              { label: 'Рилсы', value: String(data.totals.reels) },
              { label: 'Посты', value: String(data.totals.posts) },
              { label: 'Сторис', value: String(data.totals.stories ?? 0) },
              { label: 'Поддержка', value: data.totals.supportRate === null ? '—' : `${Math.round(data.totals.supportRate * 100)}%` },
            ].map((x) => (
              <Card key={x.label} style={{ flex: 1, gap: 2, padding: 8 }}>
                <Small style={{ fontSize: 11 }}>{x.label}</Small>
                <Text style={[font.h2, { fontSize: 20 }]}>{x.value}</Text>
              </Card>
            ))}
          </View>
          <Card style={{ gap: 0, paddingVertical: 4 }}>
            <View style={[ui.row, { paddingVertical: 6, gap: 4 }]}>
              <Small style={{ flex: 1, fontSize: 10 }}>Участник</Small>
              <Small style={{ width: 34, textAlign: 'center', fontSize: 10 }}>Рилсы</Small>
              <Small style={{ width: 34, textAlign: 'center', fontSize: 10 }}>Посты</Small>
              <Small style={{ width: 38, textAlign: 'center', fontSize: 10 }}>Сторис</Small>
              <Small style={{ width: 48, textAlign: 'center', fontSize: 10 }}>Комм. коллегам</Small>
              <Small style={{ width: 48, textAlign: 'center', fontSize: 10 }}>Лайки коллегам</Small>
            </View>
            {data.members.map((m) => (
              <Pressable
                key={m.membershipId}
                onPress={() => router.push({ pathname: '/mod/blog-member/[id]', params: { id: m.membershipId, name: m.name } })}
                style={[ui.row, { paddingVertical: 10, gap: 4, borderTopWidth: 1, borderTopColor: colors.border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600' }} numberOfLines={1}>
                    {m.name}
                  </Text>
                  {m.followers != null ? (
                    <Text style={{ color: colors.textMuted, fontSize: 11 }} numberOfLines={1}>
                      {formatNumber(m.followers)} подп.
                      {m.followersDelta ? (
                        <Text style={{ color: m.followersDelta > 0 ? colors.green : colors.red }}>
                          {' '}
                          {m.followersDelta > 0 ? '+' : '−'}
                          {formatNumber(Math.abs(m.followersDelta))}
                        </Text>
                      ) : null}
                    </Text>
                  ) : m.instagram ? null : (
                    <Text style={{ color: colors.textMuted, fontSize: 11 }}>по ссылкам</Text>
                  )}
                </View>
                <Text style={{ width: 34, textAlign: 'center', color: m.reels ? colors.text : colors.red, fontSize: 13 }}>{m.reels}</Text>
                <Text style={{ width: 34, textAlign: 'center', color: colors.text, fontSize: 13 }}>{m.posts}</Text>
                <Text style={{ width: 38, textAlign: 'center', color: colors.text, fontSize: 13 }}>{m.stories ?? 0}</Text>
                <Text style={{ width: 48, textAlign: 'center', color: tone(m.commentsGiven, m.teamMedia), fontSize: 13 }}>{share(m.commentsGiven, m.teamMedia)}</Text>
                <Text style={{ width: 48, textAlign: 'center', color: tone(m.likesGiven, m.teamMedia), fontSize: 13 }}>{share(m.likesGiven, m.teamMedia)}</Text>
              </Pressable>
            ))}
          </Card>
          <Small style={{ fontSize: 11 }}>
            Нажмите на участника — его публикации со ссылками и кто из команды прокомментировал и лайкнул каждую. «7/14» — поддержал 7 из 14
            публикаций коллег за период. У подключивших Instagram посты, сторис, подписчики и комментарии считаются сами; остальные добавляют
            публикации ссылкой («по ссылкам»). Лайки Instagram не показывает — их участники отмечают сами.
          </Small>
        </>
      ) : null}
    </Screen>
  );
}
