import { Redirect } from 'expo-router';

import { useApp } from '@/data/store';
import { LEGAL_VERSION } from '@/legal/docs';

/** Точка входа: отправляет на нужный шаг онбординга или в приложение. */
export default function Index() {
  const { state, loggedIn } = useApp();
  const { consent, membership, profile } = state;
  // нет согласия или вышла новая редакция документов — сначала принять
  if (!consent || consent.version !== LEGAL_VERSION) return <Redirect href="/consent" />;
  if (loggedIn && state.account?.isModerator) return <Redirect href="/streams" />;
  switch (membership.status) {
    case 'none':
      return <Redirect href="/start" />;
    case 'pending':
      return <Redirect href="/pending" />;
    case 'rejected':
      return <Redirect href="/rejected" />;
    case 'blocked':
      return <Redirect href="/blocked" />;
  }
  if (!profile.completed) return <Redirect href="/profile-setup" />;
  return <Redirect href="/today" />;
}
