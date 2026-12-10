/** «Блог»: общие части экранов участника и команды — счётчики, подписчики, карточка публикации. */
import { Linking, Pressable, Text, View } from 'react-native';

import { type BlogMedia, type BlogPeriod, type Followers, KIND, PERIOD_WORD } from '@/data/blog';
import { formatDayMonth, formatNumber } from '@/lib/date';
import { Caption, Card, LinkButton, Small, ui } from '@/ui';
import { colors, font } from '@/theme';

/** Рилсы, посты, сторис — три плитки. */
export function BlogCounts({ counts, size = 30 }: { counts: { reels: number; posts: number; stories?: number }; size?: number }) {
  const items = [
    { label: 'Рилсы', value: counts.reels },
    { label: 'Посты', value: counts.posts },
    { label: 'Сторис', value: counts.stories ?? 0 },
  ];
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      {items.map((x) => (
        <Card key={x.label} style={{ flex: 1, gap: 2 }}>
          <Caption>{x.label}</Caption>
          <Text style={[font.h1, { fontSize: size }]}>{x.value}</Text>
        </Card>
      ))}
    </View>
  );
}

const signed = (n: number) => (n > 0 ? `+${formatNumber(n)}` : n < 0 ? `−${formatNumber(-n)}` : '0');

/** Подписчики: сколько сейчас, рост за период и столбики по дням. Только у подключивших Instagram. */
export function FollowersCard({ followers, period }: { followers: Followers; period: BlogPeriod }) {
  const h = followers.history;
  const min = Math.min(...h.map((x) => x.followers));
  const max = Math.max(...h.map((x) => x.followers));
  const d = followers.delta;
  return (
    <Card style={{ gap: 8 }}>
      <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'flex-end' }]}>
        <View>
          <Caption>Подписчики</Caption>
          <Text style={[font.h1, { fontSize: 28 }]}>{formatNumber(followers.count)}</Text>
        </View>
        {d !== null ? (
          <Text style={{ color: d > 0 ? colors.green : d < 0 ? colors.red : colors.textMuted, fontSize: 15, fontWeight: '700' }}>
            {signed(d)} {PERIOD_WORD[period]}
          </Text>
        ) : null}
      </View>
      {h.length >= 2 ? (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 40 }}>
          {h.map((x) => (
            <View
              key={x.day}
              style={{
                flex: 1,
                maxWidth: 14,
                borderRadius: 2,
                backgroundColor: colors.green,
                opacity: 0.75,
                height: max === min ? 20 : 6 + ((x.followers - min) / (max - min)) * 34,
              }}
            />
          ))}
        </View>
      ) : (
        <Small style={{ fontSize: 12 }}>График роста появится через пару дней.</Small>
      )}
    </Card>
  );
}

/**
 * Карточка публикации: вид, дата, ссылка; у рилсов и постов — кто из команды прокомментировал и лайкнул,
 * у сторис — просмотры и ответы (поддержку на сторис Instagram не показывает).
 */
export function MediaCard({ m, onPress, onRemove, pendingLabel = 'Ещё не поддержали' }: { m: BlogMedia; onPress?: () => void; onRemove?: () => void; pendingLabel?: string }) {
  const story = m.kind === 'story';
  const body = (
    <Card style={{ gap: 4 }} borderColor={story ? '#5B3F6E' : undefined}>
      <View style={[ui.row, { justifyContent: 'space-between' }]}>
        <Text style={[font.title, { fontSize: 14 }]}>
          {KIND[m.kind]} · {formatDayMonth(m.publishedAt.slice(0, 10))}
        </Text>
        <LinkButton title="Открыть ↗" color={colors.blue} onPress={() => void Linking.openURL(m.permalink)} />
      </View>
      {story ? (
        <Small style={{ fontSize: 12 }}>
          {m.views != null ? `${formatNumber(m.views)} просмотров` : m.manual ? 'добавлена ссылкой' : 'просмотры недоступны'}
          {m.replies != null ? ` · ${formatNumber(m.replies)} ответов` : ''}
        </Small>
      ) : (
        <>
          {m.likeCount != null ? (
            <Small style={{ fontSize: 12 }}>
              {formatNumber(m.likeCount ?? 0)} лайков · {formatNumber(m.commentsCount ?? 0)} комм.
            </Small>
          ) : null}
          <Small style={{ fontSize: 12 }} color={colors.text}>
            <Text style={{ color: colors.green, fontWeight: '600' }}>Комментарии: </Text>
            {m.commented.length ? m.commented.join(', ') : '—'}
          </Small>
          <Small style={{ fontSize: 12 }} color={colors.text}>
            <Text style={{ color: colors.red, fontWeight: '600' }}>Лайки: </Text>
            {m.liked.length ? m.liked.join(', ') : '—'}
          </Small>
          {m.notSupported.length ? (
            <Small style={{ fontSize: 12 }} color={colors.orange}>
              {pendingLabel}: {m.notSupported.join(', ')}
            </Small>
          ) : null}
        </>
      )}
      {m.manual && onRemove ? <LinkButton title="Убрать" color={colors.textMuted} onPress={onRemove} /> : null}
    </Card>
  );
  return story || !onPress ? body : <Pressable onPress={onPress}>{body}</Pressable>;
}
