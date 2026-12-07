/** Архив и удаление потока: архивируют владелец и тренеры, удаляет навсегда только владелец (с вводом названия). */
import { router } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';

import { api, ApiError } from '@/data/api';
import { useApp } from '@/data/store';
import { Button, Caption, Card, ConfirmDialog, Field, Small } from '@/ui';
import { colors, font } from '@/theme';

export function StreamLifecycleCard({ streamId, name, archived, onChanged }: { streamId: string; name: string; archived: boolean; onChanged: () => void }) {
  const { state, showError } = useApp();
  const role = state.account?.platformRole;
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  if (!role) return null;

  const run = async (fn: () => Promise<unknown>, after: () => void) => {
    setBusy(true);
    try {
      await fn();
      after();
    } catch (e) {
      showError(e instanceof ApiError ? e.message : 'Не получилось');
    } finally {
      setBusy(false);
    }
  };
  const matches = typed.trim().toLowerCase() === name.trim().toLowerCase();

  return (
    <>
    <Caption>Поток</Caption>
    <Card style={{ gap: 10 }}>
      {archived ? (
        <>
          <Text style={font.title}>Поток в архиве</Text>
          <Small color={colors.text}>Его не видно в списках, вступить по коду нельзя, напоминания не приходят. Данные сохранены.</Small>
          <Button title="Вернуть из архива" variant="blue" small disabled={busy} onPress={() => void run(() => api('POST', `/v1/mod/streams/${streamId}/unarchive`), onChanged)} />
        </>
      ) : (
        <>
          <Small color={colors.text}>
            Поток завершился или больше не нужен — отправьте его в архив: он пропадёт из списков, вступить будет нельзя, данные сохранятся.
          </Small>
          <Button title="Отправить в архив" variant="secondary" small disabled={busy} onPress={() => setConfirmArchive(true)} />
        </>
      )}

      {role === 'owner' ? (
        deleting ? (
          <Card borderColor="#5A2A2A" style={{ gap: 8 }}>
            <Text style={[font.title, { color: colors.red }]}>Удалить поток навсегда</Text>
            <Small color={colors.text}>
              Удалятся все данные участников этого потока — задачи, заявления, шаги, анализы и бланки. Вернуть будет нельзя. Чтобы подтвердить,
              введите название: «{name}»
            </Small>
            <Field value={typed} onChangeText={setTyped} placeholder={name} autoCapitalize="none" focusColor={colors.red} />
            <Button
              title={busy ? 'Удаляем…' : 'Удалить навсегда'}
              variant="danger"
              small
              disabled={!matches || busy}
              onPress={() =>
                void run(
                  () => api('DELETE', `/v1/mod/streams/${streamId}`, { confirmName: typed }),
                  () => router.replace('/streams'),
                )
              }
            />
            <Button
              title="Отмена"
              variant="secondary"
              small
              onPress={() => {
                setDeleting(false);
                setTyped('');
              }}
            />
          </Card>
        ) : (
          <Button title="Удалить поток навсегда" variant="secondary" small onPress={() => setDeleting(true)} />
        )
      ) : null}

      <ConfirmDialog
        visible={confirmArchive}
        title={`Отправить «${name}» в архив?`}
        message="Поток пропадёт из списков команды, вступить по коду будет нельзя, напоминания остановятся. Данные сохранятся — поток можно вернуть."
        confirmLabel="В архив"
        destructive={false}
        onCancel={() => setConfirmArchive(false)}
        onConfirm={() => {
          setConfirmArchive(false);
          void run(() => api('POST', `/v1/mod/streams/${streamId}/archive`), () => router.replace('/streams'));
        }}
      />
    </Card>
    </>
  );
}
