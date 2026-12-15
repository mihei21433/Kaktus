/**
 * Поддержка. Открывается и без входа: app.vectorfamily.kz/support — эту ссылку App Store показывает как «Сайт поддержки».
 */
import { router } from 'expo-router';
import { Linking, Text, View } from 'react-native';

import { SUPPORT_CONTACT } from '@/legal/support';
import { Caption, Card, Header, RowLink, Screen, Small } from '@/ui';
import { colors, font } from '@/theme';

const FAQ: { q: string; a: string }[] = [
  {
    q: 'Как попасть в «Кактус»?',
    a: '«Кактус» — приложение для участников программ личного развития. Войти можно по коду потока: его выдаёт тренер или модератор вашей программы. Откройте приложение → «Вступить по коду» → введите код.',
  },
  {
    q: 'Не приходит SMS с кодом',
    a: 'Проверьте номер и подождите минуту. Если SMS так и нет — попросите модератора потока выдать личный код входа: он вводится вместо SMS («Уже есть аккаунт — войти по коду»).',
  },
  {
    q: 'Как перейти на новый телефон?',
    a: 'Профиль → «Код входа на другом телефоне»: запишите личный код и введите его на новом телефоне. Все данные хранятся на сервере и появятся сами.',
  },
  {
    q: 'Как удалить аккаунт и данные?',
    a: 'Профиль → «Удалить аккаунт». Аккаунт и все ваши данные, включая голосовые записи, фото и бланки анализов, удаляются безвозвратно.',
  },
  {
    q: 'Шаги не подтягиваются из Apple Health («Здоровье»)',
    a: 'Настройки iPhone → «Здоровье» (Apple Health) → «Доступ к данным и устройства» → «Кактус» → включите «Шаги». Шаги, введённые вручную в Apple Health, приложение не учитывает.',
  },
  {
    q: 'Не приходят уведомления',
    a: 'Настройки iPhone → «Уведомления» → «Кактус» → «Допуск уведомлений». Напоминания приходят только тем, кто ещё не отправил заявление или шаги за день.',
  },
];

export default function SupportScreen() {
  return (
    <Screen header={<Header title="Поддержка" onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />}>
      <Text style={[font.h1, { fontSize: 24 }]}>Поддержка «Кактуса»</Text>
      <Small>
        Вопросы по программе — к модератору или тренеру вашего потока. Вопросы по приложению, данным и аккаунту — напишите нам.
      </Small>

      <Card style={{ gap: 6 }}>
        <Caption>Связаться с нами</Caption>
        {SUPPORT_CONTACT.map((c) => (
          <Text key={c.href} style={{ color: colors.blue, fontSize: 16, fontWeight: '600' }} onPress={() => void Linking.openURL(c.href)}>
            {c.label}
          </Text>
        ))}
        <Small style={{ fontSize: 12 }}>Отвечаем в рабочие дни, обычно в течение суток.</Small>
      </Card>

      <Caption>Частые вопросы</Caption>
      {FAQ.map((f) => (
        <Card key={f.q} style={{ gap: 6 }}>
          <Text style={[font.title, { fontSize: 15 }]}>{f.q}</Text>
          <Small color={colors.text} style={{ fontSize: 14, lineHeight: 20 }}>
            {f.a}
          </Small>
        </Card>
      ))}

      <Caption>Документы</Caption>
      <View>
        <Card style={{ paddingVertical: 0 }}>
          <RowLink title="Политика конфиденциальности" onPress={() => router.push('/legal/privacy')} />
          <RowLink title="Пользовательское соглашение" onPress={() => router.push('/legal/terms')} />
        </Card>
      </View>
    </Screen>
  );
}
