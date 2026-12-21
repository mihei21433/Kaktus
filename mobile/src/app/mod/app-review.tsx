/**
 * Вход для проверки Apple (только владелец). Одна кнопка: сервер готовит отдельный поток «Проверка Apple»
 * с примерами данных, участника и координатора и выдаёт обоим коды. Здесь же — готовый текст для App Store Connect.
 */
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { api } from '@/data/api';
import { errorText } from '@/data/analyses';
import { useApp } from '@/data/store';
import { LEGAL_VERSION } from '@/legal/docs';
import { Button, Caption, Card, ConfirmDialog, Header, Screen, Small } from '@/ui';
import { colors, font } from '@/theme';

type Review = { streamId: string; streamName: string; participantCode: string; teamCode: string };

export function reviewNotes(r: Review) {
  return `Hello,

The app has two account types. Both demo accounts below are ready to use. They need no phone number and no SMS.

How to sign in: on the start screen accept the documents, tap «Уже есть аккаунт — войти по коду» (Already have an account — sign in with code), enter the code and tap «Войти» (Sign in).

1) Participant account
Login code: ${r.participantCode}
(also in the User name and Password fields)
Features: Today (daily statement, tasks), goals, Health goal → Steps with Apple Health, Make Over (AI style analysis with an OpenAI consent dialog), Blog, Calendar, Rating, Profile (documents, account deletion).

2) Program team account (coordinator)
Login code: ${r.teamCode}
To switch accounts: Profile → «Выйти» (Sign out), then sign in with this code.
Features: stream members and their progress, join requests, broadcasts, the stream blog, calendar, stream settings.

Both accounts belong to a separate review group «${r.streamName}» with sample data. It has no real users' data.
The interface is in Russian.

Thank you!`;
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1 }}>
        <Small style={{ fontSize: 12 }}>{label}</Small>
        <Text selectable style={{ color: colors.text, fontSize: 22, fontWeight: '800', letterSpacing: 2 }}>
          {value}
        </Text>
      </View>
      <Button
        title={copied ? 'Скопировано' : 'Скопировать'}
        variant="secondary"
        small
        onPress={async () => {
          await Clipboard.setStringAsync(value);
          setCopied(true);
        }}
      />
    </View>
  );
}

export default function AppReviewScreen() {
  const { showError } = useApp();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [copied, setCopied] = useState(false);

  const prepare = async () => {
    setAsking(false);
    setBusy(true);
    try {
      setReview(await api<Review>('POST', '/v1/mod/app-review', { consentVersion: LEGAL_VERSION }));
      setCopied(false);
    } catch (e) {
      showError(errorText(e, 'Не получилось подготовить вход'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen header={<Header title="Вход для Apple" onBack={() => router.back()} />}>
      <Card style={{ gap: 8 }}>
        <Text style={font.title}>Вход для проверки App Store</Text>
        <Small color={colors.text}>
          Apple нужен вход и под участником, и под командой. Кнопка готовит отдельный поток «Проверка Apple» с примерами данных, участника и координатора и
          выдаёт им коды входа. Настоящих участников проверяющий не видит.
        </Small>
        <Button title={busy ? 'Готовим…' : review ? 'Выдать новые коды' : 'Подготовить вход для Apple'} disabled={busy} onPress={() => setAsking(true)} />
        <Small style={{ fontSize: 12 }}>Каждое нажатие выдаёт новые коды — старые перестают работать.</Small>
      </Card>

      {review ? (
        <>
          <Card style={{ gap: 14 }}>
            <CopyRow label="Участник (Apple Review)" value={review.participantCode} />
            <CopyRow label="Команда — координатор (Apple Review Team)" value={review.teamCode} />
          </Card>

          <Caption>Что сделать в App Store Connect</Caption>
          <Card style={{ gap: 6 }}>
            <Small color={colors.text}>1. Распространение → версия 1.0.0 → «Информация для проверки приложения».</Small>
            <Small color={colors.text}>2. Включите «Требуется вход». Имя пользователя и Пароль — код участника (одинаковый в обоих полях).</Small>
            <Small color={colors.text}>3. В «Примечания» вставьте текст ниже (кнопка «Скопировать текст для Apple»).</Small>
            <Small color={colors.text}>4. «Сохранить» → ответьте Apple тем же текстом → «Отправить на проверку».</Small>
          </Card>

          <Card style={{ gap: 10 }}>
            <Text selectable style={{ color: colors.textMuted, fontSize: 12 }}>
              {reviewNotes(review)}
            </Text>
            <Button
              title={copied ? 'Текст скопирован' : 'Скопировать текст для Apple'}
              onPress={async () => {
                await Clipboard.setStringAsync(reviewNotes(review));
                setCopied(true);
              }}
            />
          </Card>
          <Small style={{ fontSize: 12 }} color={colors.orange}>
            Коды дают вход в приложение — не пересылайте их никому, кроме Apple.
          </Small>
        </>
      ) : null}

      <ConfirmDialog
        visible={asking}
        title={review ? 'Выдать новые коды?' : 'Подготовить вход для Apple?'}
        message="Будет готов поток «Проверка Apple» с участником и координатором. Если коды уже выдавались, старые перестанут работать."
        confirmLabel={review ? 'Выдать' : 'Подготовить'}
        destructive={false}
        onConfirm={() => void prepare()}
        onCancel={() => setAsking(false)}
      />
    </Screen>
  );
}
