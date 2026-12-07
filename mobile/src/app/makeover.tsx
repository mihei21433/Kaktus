/** Make Over — экран открывается с главной. Содержимое добавим следующим шагом. */
import { router } from 'expo-router';
import { Text } from 'react-native';

import { Card, Header, Screen, Small } from '@/ui';
import { font } from '@/theme';

export default function MakeOverScreen() {
  return (
    <Screen header={<Header title="Make Over" onBack={() => (router.canGoBack() ? router.back() : router.replace('/home'))} />}>
      <Card style={{ gap: 6, alignItems: 'center', paddingVertical: 28 }}>
        <Text style={font.title}>Скоро здесь появится Make Over</Text>
        <Small style={{ textAlign: 'center' }}>Раздел готовится.</Small>
      </Card>
    </Screen>
  );
}
