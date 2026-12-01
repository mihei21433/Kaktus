/** Помощник команды: карточка «Кому написать сегодня» и строка участника с причинами и действиями. */
import { router } from 'expo-router';
import { Linking, Text, View } from 'react-native';

import { Avatar } from '@/components/mod-ui';
import { Attention, AttentionItem } from '@/data/mod';
import { formatTime } from '@/lib/date';
import { Caption, Card, LinkButton, Small } from '@/ui';
import { colors, font } from '@/theme';

const REASON_COLOR = { high: colors.red, normal: colors.orange, praise: colors.green };

export function AttentionSummary({ data, streamId }: { data: Attention | null; streamId?: string }) {
  if (!data) return null;
  const n = data.items.length;
  const open = () => router.push(streamId ? { pathname: '/mod/attention', params: { streamId } } : '/mod/attention');
  if (!n && !data.praise.length) return null;
  return (
    <Card onPress={open} background={n ? colors.orangeDim : colors.greenDim} borderColor={n ? '#5A4520' : '#2C5A3C'} style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Caption color={n ? colors.orange : colors.green}>{n ? `Кому написать сегодня · ${n}` : 'Сегодня все в ритме'}</Caption>
        <Text style={{ color: colors.blue, fontWeight: '600' }}>Открыть ›</Text>
      </View>
      {data.items.slice(0, 3).map((i) => (
        <Small key={i.membershipId} color={colors.text} style={{ fontSize: 13 }}>
          <Text style={{ fontWeight: '700' }}>{i.name}</Text> — {i.reasons[0].text}
        </Small>
      ))}
      {n > 3 ? <Small style={{ fontSize: 12 }}>и ещё {n - 3}</Small> : null}
      {data.praise.length ? <Small style={{ fontSize: 12 }} color={colors.green}>Можно похвалить: {data.praise.map((p) => p.name).join(', ')}</Small> : null}
    </Card>
  );
}

export function AttentionRow({ item, showStream, onContacted }: { item: AttentionItem; showStream: boolean; onContacted?: () => void }) {
  const first = item.name.split(' ')[0];
  const greeting = item.reasons[0]?.level === 'praise' ? `${first}, вы молодец! ` : `${first}, здравствуйте! `;
  return (
    <Card style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
        <Avatar name={item.name} size={36} uri={item.avatarUrl} />
        <View style={{ flex: 1 }}>
          <Text style={font.title}>{item.name}</Text>
          {showStream ? <Small style={{ fontSize: 12 }}>{item.streamName}</Small> : null}
        </View>
      </View>
      {item.reasons.map((r) => (
        <View key={r.kind + r.text} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, marginTop: 7, backgroundColor: REASON_COLOR[r.level] }} />
          <Text style={{ color: colors.text, fontSize: 14, flex: 1 }}>{r.text}</Text>
        </View>
      ))}
      {item.contactedAt ? (
        <Small style={{ fontSize: 12 }} color={colors.green}>
          ✓ Связались{item.contactedBy ? ` · ${item.contactedBy}` : ''} · {formatTime(item.contactedAt)}
        </Small>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 16, flexWrap: 'wrap' }}>
        {item.phone ? (
          <LinkButton
            title="WhatsApp"
            onPress={() => Linking.openURL(`https://wa.me/${item.phone!.replace(/\D/g, '')}?text=${encodeURIComponent(greeting)}`)}
          />
        ) : null}
        {item.phone ? <LinkButton title="Позвонить" color={colors.blue} onPress={() => Linking.openURL(`tel:${item.phone}`)} /> : null}
        <LinkButton title="Досье" color={colors.blue} onPress={() => router.push({ pathname: '/mod/member/[id]', params: { id: item.membershipId } })} />
        {onContacted ? <LinkButton title="Связались ✓" color={colors.textSecondary} onPress={onContacted} /> : null}
      </View>
    </Card>
  );
}
