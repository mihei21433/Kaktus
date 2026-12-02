import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Avatar, LoadState } from '@/components/mod-ui';
import { Overview, ROLE_LABEL, useQuery } from '@/data/mod';
import { AppVersionRow } from '@/components/app-updates';
import { useApp } from '@/data/store';
import { DigestCard } from '@/components/digest-card';
import { Caption, Card, ConfirmDialog, Header, RowLink, Screen, Small } from '@/ui';
import { colors, font } from '@/theme';

export default function ModSettingsScreen() {
  const { state, actions } = useApp();
  const { data, error, loading, reload } = useQuery<Overview>('/v1/mod/overview');
  const [logout, setLogout] = useState(false);
  const account = state.account;

  return (
    <Screen inTabs header={<Header title="Настройки" />}>
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }} onPress={() => router.push('/account')}>
        <Avatar name={state.profile.name || '?'} size={48} uri={state.profile.avatarUrl} />
        <View style={{ flex: 1, gap: 2 }}>
          <Caption>{account?.platformRole ? ROLE_LABEL[account.platformRole] : 'Аккаунт команды'}</Caption>
          <Text style={font.title}>{state.profile.name || 'Без имени'}</Text>
          {state.profile.phone || account?.phone || account?.email ? <Small>{state.profile.phone || account?.phone || account?.email}</Small> : null}
        </View>
        <Small color={colors.blue}>Изменить</Small>
      </Card>
      <Caption>Потоки</Caption>
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      {data?.streams.map((s) => (
        <Card key={s.id} style={{ paddingVertical: 0 }}>
          <RowLink
            title={s.name}
            subtitle={`${ROLE_LABEL[s.myRole] ?? 'Модератор'} · правила, команда, нормы, код`}
            onPress={() => router.push({ pathname: '/mod/stream-settings/[id]', params: { id: s.id } })}
          />
        </Card>
      ))}
      <Caption>Утренняя сводка</Caption>
      <DigestCard />
      {account?.platformRole === 'owner' ? (
        <>
          <Caption>Платформа</Caption>
          <Card style={{ paddingVertical: 0 }}>
            <RowLink title="Тренеры" subtitle="видят все потоки, создают потоки, назначают команду" onPress={() => router.push('/mod/trainers')} />
          </Card>
        </>
      ) : null}
      <Card style={{ paddingVertical: 0 }}>
        <RowLink title="Код входа" subtitle="личный код для входа на другом телефоне, вместо SMS" onPress={() => router.push('/my-code')} />
        <RowLink title="Документы" subtitle="соглашение, политика, обязательство модератора" onPress={() => router.push('/consent-settings')} />
        <AppVersionRow />
      </Card>
      <Card style={{ paddingVertical: 0 }}>
        <RowLink title="Сменить аккаунт" subtitle="модератор и участник на одном телефоне" onPress={() => router.push('/accounts')} />
        <RowLink title="Инструкция для команды" subtitle="роли, потоки, ежедневная работа, анализы, шаги" onPress={() => router.push('/mod/guide')} />
      </Card>
      <RowLink title="Выйти из аккаунта" color={colors.red} onPress={() => setLogout(true)} />
      <ConfirmDialog
        visible={logout}
        title="Выйти из аккаунта?"
        message="Данные потоков останутся на сервере. Войти снова — по личному коду входа: сохраните его заранее («Код входа» выше)."
        confirmLabel="Выйти"
        onCancel={() => setLogout(false)}
        onConfirm={async () => {
          setLogout(false);
          await actions.logout();
          router.replace('/');
        }}
      />
    </Screen>
  );
}
