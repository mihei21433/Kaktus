/** Обязательство модератора о конфиденциальности: без него кабинет не открывается. */
import { router } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';

import { LegalBody } from '@/components/legal-body';
import { api, ApiError } from '@/data/api';
import { useApp } from '@/data/store';
import { LEGAL_DOCS, LEGAL_EDITION, MODERATOR_TERMS_VERSION } from '@/legal/docs';
import { Button, Checkbox, Header, Screen, Small } from '@/ui';
import { font } from '@/theme';

export default function ModeratorTermsScreen() {
  const { actions, showError } = useApp();
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const doc = LEGAL_DOCS.moderator;

  const accept = async () => {
    setBusy(true);
    try {
      await api('POST', '/v1/me/moderator-terms', { version: MODERATOR_TERMS_VERSION });
      await actions.refresh();
      router.replace('/streams');
    } catch (e) {
      showError(e instanceof ApiError ? e.message : 'Не удалось сохранить');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      header={<Header title="Кабинет модератора" />}
      footer={<Button title={busy ? 'Сохраняем…' : 'Принимаю'} variant="blue" disabled={!ok || busy} onPress={accept} />}>
      <Text style={[font.h1, { fontSize: 24 }]}>{doc.title}</Text>
      <Small>Вы будете видеть данные участников, в том числе о здоровье. Пожалуйста, прочитайте и примите обязательство.</Small>
      <LegalBody doc={doc} />
      <Small>{LEGAL_EDITION}</Small>
      <Checkbox checked={ok} onChange={setOk} label="Прочитал(а) и принимаю обязательство о конфиденциальности" />
    </Screen>
  );
}
