/**
 * Ссылка-приглашение из QR-кода: …/invite?code=ABC123.
 * Запоминаем код и ведём обычным путём (документы → вступление), где код уже подставлен.
 * В браузере на Android предлагаем открыть установленное приложение.
 */
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform, Text, View } from 'react-native';

import { Logo } from '@/components/logo';
import { setInviteCode } from '@/data/invite';
import { Button, LinkButton, Screen, Small } from '@/ui';
import { colors, font } from '@/theme';

const androidBrowser = Platform.OS === 'web' && typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

export default function InviteScreen() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const [saved, setSaved] = useState(!code);
  const [web, setWeb] = useState(!androidBrowser);

  useEffect(() => {
    if (code) void setInviteCode(String(code)).then(() => setSaved(true));
  }, [code]);

  if (saved && web) return <Redirect href="/" />;
  return (
    <Screen scroll={false}>
      <View style={{ alignItems: 'center', marginTop: 64, gap: 12 }}>
        <Logo />
        <Text style={font.h1}>Приглашение в поток</Text>
        {code ? <Text style={{ color: colors.text, fontSize: 24, fontWeight: '800', letterSpacing: 3 }}>{String(code).toUpperCase()}</Text> : null}
        <Small style={{ textAlign: 'center', maxWidth: 300 }}>Если приложение «Кактус» уже установлено, откройте его — код подставится сам.</Small>
      </View>
      <View style={{ gap: 10, marginTop: 32 }}>
        <Button title="Открыть в приложении" onPress={() => void Linking.openURL(`kaktus://invite?code=${encodeURIComponent(String(code ?? ''))}`)} />
        <View style={{ alignItems: 'center' }}>
          <LinkButton title="Продолжить в браузере" color={colors.blue} onPress={() => setWeb(true)} />
        </View>
      </View>
    </Screen>
  );
}
