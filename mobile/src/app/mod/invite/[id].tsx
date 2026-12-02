/**
 * QR-код приглашения в поток: показать на встрече, сделать скриншот для соцсетей или переслать ссылку.
 * Камера телефона открывает ссылку → документы → вступление с уже подставленным кодом.
 */
import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image, Share, Text, View } from 'react-native';

import { LoadState } from '@/components/mod-ui';
import { useQuery } from '@/data/mod';
import { Button, Card, Header, Screen, Small } from '@/ui';
import { colors, font } from '@/theme';

type Invite = { url: string; code: string; name: string; qr: string };

export default function InviteQrScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, loading, reload } = useQuery<Invite>(`/v1/mod/streams/${id}/invite`);
  const [copied, setCopied] = useState(false);

  return (
    <Screen header={<Header title="Приглашение" onBack={() => router.back()} />}>
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      {data ? (
        <>
          <Card style={{ alignItems: 'center', gap: 10, paddingVertical: 20 }}>
            <Text style={font.title}>{data.name}</Text>
            <View style={{ backgroundColor: '#fff', borderRadius: 16, padding: 8 }}>
              <Image source={{ uri: data.qr }} style={{ width: 260, height: 260 }} accessibilityLabel="QR-код приглашения" />
            </View>
            <Text style={{ color: colors.text, fontSize: 26, fontWeight: '800', letterSpacing: 4 }}>{data.code}</Text>
            <Small style={{ textAlign: 'center' }}>Наведите камеру телефона на код — откроется вступление в поток с уже введённым кодом.</Small>
          </Card>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              title="Поделиться ссылкой"
              variant="blue"
              small
              style={{ flex: 1 }}
              onPress={() => Share.share({ message: `Приглашаю в ${data.name} в приложении «Кактус». Откройте ссылку: ${data.url} (или введите код ${data.code})` })}
            />
            <Button
              title={copied ? 'Скопировано' : 'Скопировать ссылку'}
              variant="secondary"
              small
              style={{ flex: 1 }}
              onPress={async () => {
                await Clipboard.setStringAsync(data.url);
                setCopied(true);
              }}
            />
          </View>
          <Small style={{ fontSize: 12 }}>
            QR-код можно показать на экране на встрече или сделать скриншот для соцсетей. Если выпустить новый код потока, старый QR перестанет
            работать.
          </Small>
        </>
      ) : null}
    </Screen>
  );
}
