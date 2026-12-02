/**
 * «Блог»: Instagram участника. Не подключён — карточка подключения; подключён — рилсы и посты за период,
 * поддержка команды и мои публикации (кто прокомментировал, кто лайкнул, кто ещё нет).
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';

import { LoadState } from '@/components/mod-ui';
import { ApiError, api } from '@/data/api';
import { type BlogPeriod, connectInstagram, type IgStatus, igErrorText, KIND, type MemberBlog, PERIODS } from '@/data/blog';
import { useQuery } from '@/data/mod';
import { useApp } from '@/data/store';
import { formatDayMonth, formatNumber } from '@/lib/date';
import { Button, Caption, Card, Header, LinkButton, Screen, Segmented, Small, ui } from '@/ui';
import { colors, font } from '@/theme';

export default function BlogScreen() {
  const { ig, reason } = useLocalSearchParams<{ ig?: string; reason?: string }>();
  const { showError } = useApp();
  const status = useQuery<IgStatus>('/v1/me/instagram');
  const [period, setPeriod] = useState<BlogPeriod>('week');
  const blog = useQuery<MemberBlog>(status.data?.connected ? `/v1/me/blog?period=${period}` : null);
  const [busy, setBusy] = useState(false);

  // Возврат из Instagram в веб-версии: …/blog?ig=ok|error
  useEffect(() => {
    if (ig === 'error') showError(igErrorText(reason));
  }, [ig, reason, showError]);

  const connect = async () => {
    setBusy(true);
    try {
      const r = await connectInstagram();
      if (r === 'error') showError(igErrorText());
      await status.reload();
    } catch (e) {
      showError(e instanceof ApiError ? e.message : 'Не получилось открыть вход в Instagram');
    } finally {
      setBusy(false);
    }
  };
  const syncNow = async () => {
    setBusy(true);
    try {
      await api('POST', '/v1/me/instagram/sync');
      await Promise.all([status.reload(), blog.reload()]);
    } catch (e) {
      showError(e instanceof ApiError ? e.message : 'Не получилось обновить');
    } finally {
      setBusy(false);
    }
  };

  const s = status.data;
  return (
    <Screen inTabs header={<Header title="Блог" rightLabel={s?.connected ? 'Лента' : undefined} onRight={s?.connected ? () => router.push('/blog-feed') : undefined} />}>
      {!s ? <LoadState loading={status.loading} error={status.error} onRetry={status.reload} /> : null}

      {s && (!s.connected || s.needsReconnect) ? (
        <>
          <Card style={{ alignItems: 'center', gap: 12, paddingVertical: 20 }}>
            <Text style={[font.title, { fontSize: 18 }]}>{s.needsReconnect ? 'Подключите Instagram заново' : 'Подключите Instagram'}</Text>
            <Small style={{ textAlign: 'center', lineHeight: 20 }}>
              {s.needsReconnect
                ? 'Доступ к Instagram истёк или был отключён — войдите ещё раз, публикации подтянутся сами.'
                : 'Рилсы, посты и комментарии команды будут приходить сами — вносить ничего не нужно.'}
            </Small>
            <Button title={busy ? 'Открываем Instagram…' : 'Подключить Instagram'} disabled={busy || !s.configured} onPress={connect} style={{ alignSelf: 'stretch' }} />
            {!s.configured ? <Small style={{ fontSize: 12 }} color={colors.orange}>Подключение ещё не настроено владельцем — загляните позже.</Small> : null}
          </Card>
          <Caption>Что приложение видит</Caption>
          <Card style={{ gap: 8 }}>
            <Small color={colors.text}>✓ Ваши рилсы и посты: дата, ссылка, лайки, комментарии</Small>
            <Small color={colors.text}>✓ Кто из команды оставил комментарии под ними</Small>
            <Small color={colors.text}>✓ Лайки коллегам, которые вы отмечаете в «Кактусе»</Small>
            <Small>✕ Директ, подписчики, пароль — не видит. Ничего не публикует за вас.</Small>
          </Card>
          <Small style={{ fontSize: 12 }}>
            Нужен профессиональный аккаунт «Автор» — это бесплатно: Instagram → Настройки → «Тип аккаунта и инструменты». Отключить можно в любой
            момент здесь же.
          </Small>
        </>
      ) : null}

      {s?.connected && !s.needsReconnect ? (
        <>
          <View style={[ui.row, { justifyContent: 'space-between' }]}>
            <Small style={{ fontSize: 12 }} color={colors.green}>
              ● @{s.username}
              {s.lastSyncAt ? ` · обновлено ${new Date(s.lastSyncAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}` : ' · загружаем…'}
            </Small>
            <LinkButton title={busy ? 'Обновляем…' : 'Обновить'} color={colors.blue} onPress={() => !busy && void syncNow()} />
          </View>
          <Segmented<BlogPeriod> value={period} onChange={setPeriod} options={PERIODS} />
          {!blog.data ? <LoadState loading={blog.loading} error={blog.error} onRetry={blog.reload} /> : null}
          {blog.data ? (
            <>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Card style={{ flex: 1, gap: 2 }}>
                  <Caption>Рилсы</Caption>
                  <Text style={[font.h1, { fontSize: 30 }]}>{blog.data.counts.reels}</Text>
                </Card>
                <Card style={{ flex: 1, gap: 2 }}>
                  <Caption>Посты</Caption>
                  <Text style={[font.h1, { fontSize: 30 }]}>{blog.data.counts.posts}</Text>
                </Card>
              </View>
              {blog.data.supportRate !== null ? (
                <Card background={colors.greenDim} borderColor="#2C5A3C" style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={[font.title, { fontSize: 14 }]}>Поддержка от команды</Text>
                    <Small style={{ fontSize: 12 }}>доля коллег, поддержавших ваши публикации</Small>
                  </View>
                  <Text style={{ color: colors.green, fontSize: 20, fontWeight: '800' }}>{Math.round(blog.data.supportRate * 100)}%</Text>
                </Card>
              ) : null}
              <Caption>Мои публикации</Caption>
              {!blog.data.media.length ? <Small>За этот период публикаций нет. Новые появятся в течение получаса после выхода.</Small> : null}
              {blog.data.media.map((m) => (
                <Pressable key={m.id} onPress={() => router.push({ pathname: '/blog-post/[id]', params: { id: m.id } })}>
                  <Card style={{ gap: 4 }}>
                    <View style={[ui.row, { justifyContent: 'space-between' }]}>
                      <Text style={[font.title, { fontSize: 14 }]}>
                        {KIND[m.kind]} · {formatDayMonth(m.publishedAt.slice(0, 10))}
                      </Text>
                      <LinkButton title="Открыть ↗" color={colors.blue} onPress={() => void Linking.openURL(m.permalink)} />
                    </View>
                    <Small style={{ fontSize: 12 }}>
                      {formatNumber(m.likeCount ?? 0)} лайков · {formatNumber(m.commentsCount ?? 0)} комм.
                    </Small>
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
                        Ещё не поддержали: {m.notSupported.join(', ')}
                      </Small>
                    ) : null}
                  </Card>
                </Pressable>
              ))}
            </>
          ) : null}
          <LinkButton
            title="Отключить Instagram"
            color={colors.textMuted}
            onPress={async () => {
              await api('POST', '/v1/me/instagram/disconnect');
              await status.reload();
            }}
          />
        </>
      ) : null}
    </Screen>
  );
}
