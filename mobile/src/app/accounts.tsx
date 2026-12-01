/**
 * «Сменить аккаунт»: несколько входов на одном телефоне (например, тестировщик — модератор и участник).
 * Аккаунты раздельные: данные и роли не смешиваются, переключение без кода.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Avatar } from '@/components/mod-ui';
import { SavedAccountsList, useSavedAccounts } from '@/components/saved-accounts';
import { useApp } from '@/data/store';
import { Button, Caption, Card, Header, Screen, Small, ui } from '@/ui';
import { colors } from '@/theme';

export default function AccountsScreen() {
  const { state, actions, showError } = useApp();
  const { list, reload } = useSavedAccounts();
  const [busy, setBusy] = useState(false);
  const a = state.account;
  const role = a?.platformRole === 'owner' ? 'Владелец' : a?.platformRole === 'trainer' ? 'Тренер' : a?.isModerator ? 'Команда потока' : state.membership.stream ? `Участник · ${state.membership.stream.name}` : 'Участник';
  const others = list.filter((x) => x.id !== a?.id);

  const add = async () => {
    setBusy(true);
    try {
      const err = await actions.addAccount();
      if (err) return showError(err);
      router.replace('/start');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen header={<Header title="Сменить аккаунт" onBack={() => router.back()} />}>
      <Caption>Сейчас</Caption>
      <Card style={[ui.row, { gap: 10 }]}>
        <Avatar name={state.profile.name || '?'} size={40} uri={state.profile.avatarUrl} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600' }}>{state.profile.name || 'Без имени'}</Text>
          <Small style={{ fontSize: 12 }}>{role}</Small>
        </View>
        <Small color={colors.green}>✓</Small>
      </Card>
      {others.length ? <Caption>На этом телефоне</Caption> : null}
      <SavedAccountsList list={others} onChanged={reload} allowForget />
      <Button title={busy ? 'Подождите…' : 'Добавить аккаунт'} variant="secondary" disabled={busy} onPress={add} />
      <Small style={{ fontSize: 12 }}>
        Можно держать на одном телефоне несколько аккаунтов — например, модератора и участника — и переключаться без кода входа. Аккаунты не
        смешиваются: у каждого свои данные. Новый аккаунт — вход по личному коду или вступление в поток по коду.
      </Small>
    </Screen>
  );
}
