/**
 * Принятие документов: при первом входе и когда вышла новая редакция (тогда — «Документы обновлены»).
 * Три отметки: соглашение и политика, согласие на обработку данных (включая сведения о здоровье), 18+.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';

import { LegalLinks } from '@/components/legal-links';
import { useApp } from '@/data/store';
import { LEGAL_EDITION } from '@/legal/docs';
import { Button, Card, Checkbox, Header, Screen, Small } from '@/ui';
import { colors, font } from '@/theme';

export default function ConsentScreen() {
  const { state, actions } = useApp();
  const updated = !!state.consent;
  const [terms, setTerms] = useState(false);
  const [data, setData] = useState(false);
  const [adult, setAdult] = useState(false);
  const all = terms && data && adult;

  return (
    <Screen
      header={<Header title={updated ? 'Документы обновлены' : 'Документы'} />}
      footer={
        <>
          {!all ? <Small style={{ textAlign: 'center', fontSize: 12 }}>Отметьте все три пункта, чтобы продолжить</Small> : null}
          <Button
            title="Принимаю"
            disabled={!all}
            onPress={() => {
              actions.acceptConsent();
              router.replace('/');
            }}
          />
        </>
      }>
      <Text style={[font.h1, { fontSize: 24 }]}>{updated ? 'Примите новую редакцию документов' : 'Добро пожаловать в «Кактус»'}</Text>
      <Small color={colors.text}>
        {updated
          ? 'Мы обновили документы. Прочитайте их и подтвердите согласие, чтобы продолжить пользоваться приложением.'
          : 'Перед началом прочитайте документы: как работает сервис, какие данные собираются, где хранятся и кто их видит.'}
      </Small>
      <LegalLinks />
      <Small>{LEGAL_EDITION}</Small>
      <Card style={{ gap: 12 }}>
        <Checkbox checked={terms} onChange={setTerms} label="Принимаю Пользовательское соглашение и Политику конфиденциальности" />
        <Checkbox
          checked={data}
          onChange={setData}
          label="Даю согласие на сбор и обработку моих персональных данных, включая сведения о здоровье, на условиях Согласия"
        />
        <Checkbox checked={adult} onChange={setAdult} label="Мне исполнилось 18 лет" />
      </Card>
      <Small style={{ fontSize: 12 }}>
        «Кактус» — личный дневник программы, а не медицинская услуга: приложение не ставит диагнозов и не назначает лечения. Данные хранятся
        на сервере в Казахстане.
      </Small>
    </Screen>
  );
}
