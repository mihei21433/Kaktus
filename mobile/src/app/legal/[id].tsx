/** Документ целиком. Открывается и без входа: app.vectorfamily.kz/legal/terms, /privacy, /consent, /moderator. */
import { router, useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native';

import { LegalBody } from '@/components/legal-body';
import { LEGAL_DOCS, LEGAL_EDITION, type LegalDocId } from '@/legal/docs';
import { Header, Screen, Small } from '@/ui';
import { font } from '@/theme';

export default function LegalDocScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const doc = LEGAL_DOCS[id as LegalDocId];
  return (
    <Screen header={<Header title="Документ" onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />}>
      {doc ? (
        <>
          <Text style={[font.h1, { fontSize: 24 }]}>{doc.title}</Text>
          <Small>{LEGAL_EDITION}</Small>
          <LegalBody doc={doc} />
        </>
      ) : (
        <Text style={font.title}>Документ не найден</Text>
      )}
    </Screen>
  );
}
