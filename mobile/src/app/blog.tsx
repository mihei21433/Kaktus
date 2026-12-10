/**
 * «Блог»: рилсы, посты и сторис участника за период, подписчики, поддержка команды и мои публикации
 * (кто прокомментировал, кто лайкнул, кто ещё нет).
 * Публикации добавляются ссылкой («Добавить публикацию»). Если владелец настроит Meta — можно подключить Instagram, тогда они придут сами.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { BlogCounts, FollowersCard, MediaCard } from '@/components/blog-ui';
import { LoadState } from '@/components/mod-ui';
import { ApiError, api } from '@/data/api';
import { type BlogPeriod, connectInstagram, type IgStatus, igErrorText, type MemberBlog, PERIODS } from '@/data/blog';
import { useQuery } from '@/data/mod';
import { useApp } from '@/data/store';
import { Button, Caption, Card, ConfirmDialog, Header, LinkButton, Screen, Segmented, Small, ui } from '@/ui';
import { colors, font } from '@/theme';

export default function BlogScreen() {
  const { ig, reason } = useLocalSearchParams<{ ig?: string; reason?: string }>();
  const { showError } = useApp();
  const status = useQuery<IgStatus>('/v1/me/instagram');
  const [period, setPeriod] = useState<BlogPeriod>('week');
  const blog = useQuery<MemberBlog>(status.data ? `/v1/me/blog?period=${period}` : null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);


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
    <Screen header={<Header title="Личный блог" onBack={() => (router.canGoBack() ? router.back() : router.replace('/home'))} rightLabel={s ? 'Лента' : undefined} onRight={s ? () => router.push('/blog-feed') : undefined} />}>
      {!s ? <LoadState loading={status.loading} error={status.error} onRetry={status.reload} /> : null}

      {s ? (
        <>
          <Button title="+ Добавить рилс, пост или сторис" onPress={() => router.push('/blog-add')} />
          {s.connected && !s.needsReconnect ? (
            <View style={[ui.row, { justifyContent: 'space-between' }]}>
              <Small style={{ fontSize: 12 }} color={colors.green}>
                ● @{s.username}
                {s.lastSyncAt ? ` · обновлено ${new Date(s.lastSyncAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}` : ' · загружаем…'}
              </Small>
              <LinkButton title={busy ? 'Обновляем…' : 'Обновить'} color={colors.blue} onPress={() => !busy && void syncNow()} />
            </View>
          ) : null}
          {s.configured && (!s.connected || s.needsReconnect) ? (
            <Card style={{ gap: 8 }}>
              <Text style={[font.title, { fontSize: 14 }]}>{s.needsReconnect ? 'Подключите Instagram заново' : 'Считать автоматически'}</Text>
              <Small style={{ fontSize: 12 }}>
                Подключите Instagram — посты, рилсы, сторис, подписчики и комментарии команды будут считаться сами, без ссылок.
              </Small>
              {s.login === 'facebook' ? (
                <Small style={{ fontSize: 12 }}>
                  Нужно: Instagram в режиме «Автор» (профессиональный), аккаунт Facebook и приглашение тестировщика от владельца потока. Вход — через
                  Facebook, там выберите свой Instagram.
                </Small>
              ) : (
                <Small style={{ fontSize: 12 }}>Нужен профессиональный аккаунт «Автор».</Small>
              )}
              <Small style={{ fontSize: 12 }}>Лайки и подписки Instagram не показывает никому — их по-прежнему отмечают вручную.</Small>
              <LinkButton
                title={busy ? 'Открываем…' : s.login === 'facebook' ? 'Подключить через Facebook' : 'Подключить Instagram'}
                color={colors.blue}
                onPress={() => !busy && void connect()}
              />
            </Card>
          ) : null}
          <Segmented<BlogPeriod> value={period} onChange={setPeriod} options={PERIODS} />
          {!blog.data ? <LoadState loading={blog.loading} error={blog.error} onRetry={blog.reload} /> : null}
          {blog.data ? (
            <>
              <BlogCounts counts={blog.data.counts} />
              {blog.data.followers ? <FollowersCard followers={blog.data.followers} period={period} /> : null}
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
              {!blog.data.media.length ? (
                <Small>
                  {s.connected
                    ? 'За этот период публикаций нет.'
                    : 'За этот период публикаций нет. Вышел рилс, пост или сторис — добавьте ссылку кнопкой выше, и команда увидит.'}
                </Small>
              ) : null}
              {blog.data.media.map((m) => (
                <MediaCard key={m.id} m={m} onPress={() => router.push({ pathname: '/blog-post/[id]', params: { id: m.id } })} onRemove={() => setRemoving(m.id)} />
              ))}
            </>
          ) : null}
          {s.connected ? (
            <LinkButton
              title="Отключить Instagram"
              color={colors.textMuted}
              onPress={async () => {
                await api('POST', '/v1/me/instagram/disconnect');
                await Promise.all([status.reload(), blog.reload()]);
              }}
            />
          ) : null}
        </>
      ) : null}
      <ConfirmDialog
        visible={!!removing}
        title="Убрать публикацию?"
        message="Она пропадёт из «Блога» и ленты команды вместе с отметками коллег. В Instagram ничего не изменится."
        confirmLabel="Убрать"
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          const id = removing!;
          setRemoving(null);
          try {
            await api('DELETE', `/v1/me/blog/media/${id}`);
            await blog.reload();
          } catch (e) {
            showError(e instanceof ApiError ? e.message : 'Не получилось убрать');
          }
        }}
      />
    </Screen>
  );
}
