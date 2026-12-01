/** Документы и согласие: какие редакции приняты, тексты документов, как отозвать согласие. */
import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { LegalLinks } from '@/components/legal-links';
import { useApp } from '@/data/store';
import { LEGAL_EDITION } from '@/legal/docs';
import { dateKey, formatDayMonth, formatTime } from '@/lib/date';
import { Card, Header, LinkButton, Screen, Small, ui } from '@/ui';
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
      <LegalLinks ids={moderator ? ['terms', 'privacy', 'consent', 'moderator'] : ['terms', 'privacy', 'consent']} />
      <Small style={{ fontSize: 12 }}>
        Отозвать согласие — значит удалить аккаунт: без обработки данных программа не работает. Данные удаляются с сервера сразу, из
        резервных копий — в течение 14 дней.
      </Small>
      {!moderator ? <LinkButton title="Удалить аккаунт" color={colors.red} onPress={() => router.push('/delete-account')} /> : null}
    </Screen>
  );
}
