/**
 * Раскрытие передачи данных стороннему ИИ (OpenAI) — требование Apple 5.1.1(i) / 5.1.2(i):
 * до отправки видно, ЧТО уходит, КОМУ и ЗАЧЕМ, и спрашивается разрешение («Разрешить» / «Не разрешать»).
 * Плашка показывается сразу при входе в раздел, ещё до фото; перед каждой отправкой — отдельное подтверждение.
 */
import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { Card, ConfirmDialog, LinkButton, Small } from '@/ui';
import { colors, font } from '@/theme';

export type AiFeature = 'ai' | 'looks';

const TEXT: Record<AiFeature, { what: string; why: string; keep: string }> = {
  ai: {
    what: 'Ваши последние фото Make Over (анфас, профиль, в полный рост) и пол из профиля.',
    why: 'Чтобы ИИ сделал разбор образа: цветотип, стрижка, оттенки, уход и стиль.',
    keep: 'Результат разбора хранится в программе, его видите вы и команда программы.',
  },
  looks: {
    what: 'Одно ваше фото Make Over (анфас или в полный рост) и выбранный вариант образа.',
    why: 'Чтобы ИИ нарисовал вас с новой причёской, макияжем или в другом стиле.',
    keep: 'Готовые картинки хранятся в программе, их видите вы и команда программы.',
  },
};

const WHO = 'OpenAI, L.L.C. (США) — сервис искусственного интеллекта.';
const NOT_SENT = 'Имя, телефон, анализы и другие данные не передаются.';
const TERMS = 'По условиям OpenAI данные не используются для обучения моделей и хранятся у них до 30 дней.';

// Короткий перевод для проверяющих Apple, которые не читают по-русски
const EN: Record<AiFeature, string> = {
  ai: 'English: your Make Over photos (front, profile, full height) and gender are sent to OpenAI (USA), a third-party AI service, to analyse your style. Name, phone and other data are not sent.',
  looks: 'English: one of your Make Over photos and the chosen look are sent to OpenAI (USA), a third-party AI service, to generate a new look. Name, phone and other data are not sent.',
};
const EN_ASK = 'Nothing is sent until you tap «Разрешить» (Allow). «Не разрешать» = Don\'t allow. You can withdraw permission at any time.';

function English({ text }: { text: string }) {
  return <Small style={{ fontSize: 11, color: colors.textMuted }}>{text}</Small>;
}

function Row({ label, text }: { label: string; text: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '600' }}>{label}</Text>
      <Small color={colors.text}>{text}</Small>
    </View>
  );
}

function Details({ feature }: { feature: AiFeature }) {
  const t = TEXT[feature];
  return (
    <View style={{ gap: 10 }}>
      <Row label="Что отправляется" text={t.what} />
      <Row label="Кому" text={WHO} />
      <Row label="Зачем" text={t.why} />
      <Small style={{ fontSize: 12 }}>
        {NOT_SENT} {TERMS} {t.keep}
      </Small>
    </View>
  );
}

function PolicyLink() {
  return (
    <LinkButton
      title="Политика конфиденциальности"
      color={colors.blue}
      onPress={() => router.push({ pathname: '/legal/[id]', params: { id: 'privacy' } })}
    />
  );
}

/** Плашка вверху раздела: что и кому уходит, есть ли разрешение. Видна всегда, ещё до загрузки фото. */
export function AiDisclosureCard({ feature, allowed }: { feature: AiFeature; allowed: boolean }) {
  return (
    <Card style={{ gap: 12 }}>
      <Text style={font.title}>Как работает ИИ</Text>
      <Details feature={feature} />
      <Small color={allowed ? colors.green : colors.orange} style={{ fontWeight: '600' }}>
        {allowed
          ? 'Вы разрешили передачу. Перед каждой отправкой мы ещё раз спросим.'
          : 'Ничего не отправляется, пока вы не нажмёте «Разрешить».'}
      </Small>
      <English text={`${EN[feature]} ${EN_ASK}`} />
      <View style={{ alignItems: 'flex-start' }}>
        <PolicyLink />
      </View>
    </Card>
  );
}

/** Окно разрешения перед первой отправкой: «Разрешить» / «Не разрешать». */
export function AiPermissionDialog({
  feature,
  visible,
  onAllow,
  onDeny,
}: {
  feature: AiFeature;
  visible: boolean;
  onAllow: () => void;
  onDeny: () => void;
}) {
  return (
    <ConfirmDialog
      visible={visible}
      title="Разрешить передачу фото в OpenAI?"
      confirmLabel="Разрешить"
      cancelLabel="Не разрешать"
      destructive={false}
      onConfirm={onAllow}
      onCancel={onDeny}>
      <View style={{ marginTop: 10, gap: 8 }}>
        <Details feature={feature} />
        <Small style={{ fontSize: 12 }}>Разрешение можно отозвать в любой момент — здесь же или в «Профиль → Документы и согласие».</Small>
        <English text={`${EN[feature]} ${EN_ASK}`} />
        <View style={{ alignItems: 'flex-start' }}>
          <PolicyLink />
        </View>
      </View>
    </ConfirmDialog>
  );
}

/** Подтверждение перед каждой отправкой. */
export function AiSendDialog({ visible, count, onSend, onCancel }: { visible: boolean; count: number; onSend: () => void; onCancel: () => void }) {
  const photos = count === 1 ? '1 фото' : `${count} фото`;
  return (
    <ConfirmDialog
      visible={visible}
      title={`Отправить ${photos} в OpenAI?`}
      message={`${photos} отправится в сервис ИИ OpenAI (США). ${NOT_SENT}\n\nEnglish: ${count === 1 ? '1 photo' : `${count} photos`} will be sent to OpenAI (USA), a third-party AI service. «Отправить» = Send.`}
      confirmLabel="Отправить"
      destructive={false}
      onConfirm={onSend}
      onCancel={onCancel}
    />
  );
}
