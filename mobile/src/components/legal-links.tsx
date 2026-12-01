/** Ссылки на документы — для экрана согласия и профиля. */
import { router } from 'expo-router';
import { View } from 'react-native';

import { LEGAL_DOCS, type LegalDocId } from '@/legal/docs';
import { Card, RowLink } from '@/ui';
import { colors } from '@/theme';

export function LegalLinks({ ids = ['terms', 'privacy', 'consent'] }: { ids?: LegalDocId[] }) {
  return (
    <Card style={{ paddingVertical: 0 }}>
      {ids.map((id, i) => (
        <View key={id}>
          {i ? <View style={{ height: 1, backgroundColor: colors.border }} /> : null}
          <RowLink title={LEGAL_DOCS[id].title} subtitle={LEGAL_DOCS[id].short} onPress={() => router.push({ pathname: '/legal/[id]', params: { id } })} />
        </View>
      ))}
    </Card>
  );
}
