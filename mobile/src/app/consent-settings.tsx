/** Документы и согласие: какие редакции приняты, тексты документов, разрешения на передачу фото в ИИ, как отозвать согласие. */
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { LegalLinks } from '@/components/legal-links';
import { errorText } from '@/data/analyses';
import { useMakeover } from '@/data/makeover';
import { useApp } from '@/data/store';
import { LEGAL_EDITION } from '@/legal/docs';
import { dateKey, formatDayMonth, formatTime } from '@/lib/date';
import { Card, ConfirmDialog, Header, LinkButton, Screen, Small, ui } from '@/ui';
import { colors } from '@/theme';

export default function ConsentSettings() {
  const { state } = useApp();
  const c = state.consent;
  const accepted = c ? new Date(c.acceptedAt) : null;
  const moderator = !!state.account?.isModerator;
  return (
    <Screen header={<Header title="Документы" onBack={() => router.back()} />}>
      <Card style={{ gap: 12 }}>
        <View style={[ui.row, { justifyContent: 'space-between' }]}>
          <Text style={{ color: colors.text }}>Действующая редакция</Text>
          <Small>{LEGAL_EDITION.replace('Редакция ', '')}</Small>
        </View>
        {accepted ? (
          <View style={[ui.row, { justifyContent: 'space-between' }]}>
            <Text style={{ color: colors.text }}>Вы приняли</Text>
            <Small>
              {formatDayMonth(dateKey(accepted))} в {formatTime(c!.acceptedAt)}
            </Small>
          </View>
        ) : null}
      </Card>
      {!moderator && state.membership.status === 'approved' && !state.demo ? <AiPermissions /> : null}
      <LegalLinks ids={moderator ? ['terms', 'privacy', 'consent', 'moderator'] : ['terms', 'privacy', 'consent']} />
      <Small style={{ fontSize: 12 }}>
        Отозвать согласие — значит удалить аккаунт: без обработки данных программа не работает. Данные удаляются с сервера сразу, из
        резервных копий — в течение 14 дней.
      </Small>
      {!moderator ? <LinkButton title="Удалить аккаунт" color={colors.red} onPress={() => router.push('/delete-account')} /> : null}
    </Screen>
  );
}

/** Разрешения на передачу фото Make Over в OpenAI — посмотреть и отозвать (выдаются в самих разделах). */
function AiPermissions() {
  const { showError } = useApp();
  const { data, actions } = useMakeover();
  const [revoke, setRevoke] = useState<'ai' | 'looks' | null>(null);
  if (!data || (!data.aiAvailable && !data.looksAvailable)) return null;
  const rows = [
    { id: 'ai' as const, title: 'ИИ-разбор образа', on: data.aiConsent, show: data.aiAvailable },
    { id: 'looks' as const, title: 'Примерка образа', on: data.looksConsent, show: data.looksAvailable },
  ].filter((r) => r.show);
  return (
    <Card style={{ gap: 12 }}>
      <Text style={{ color: colors.text, fontWeight: '600' }}>Передача фото в ИИ (OpenAI, США)</Text>
      {rows.map((r) => (
        <View key={r.id} style={[ui.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: colors.text }}>{r.title}</Text>
            <Small color={r.on ? colors.green : colors.textMuted}>{r.on ? 'разрешено' : 'не разрешено'}</Small>
          </View>
          {r.on ? <LinkButton title="Отозвать" color={colors.red} onPress={() => setRevoke(r.id)} /> : null}
        </View>
      ))}
      <Small style={{ fontSize: 12 }}>
        Разрешение даётся в самом разделе Make Over перед первой отправкой. Без него фото в OpenAI не отправляются.
      </Small>
      <ConfirmDialog
        visible={!!revoke}
        title="Отозвать разрешение?"
        message={
          revoke === 'ai'
            ? 'ИИ-разборы удалятся, фото больше не будут отправляться в OpenAI.'
            : 'Картинки примерки удалятся, фото больше не будут отправляться в OpenAI.'
        }
        confirmLabel="Отозвать"
        onCancel={() => setRevoke(null)}
        onConfirm={() => {
          const r = revoke;
          setRevoke(null);
          (r === 'ai' ? actions.aiWithdraw() : actions.looksWithdraw()).catch((e) => showError(errorText(e, 'Не удалось отозвать')));
        }}
      />
    </Card>
  );
}
