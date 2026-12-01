/** Текст юридического документа: заголовки, абзацы, списки. */
import { Text, View } from 'react-native';

import type { LegalDoc } from '@/legal/docs';
import { Card } from '@/ui';
import { colors, font } from '@/theme';

export function LegalBody({ doc }: { doc: LegalDoc }) {
  return (
    <Card style={{ gap: 8 }}>
      {doc.blocks.map((b, i) => {
        if (b.type === 'h') return <Text key={i} style={[font.title, { marginTop: i ? 10 : 0 }]}>{b.text}</Text>;
        if (b.type === 'p') return <Text key={i} selectable style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 20 }}>{b.text}</Text>;
        return (
          <View key={i} style={{ gap: 4 }}>
            {b.items.map((it, j) => (
              <Text key={j} selectable style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 20 }}>
                •  {it}
              </Text>
            ))}
          </View>
        );
      })}
    </Card>
  );
}
