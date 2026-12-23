/**
 * Вход для проверки Apple и Google (только владелец). Одна кнопка: сервер готовит отдельный поток «Проверка Apple»
 * с примерами данных, участника и координатора и выдаёт обоим коды. Здесь же — готовые тексты для App Store Connect и Google Play Console.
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

export type Store = 'apple' | 'google';

export function reviewNotes(r: Review, store: Store = 'apple') {
  const steps = store === 'apple' ? 'Apple Health' : 'Health Connect';
  return `Hello,

The app has two account types. Both demo accounts below are ready to use. They need no phone number and no SMS.

How to sign in: on the start screen accept the documents, tap «Уже есть аккаунт — войти по коду» (Already have an account — sign in with code), enter the code and tap «Войти» (Sign in).

1) Participant account
Login code: ${r.participantCode}
(also in the ${store === 'apple' ? 'User name and Password' : 'Username and Password'} fields)
Features: Today (daily statement, tasks), goals, Health goal → Steps with ${steps}, Make Over (AI style analysis with an OpenAI consent dialog), Blog, Calendar, Rating, Profile (documents, account deletion).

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

function NotesCard({ text, label, copied, onCopied }: { text: string; label: string; copied: boolean; onCopied: () => void }) {
  return (
    <Card style={{ gap: 10 }}>
      <Text selectable style={{ color: colors.textMuted, fontSize: 12 }}>
        {text}
      </Text>
      <Button
        title={copied ? 'Текст скопирован' : `Скопировать текст для ${label}`}
        onPress={async () => {
          await Clipboard.setStringAsync(text);
          onCopied();
        }}
      />
    </Card>
  );
}

export default function AppReviewScreen() {
  const { showError } = useApp();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [copied, setCopied] = useState<Store | null>(null);

  const prepare = async () => {
    setAsking(false);
    setBusy(true);
    try {
      setReview(await api<Review>('POST', '/v1/mod/app-review', { consentVersion: LEGAL_VERSION }));
      setCopied(null);
    } catch (e) {
      showError(errorText(e, 'Не получилось подготовить вход'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen header={<Header title="Вход для проверки" onBack={() => router.back()} />}>
      <Card style={{ gap: 8 }}>
        <Text style={font.title}>Вход для проверки App Store и Google Play</Text>
        <Small color={colors.text}>
          Проверяющим Apple и Google нужен вход и под участником, и под командой. Кнопка готовит отдельный поток «Проверка Apple» с примерами данных, участника и координатора и
          выдаёт им коды входа. Настоящих участников проверяющий не видит.
        </Small>
        <Button title={busy ? 'Готовим…' : review ? 'Выдать новые коды' : 'Подготовить вход для проверки'} disabled={busy} onPress={() => setAsking(true)} />
        <Small style={{ fontSize: 12 }}>Каждое нажатие выдаёт новые коды — старые перестают работать.</Small>
      </Card>

      {review ? (
        <>
          <Card style={{ gap: 14 }}>
            <CopyRow label="Участник (Apple Review)" value={review.participantCode} />
            <CopyRow label="Команда — координатор (Apple Review Team)" value={review.teamCode} />
          </Card>

          <Caption>App Store Connect</Caption>
          <Card style={{ gap: 6 }}>
            <Small color={colors.text}>1. Распространение → версия → «Информация для проверки приложения».</Small>
            <Small color={colors.text}>2. Включите «Требуется вход». Имя пользователя и Пароль — код участника (одинаковый в обоих полях).</Small>
            <Small color={colors.text}>3. В «Примечания» вставьте текст (кнопка «Скопировать текст для Apple»).</Small>
            <Small color={colors.text}>4. «Сохранить» → «Отправить на проверку».</Small>
          </Card>
          <NotesCard text={reviewNotes(review, 'apple')} label="Apple" copied={copied === 'apple'} onCopied={() => setCopied('apple')} />

          <Caption>Google Play Console</Caption>
          <Card style={{ gap: 6 }}>
            <Small color={colors.text}>1. Приложение → «Контент приложения» → «Доступ к приложению».</Small>
            <Small color={colors.text}>2. «Доступ к функциям ограничен» → «Добавить инструкции».</Small>
            <Small color={colors.text}>3. Имя пользователя и Пароль — код участника. В «Другая информация» вставьте текст (кнопка «Скопировать текст для Google»).</Small>
            <Small color={colors.text}>4. «Сохранить».</Small>
          </Card>
          <NotesCard text={reviewNotes(review, 'google')} label="Google" copied={copied === 'google'} onCopied={() => setCopied('google')} />

          <Small style={{ fontSize: 12 }} color={colors.orange}>
            Коды дают вход в приложение — не пересылайте их никому, кроме Apple и Google.
          </Small>
        </>
      ) : null}

      <ConfirmDialog
        visible={asking}
        title={review ? 'Выдать новые коды?' : 'Подготовить вход для проверки?'}
        message="Будет готов поток «Проверка Apple» с участником и координатором. Если коды уже выдавались, старые перестанут работать."
        confirmLabel={review ? 'Выдать' : 'Подготовить'}
        destructive={false}
        onConfirm={() => void prepare()}
        onCancel={() => setAsking(false)}
      />
    </Screen>
  );
}
