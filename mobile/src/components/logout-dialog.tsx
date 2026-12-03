/**
 * «Выйти из аккаунта»: по умолчанию аккаунт остаётся на телефоне — вернуться можно без кода
 * (стартовый экран → «Перейти»). Команде (владелец, тренер, модератор) — напоминание про личный код:
 * без него на другом телефоне не войти. Полный выход — отдельной ссылкой, с ещё одним подтверждением.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { useApp } from '@/data/store';
import { ConfirmDialog, LinkButton, Small } from '@/ui';
import { colors } from '@/theme';

export function LogoutDialog({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { state, actions, showError } = useApp();
  const [full, setFull] = useState(false);
  const a = state.account;
  const team = !!a?.platformRole || !!a?.isModerator;
  const noCode = !a?.loginCodeSetAt;

  const keep = async () => {
    onClose();
    const err = await actions.logoutKeep();
    if (err) return showError(err);
    router.replace('/');
  };
  const forget = async () => {
    setFull(false);
    await actions.logout();
    router.replace('/');
  };

  return (
    <>
      <ConfirmDialog
        visible={visible && !full}
        title="Выйти из аккаунта?"
        message="Аккаунт останется на этом телефоне: вернуться можно на стартовом экране — кнопка «Перейти», без кода."
        confirmLabel="Выйти"
        destructive={false}
        onCancel={onClose}
        onConfirm={() => void keep()}>
        <View style={{ gap: 8, marginTop: 10 }}>
          {team ? (
            <Small style={{ fontSize: 12 }} color={colors.orange}>
              {noCode
                ? 'У вас ещё нет личного кода входа. Без него на другом телефоне не войти — получите и запишите его.'
                : 'На другом телефоне войти можно только по личному коду. Проверьте, что он у вас записан.'}
            </Small>
          ) : null}
          <LinkButton
            title={noCode ? 'Получить код входа' : 'Мой код входа'}
            color={colors.blue}
            onPress={() => {
              onClose();
              router.push('/my-code');
            }}
          />
          <LinkButton title="Выйти и убрать с телефона" color={colors.textMuted} onPress={() => setFull(true)} />
        </View>
      </ConfirmDialog>
      <ConfirmDialog
        visible={visible && full}
        title="Убрать аккаунт с телефона?"
        message={
          team
            ? 'Вернуться можно будет только по личному коду входа. Если кода нет — владельцу придётся выпускать новый через сервер.'
            : 'Вернуться можно будет только по личному коду входа (или по коду потока, если вы ещё не вступили).'
        }
        confirmLabel="Убрать и выйти"
        onCancel={() => {
          setFull(false);
          onClose();
        }}
        onConfirm={() => void forget()}
      />
    </>
  );
}
