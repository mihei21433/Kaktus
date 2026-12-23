/**
 * Проверка нагрузки (только владелец). Сервер создаёт скрытые потоки «Нагрузка 1–5» по 30 тестовых человек,
 * ~8 минут изображает их работу (задачи, шаги, голосовые, фото, бланки, команда), замеряет себя и всё удаляет.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { api } from '@/data/api';
import { errorText } from '@/data/analyses';
import { useQuery } from '@/data/mod';
import { useApp } from '@/data/store';
import { Button, Caption, Card, ConfirmDialog, Header, ProgressBar, Screen, Small } from '@/ui';
import { colors, font } from '@/theme';

type Group = { n: number; err: number; p50: number; p95: number; max: number };
type Disk = { totalGb: number; freeGb: number } | null;
type Result = {
  stopped: boolean;
  params: { streams: number; perStream: number; minutes: number };
  durationSec: number;
  server: {
    cpus: number;
    memTotalMb: number;
    cpuPeak: number;
    cpuAvg: number;
    memUsedPeakPct: number;
    memAvailMinMb: number;
    appPeakMb: number;
    diskBefore: Disk;
    diskAfter: Disk;
  };
  scenarios: { groups: Record<string, Group>; people: number; team: number } | null;
};
type Status = {
  status: 'idle' | 'preparing' | 'running' | 'cleaning' | 'done' | 'stopped' | 'failed';
  progress: { phase?: string; elapsedSec?: number; totalSec?: number; cpu?: number; memUsedPct?: number; note?: string; live?: { p95?: number; requests?: number } } | null;
  result: Result | null;
  finishedAt?: string | null;
};

const ACTIVE = ['preparing', 'running', 'cleaning'];
const sec = (ms: number) => (ms < 1000 ? `${(ms / 1000).toFixed(2)} с` : `${(ms / 1000).toFixed(1)} с`);
const mark = (ms: number, good: number, ok: number) => (ms <= good ? colors.green : ms <= ok ? colors.orange : colors.red);
/** Пороги «быстро / терпимо» по видам действий, мс (обычно = p50, медленные 5 % = p95) */
const LIMITS: Record<string, [number, number]> = {
  'Участники: обычные действия': [800, 3000],
  'Голосовое заявление (1 мин)': [3000, 10000],
  'Фото Make Over (3 МБ)': [3000, 10000],
  'Бланк: загрузка': [3000, 10000],
  'Бланк: распознавание': [30000, 90000],
  'Команда: обзор, поток, список, досье': [1500, 5000],
  'Владелец: «Обзор»': [2000, 6000],
};

function Verdict({ r }: { r: Result }) {
  const g = r.scenarios?.groups ?? {};
  const day = g['Участники: обычные действия'];
  const errs = Object.values(g).reduce((a, x) => a + x.err, 0);
  const memOk = r.server.memAvailMinMb > r.server.memTotalMb * 0.15;
  const fast = day && day.p95 <= LIMITS['Участники: обычные действия'][0];
  const okish = day && day.p95 <= LIMITS['Участники: обычные действия'][1];
  const [title, color, text] = !day
    ? ['Нет данных', colors.orange, 'Проверка не успела набрать данные.']
    : fast && memOk && !errs
      ? ['Сервер справляется', colors.green, 'Все действия выполнялись быстро, памяти и процессора хватило.']
      : okish && memOk
        ? ['Справляется, но с задержками', colors.orange, 'Работает, но местами люди ждали по несколько секунд — смотрите подробности ниже.']
        : ['Сервер не справляется', colors.red, 'Действия выполнялись слишком медленно или не хватило памяти — смотрите подробности ниже.'];
  return (
    <Card borderColor={color} style={{ gap: 6 }}>
      <Text style={[font.title, { color }]}>{title}</Text>
      <Small color={colors.text}>{text}</Small>
      <Small>
        {r.scenarios?.people ?? 0} участников и {r.scenarios?.team ?? 0} человек команды · {Math.round(r.durationSec / 60)} мин{r.stopped ? ' · остановлено вручную' : ''}
        {errs ? ` · ошибок: ${errs}` : ' · ошибок нет'}
      </Small>
    </Card>
  );
}

const order = (name: string) => {
  const i = Object.keys(LIMITS).indexOf(name);
  return i < 0 ? 99 : i;
};

function Groups({ r }: { r: Result }) {
  const g = r.scenarios?.groups ?? {};
  return (
    <Card style={{ gap: 12 }}>
      {Object.entries(g)
        .sort(([a], [b]) => order(a) - order(b))
        .map(([name, x]) => {
        const [good, ok] = LIMITS[name] ?? [1000, 5000];
        return (
          <View key={name} style={{ gap: 2 }}>
            <Text style={{ color: colors.text, fontWeight: '700' }}>{name}</Text>
            <Small>
              обычно <Text style={{ color: mark(x.p50, good, ok), fontWeight: '700' }}>{sec(x.p50)}</Text> · медленные 5 %{' '}
              <Text style={{ color: mark(x.p95, good, ok), fontWeight: '700' }}>{sec(x.p95)}</Text> · дольше всего {sec(x.max)}
            </Small>
            <Small style={{ fontSize: 12 }}>
              действий: {x.n}
              {x.err ? <Text style={{ color: colors.red }}> · ошибок: {x.err}</Text> : null}
            </Small>
          </View>
        );
      })}
    </Card>
  );
}

