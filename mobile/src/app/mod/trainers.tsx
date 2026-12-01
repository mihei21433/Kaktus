/**
 * Тренеры платформы — назначает только владелец.
 * Тренер видит все потоки, создаёт потоки, назначает координаторов и модераторов в любой поток.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { CodeDialog } from '@/components/code-box';
import { Avatar, LoadState } from '@/components/mod-ui';
import { api, ApiError } from '@/data/api';
import { Trainer, useQuery } from '@/data/mod';
import { useApp } from '@/data/store';
import { Button, Card, ConfirmDialog, Field, Header, LinkButton, Screen, Small, ui } from '@/ui';
import { colors } from '@/theme';
import { plural } from '@/lib/date';

export default function TrainersScreen() {
  const { showError } = useApp();
  const { data, error: loadError, loading, reload } = useQuery<{ trainers: Trainer[] }>('/v1/mod/trainers');
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<{ name: string; code: string } | null>(null);
  const [reissue, setReissue] = useState<Trainer | null>(null);
  const [removing, setRemoving] = useState<Trainer | null>(null);

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ loginCode: string | null }>('POST', '/v1/mod/trainers', {
        name: name.trim() || undefined,
        contact: contact.trim() || undefined,
      });
      if (r.loginCode) setIssued({ name: name.trim() || contact.trim(), code: r.loginCode });
      setName('');
      setContact('');
      await reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Не удалось добавить');
    } finally {
      setBusy(false);
    }
  };

  const newCode = async (t: Trainer) => {
    try {
      const r = await api<{ loginCode: string }>('POST', `/v1/mod/trainers/${t.userId}/login-code`);
      setIssued({ name: t.name, code: r.loginCode });
    } catch (e) {
      showError(e instanceof ApiError ? e.message : 'Не удалось выдать код');
    }
  };

  const remove = async (t: Trainer) => {
    try {
      await api('DELETE', `/v1/mod/trainers/${t.userId}`);
      await reload();
    } catch (e) {
      showError(e instanceof ApiError ? e.message : 'Не удалось снять роль');
    }
  };

  return (
    <Screen header={<Header title="Тренеры" onBack={() => router.back()} />}>
      <Small color={colors.text}>
        Тренер видит все потоки, создаёт новые и назначает в любой поток координаторов и модераторов. Работает с участниками и настройками так же, как команда
        потока.
      </Small>
      {!data ? <LoadState loading={loading} error={loadError} onRetry={reload} /> : null}
      {data ? (
        <Card style={{ gap: 12 }}>
          {data.trainers.length === 0 ? <Small>Тренеров пока нет.</Small> : null}
          {data.trainers.map((t) => (
            <View key={t.userId} style={ui.row}>
              <Avatar name={t.name} size={34} uri={t.avatarUrl} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontSize: 15 }}>{t.name}</Text>
                <Small style={{ fontSize: 12 }}>
                  {[t.contact !== t.name ? t.contact : null, t.streams ? `создал(а) ${t.streams} ${plural(t.streams, ['поток', 'потока', 'потоков'])}` : null]
                    .filter(Boolean)
                    .join(' · ') || 'тренер'}
                </Small>
              </View>
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <LinkButton title="Код" color={colors.blue} onPress={() => setReissue(t)} />
                <LinkButton title="Снять" color={colors.red} onPress={() => setRemoving(t)} />
              </View>
            </View>
          ))}
          <View
            style={{
              gap: 8,
              borderTopWidth: 1,
              borderTopColor: colors.border,
              paddingTop: 12,
            }}>
            <Text style={{ color: colors.text, fontSize: 15 }}>Назначить тренера</Text>
            <Field
              value={name}
              onChangeText={(v) => {
                setName(v);
                setError(null);
              }}
              placeholder="Имя"
              focusColor={colors.blue}
            />
            <Field
              value={contact}
              onChangeText={(v) => {
                setContact(v);
                setError(null);
              }}
              placeholder="Телефон (если уже есть аккаунт) — необязательно"
              autoCapitalize="none"
              keyboardType="email-address"
              focusColor={colors.blue}
            />
            {error ? <Text style={{ color: colors.red, fontSize: 13 }}>{error}</Text> : null}
            <Button
              title={busy ? 'Добавляем…' : 'Назначить'}
              variant="blue"
              small
              disabled={(!name.trim() && contact.trim().length < 5) || busy}
              onPress={add}
            />
          </View>
        </Card>
      ) : null}
      <Small style={{ fontSize: 12 }}>
        Тренер видит данные о здоровье участников всех потоков; каждый просмотр попадает в журнал участника. Назначайте только тех, кто подписал обязательство о
        конфиденциальности (оно появится при первом входе в кабинет).
      </Small>

      <ConfirmDialog
        visible={!!reissue}
        title={`Новый код входа: ${reissue?.name ?? ''}?`}
        message="Старый код перестанет работать, а тренер выйдет из аккаунта на всех телефонах."
        confirmLabel="Выдать код"
        destructive={false}
        onCancel={() => setReissue(null)}
        onConfirm={() => {
          const t = reissue!;
          setReissue(null);
          void newCode(t);
        }}
      />
      <ConfirmDialog
        visible={!!removing}
        title={`Снять роль тренера: ${removing?.name ?? ''}?`}
        message="Он перестанет видеть все потоки. В потоках, которые он создал, останется координатором."
        confirmLabel="Снять"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          const t = removing!;
          setRemoving(null);
          void remove(t);
        }}
      />
      <CodeDialog
        code={issued?.code ?? null}
        title={`Код входа: ${issued?.name ?? ''}`}
        text="Передайте код тренеру. Его вводят в приложении: «Уже есть аккаунт — войти по коду»."
        shareText={`Ваш код входа в «Кактус» (тренер): ${issued?.code}. Откройте приложение → «Уже есть аккаунт — войти по коду».`}
        onClose={() => setIssued(null)}
      />
    </Screen>
  );
}
