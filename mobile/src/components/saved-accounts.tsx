/** Сохранённые на телефоне аккаунты: переключение одним нажатием. */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import { Avatar } from '@/components/mod-ui';
import { loadAccounts, type SavedAccount } from '@/data/accounts';
import { useApp } from '@/data/store';
import { Card, ConfirmDialog, LinkButton, Small, ui } from '@/ui';
import { colors } from '@/theme';

export function useSavedAccounts() {
  const [list, setList] = useState<SavedAccount[]>([]);
  const reload = useCallback(() => {
    void loadAccounts().then(setList);
  }, []);
  useFocusEffect(reload);
  return { list, reload };
}

export function SavedAccountsList({ list, onChanged, allowForget }: { list: SavedAccount[]; onChanged: () => void; allowForget?: boolean }) {
  const { actions, showError } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [forget, setForget] = useState<SavedAccount | null>(null);

  const go = async (a: SavedAccount) => {
    setBusy(a.id);
    try {
      const err = await actions.switchAccount(a.id);
      if (err) {
        showError(err);
        onChanged();
        return;
      }
      router.replace('/');
    } finally {
      setBusy(null);
    }
  };

  if (!list.length) return null;
  return (
    <Card style={{ gap: 12 }}>
      {list.map((a) => (
        <View key={a.id} style={[ui.row, { gap: 10 }]}>
          <Avatar name={a.name} size={34} uri={a.avatarUrl} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 15 }} numberOfLines={1}>
              {a.name}
            </Text>
            <Small style={{ fontSize: 12 }}>{a.role}</Small>
          </View>
          <View style={{ flexDirection: 'row', gap: 14 }}>
            <LinkButton title={busy === a.id ? 'Входим…' : 'Перейти'} color={colors.blue} onPress={() => !busy && void go(a)} />
            {allowForget ? <LinkButton title="Убрать" color={colors.textMuted} onPress={() => setForget(a)} /> : null}
          </View>
        </View>
      ))}
      <ConfirmDialog
        visible={!!forget}
        title={`Убрать «${forget?.name ?? ''}» с этого телефона?`}
        message="Аккаунт и его данные останутся на сервере — войти снова можно по личному коду."
        confirmLabel="Убрать"
        onCancel={() => setForget(null)}
        onConfirm={async () => {
          const a = forget!;
          setForget(null);
          await actions.forgetSavedAccount(a.id);
          onChanged();
        }}
      />
    </Card>
  );
}
