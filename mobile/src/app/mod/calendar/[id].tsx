/** Календарь потока для команды. Менять могут тренер и владелец. */
import { router, useLocalSearchParams } from 'expo-router';

import { CalendarScreen } from '@/components/vp-calendar';

export default function StreamCalendarScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <CalendarScreen streamId={id} onBack={() => router.back()} />;
}