function Server({ r }: { r: Result }) {
  const s = r.server;
  const memMark = s.memAvailMinMb > s.memTotalMb * 0.25 ? colors.green : s.memAvailMinMb > s.memTotalMb * 0.1 ? colors.orange : colors.red;
  const cpuMark = s.cpuAvg < 60 ? colors.green : s.cpuAvg < 90 ? colors.orange : colors.red;
  const d = s.diskAfter ?? s.diskBefore;
  return (
    <Card style={{ gap: 6 }}>
      <Small color={colors.text}>
        Процессор ({s.cpus} ядра): в среднем <Text style={{ color: cpuMark, fontWeight: '700' }}>{s.cpuAvg}%</Text>, пик {s.cpuPeak}%
      </Small>
      <Small color={colors.text}>
        Память ({(s.memTotalMb / 1024).toFixed(1)} ГБ): занято до {s.memUsedPeakPct}%, свободно минимум{' '}
        <Text style={{ color: memMark, fontWeight: '700' }}>{(s.memAvailMinMb / 1024).toFixed(1)} ГБ</Text>
      </Small>
      <Small color={colors.text}>Программа сервера: до {s.appPeakMb} МБ</Small>
      {d ? (
        <Small color={colors.text}>
          Диск: свободно {d.freeGb} ГБ из {d.totalGb} ГБ ({Math.round((d.freeGb / d.totalGb) * 100)}%)
        </Small>
      ) : null}
    </Card>
  );
}

export default function LoadTestScreen() {
  const { showError } = useApp();
  const { data: st, reload } = useQuery<Status>('/v1/mod/load-test');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  const active = !!st && ACTIVE.includes(st.status);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => void reload(), 3000);
    return () => clearInterval(t);
  }, [active, reload]);

  const start = async () => {
    setAsking(false);
    setBusy(true);
    try {
      await api('POST', '/v1/mod/load-test/start', {});
      await reload();
    } catch (e) {
      showError(errorText(e, 'Не получилось запустить проверку'));
    } finally {
      setBusy(false);
    }
  };
  const stop = async () => {
    setBusy(true);
    try {
      await api('POST', '/v1/mod/load-test/stop', {});
      await reload();
    } catch (e) {
      showError(errorText(e, 'Не получилось остановить'));
    } finally {
      setBusy(false);
    }
  };

  const p = st?.progress;
  const r = st?.result;
  return (
    <Screen header={<Header title="Проверка нагрузки" onBack={() => router.back()} />}>
      <Card style={{ gap: 8 }}>
        <Text style={font.title}>Выдержит ли сервер</Text>
        <Small color={colors.text}>
          Сервер создаёт 5 скрытых потоков по 30 тестовых участников с командой и примерно 8 минут изображает их работу: открывают приложение, отмечают задачи и
          шаги, отправляют голосовые и фото, распознают бланки, команда смотрит списки и досье. В конце все тестовые потоки, люди и файлы удаляются.
        </Small>
        <Small color={colors.orange}>
          Настоящие участники тестовых потоков не видят, но пока идёт проверка, приложение у них может работать медленнее. Лучше запускать ночью.
        </Small>
        {!active ? <Button title={busy ? 'Запускаю…' : 'Запустить проверку (8 минут)'} disabled={busy || !st} onPress={() => setAsking(true)} /> : null}
      </Card>

      {active ? (
        <Card style={{ gap: 10 }}>
          <Text style={[font.title, { fontSize: 17 }]}>
            {st?.status === 'preparing' ? 'Создаю тестовые потоки…' : st?.status === 'cleaning' ? 'Удаляю тестовые данные…' : 'Нагрузка идёт'}
          </Text>
          {st?.status === 'running' && p?.totalSec ? (
            <>
              <ProgressBar value={(p.elapsedSec ?? 0) / p.totalSec} />
              <Small>
                {Math.floor((p.elapsedSec ?? 0) / 60)}:{String((p.elapsedSec ?? 0) % 60).padStart(2, '0')} из {Math.round(p.totalSec / 60)}:00
              </Small>
              <Small color={colors.text}>
                Процессор {p.cpu ?? 0}% · память {p.memUsedPct ?? 0}%
                {p.live?.p95 ? ` · медленные ответы ${sec(p.live.p95)}` : ''}
              </Small>
            </>
          ) : null}
          {st?.status !== 'cleaning' ? <Button title="Остановить" variant="secondary" disabled={busy} onPress={() => void stop()} /> : null}
        </Card>
      ) : null}

      {st?.status === 'failed' ? (
        <Card borderColor={colors.red} style={{ gap: 6 }}>
          <Text style={[font.title, { color: colors.red, fontSize: 17 }]}>Проверка прервалась</Text>
          <Small color={colors.text}>{p?.note ?? 'Тестовые данные удалены.'}</Small>
        </Card>
      ) : null}

      {!active && r ? (
        <>
          <Caption>Результат{st?.finishedAt ? ` · ${new Date(st.finishedAt).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}` : ''}</Caption>
          <Verdict r={r} />
          <Caption>Сколько ждали люди</Caption>
          <Groups r={r} />
          <Caption>Сервер</Caption>
          <Server r={r} />
          <Small style={{ fontSize: 12 }}>Тестовые потоки, участники и файлы удалены.</Small>
        </>
      ) : null}

      <ConfirmDialog
        visible={asking}
        title="Запустить проверку?"
        message="Примерно 8 минут сервер будет нагружен 150 тестовыми участниками. Настоящим участникам приложение может отвечать медленнее. Остановить можно в любой момент."
        confirmLabel="Запустить"
        destructive={false}
        onConfirm={() => void start()}
        onCancel={() => setAsking(false)}
      />
    </Screen>
  );
}
