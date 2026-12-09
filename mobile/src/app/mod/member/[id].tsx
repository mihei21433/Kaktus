import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';

import { Avatar, LabelTag, LoadState } from '@/components/mod-ui';
import { FeedbackEditor } from '@/components/statement-feedback';
import { VoicePlayer } from '@/components/voice-player';
import { DISCLAIMER, IndexCard, IndicatorRow, SummaryTiles } from '@/components/analyses-ui';
import { type Analyses, errorText, latestWithValues, openBlank } from '@/data/analyses';
import { type MemberBlog } from '@/data/blog';
import { api, ApiError } from '@/data/api';
import { DayView, Dossier, useQuery } from '@/data/mod';
import { useApp } from '@/data/store';
import { streamHorizons } from '@/data/types';
import { mmss } from '@/lib/audio';
import { formatDayMonth, formatNumber, formatTime, plural } from '@/lib/date';
import { ActionSheet, Button, Caption, Card, Chip, ConfirmDialog, Header, Ionicons, ProgressBar, RowLink, Screen, Small, Stat, Tag, ui } from '@/ui';
import { colors, font } from '@/theme';
import { CodeDialog } from '@/components/code-box';
import { MakeoverTab } from '@/components/makeover-mod';

type Tab = 'overview' | 'tasks' | 'goals' | 'steps' | 'statements' | 'analyses' | 'makeover';
const TABS: { value: Tab; label: string }[] = [
  { value: 'overview', label: 'Обзор' },
  { value: 'tasks', label: 'Задачи' },
  { value: 'goals', label: 'Цели' },
  { value: 'steps', label: 'Шаги' },
  { value: 'statements', label: 'Заявления' },
  { value: 'analyses', label: 'Анализы' },
  { value: 'makeover', label: 'Make Over' },
];

const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)} %`);

export default function DossierScreen() {
  const { id, tab: initialTab } = useLocalSearchParams<{ id: string; tab?: string }>();
  const { showError } = useApp();
  const { data, error, loading, reload } = useQuery<Dossier>(`/v1/mod/members/${id}`);
  const [tab, setTab] = useState<Tab>(TABS.some((t) => t.value === initialTab) ? (initialTab as Tab) : 'overview');
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [confirmCode, setConfirmCode] = useState(false);
  const [newCode, setNewCode] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const assign = () => router.push({ pathname: '/mod/assign/[id]', params: { id } });
  const phone = data?.member.contact && /^\+?\d[\d\s()-]{6,}$/.test(data.member.contact) ? data.member.contact : null;

  const issueCode = async () => {
    try {
      setNewCode((await api<{ loginCode: string }>('POST', `/v1/mod/members/${id}/login-code`)).loginCode);
    } catch (e) {
      showError(e instanceof ApiError ? e.message : 'Не удалось выдать код');
    }
  };

  const toggleBlock = async () => {
    if (!data) return;
    try {
      await api('POST', `/v1/mod/memberships/${id}/${data.member.blocked ? 'unblock' : 'block'}`);
      await reload();
    } catch (e) {
      showError(e instanceof ApiError ? e.message : 'Не удалось изменить доступ');
    }
  };

  return (
    <Screen
      header={
        <Header
          title="Досье"
          onBack={() => router.back()}
          rightIcon={data ? 'ellipsis-horizontal' : undefined}
          rightColor={colors.blue}
          onRight={data ? () => setMenu(true) : undefined}
        />
      }>
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      {data ? (
        <>
          <View style={[ui.row, { gap: 12 }]}>
            <Avatar name={data.member.name} size={44} uri={data.member.avatarUrl} />
            <View style={{ flex: 1, gap: 2 }}>
              <View style={[ui.row, { gap: 6 }]}>
                <Text style={font.h2} numberOfLines={1}>
                  {data.member.name}
                </Text>
                <LabelTag label={data.stats.label} blocked={data.member.blocked} />
              </View>
              <Small style={{ fontSize: 12 }}>
                {`День ${data.stats.streamDay} из ${data.stream.durationDays} · `}
                {data.stats.dayInStream === 1 ? 'вступил(а) сегодня' : `вступил(а) ${formatDayMonth(data.stats.joinedOn)}`}
                {data.member.contact ? ` · ${data.member.contact}` : ''}
              </Small>
            </View>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {TABS.map((t) => (
              <Chip key={t.value} label={t.label} color={colors.blue} selected={tab === t.value} onPress={() => setTab(t.value)} />
            ))}
          </ScrollView>

          {tab === 'overview' ? <OverviewTab d={data} memberId={id} /> : null}
          {tab === 'tasks' ? <TasksTab d={data} onAssign={data.member.blocked ? undefined : assign} /> : null}
          {tab === 'goals' ? <GoalsTab d={data} /> : null}
          {tab === 'steps' ? <StepsTab d={data} /> : null}
          {tab === 'statements' ? <StatementsTab d={data} /> : null}
          {tab === 'analyses' ? <AnalysesTab memberId={id} /> : null}
          {tab === 'makeover' ? <MakeoverTab memberId={id} /> : null}

          <ActionSheet
            visible={menu}
            title={data.member.name}
            onClose={() => setMenu(false)}
            items={[
              ...(!data.member.blocked ? [{ label: 'Поставить задачу', color: colors.blue, onPress: assign }] : []),
              ...(phone
                ? [
                    { label: 'Позвонить', onPress: () => void Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`) },
                    { label: 'Написать в WhatsApp', onPress: () => void Linking.openURL(`https://wa.me/${phone.replace(/\D/g, '')}`) },
                  ]
                : []),
              { label: 'Выдать новый код входа', onPress: () => setConfirmCode(true) },
              {
                label: data.member.blocked ? 'Разблокировать участника' : 'Заблокировать участника',
                color: data.member.blocked ? colors.green : colors.red,
                onPress: () => (data.member.blocked ? void toggleBlock() : setConfirmBlock(true)),
              },
            ]}
          />
          <ConfirmDialog
            visible={confirmCode}
            title="Выдать новый код входа?"
            message={`Для случая, когда ${data.member.name} потерял(а) код или телефон. Старый код перестанет работать, а на всех телефонах участник выйдет из аккаунта. Данные сохранятся.`}
            confirmLabel="Выдать код"
            destructive={false}
            onCancel={() => setConfirmCode(false)}
            onConfirm={() => {
              setConfirmCode(false);
              void issueCode();
            }}
          />
          <CodeDialog
            code={newCode}
            title={`Код входа: ${data.member.name}`}
            text="Передайте код участнику. Он введёт его в приложении: «Уже есть аккаунт — войти по коду»."
            shareText={`Ваш новый код входа в «Кактус»: ${newCode}. Откройте приложение → «Уже есть аккаунт — войти по коду».`}
            onClose={() => setNewCode(null)}
          />
          <ConfirmDialog
            visible={confirmBlock}
            title="Заблокировать участника?"
            message={`${data.member.name} потеряет доступ к потоку: не сможет отмечать задачи, отправлять шаги и заявления. Данные сохранятся и вернутся после разблокировки.`}
            confirmLabel="Заблокировать"
            onCancel={() => setConfirmBlock(false)}
            onConfirm={() => {
              setConfirmBlock(false);
              void toggleBlock();
            }}
          />
        </>
      ) : null}
    </Screen>
  );
}

function OverviewTab({ d, memberId }: { d: Dossier; memberId: string }) {
  const s = d.stats;
  return (
    <>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Stat label="Задачи" value={pct(s.taskRate)} sub="за 7 дней" />
        <Stat label="Заявления" value={`${s.statementsSent}/${s.statementDays}`} sub={`за ${s.statementDays} ${plural(s.statementDays, ['день', 'дня', 'дней'])}`} />
        <Stat label="Шаги в среднем" value={s.avgSteps === null ? '—' : formatNumber(s.avgSteps)} sub="за 7 дней" />
      </View>
      {d.stream.modules.blog ? <BlogRow memberId={memberId} name={d.member.name} /> : null}
      <Card style={{ gap: 10 }}>
        <Text style={font.title}>Цели и сроки</Text>
        {d.interim.length === 0 ? (
          <Small>У участника нет промежуточных целей. Они появятся, когда участник или модератор их поставит.</Small>
        ) : (
          d.interim.map((i) => (
            <View key={i.id} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ color: colors.text, fontSize: 13, flex: 1 }}>
                  {streamHorizons(d.stream).find((h) => h.id === i.horizon)?.name ?? 'Срок'} · {i.text}
                </Text>
                <Small style={{ fontSize: 12 }}>{i.target ? `${Math.round((i.progress / i.target) * 100)} %` : i.progress}</Small>
              </View>
              <ProgressBar value={i.target ? i.progress / i.target : 0} color={colors.blue} height={4} />
            </View>
          ))
        )}
      </Card>
      <Card style={{ gap: 10 }}>
        <Row label="Последняя активность" value={s.lastActivity ? formatDayMonth(s.lastActivity) : 'не было'} />
        <Row label="Серия активных дней" value={`${s.streak} ${plural(s.streak, ['день', 'дня', 'дней'])}`} />
        <Row label="Просрочено задач" value={String(s.overdue)} valueColor={s.overdue ? colors.red : undefined} />
        <Row label="Дней ниже порога шагов" value={String(s.stepsBelow)} />
      </Card>
      {d.member.contract || d.member.about ? (
        <Card style={{ gap: 6 }}>
          {d.member.contract ? (
            <>
              <Caption color={colors.green}>Контракт</Caption>
              <Text style={{ color: colors.text, fontSize: 13 }}>{d.member.contract}</Text>
            </>
          ) : null}
          {d.member.about ? (
            <>
              <Caption style={{ marginTop: 6 }}>Видение</Caption>
              <Text style={{ color: colors.text, fontSize: 13 }}>{d.member.about}</Text>
            </>
          ) : null}
        </Card>
      ) : null}
    </>
  );
}

/** Блог участника за неделю — со ссылкой на его публикации. */
function BlogRow({ memberId, name }: { memberId: string; name: string }) {
  const { data } = useQuery<MemberBlog>(`/v1/mod/members/${memberId}/blog?period=week`);
  const subtitle = data
    ? `за неделю: рилсы ${data.counts.reels}, посты ${data.counts.posts}${data.supportRate === null ? '' : ` · поддержка коллег ${Math.round(data.supportRate * 100)} %`}`
    : 'загрузка…';
  return (
    <Card style={{ paddingVertical: 0 }}>
      <RowLink title="Личный блог" subtitle={subtitle} onPress={() => router.push({ pathname: '/mod/blog-member/[id]', params: { id: memberId, name } })} />
    </Card>
  );
}

function Row({ label, value, valueColor }: { label: string; value: string; valueColor?: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Small>{label}</Small>
      <Text style={{ color: valueColor ?? colors.text, fontSize: 13, fontWeight: '600' }}>{value}</Text>
    </View>
  );
}

type TaskFilter = 'all' | 'moderator' | 'undone';

function TasksTab({ d, onAssign }: { d: Dossier; onAssign?: () => void }) {
  const [f, setF] = useState<TaskFilter>('all');
  const pick = (day: DayView) =>
    day.tasks.filter((t) => (f === 'all' ? true : f === 'moderator' ? t.fromModerator : !t.done));
  const days = d.days.filter((day) => pick(day).length);
  return (
    <>
      {onAssign ? <Button title="Поставить задачу" variant="blue" small onPress={onAssign} /> : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Stat label="Выполнение" value={pct(d.stats.taskRate)} />
        <Stat label="Серия" value={String(d.stats.streak)} />
        <Stat label="Просрочено" value={String(d.stats.overdue)} />
      </View>
      <View style={ui.wrap}>
        <Chip label="Все" color={colors.blue} selected={f === 'all'} onPress={() => setF('all')} />
        <Chip label="От модератора" color={colors.blue} selected={f === 'moderator'} onPress={() => setF('moderator')} />
        <Chip label="Не сделано" color={colors.blue} selected={f === 'undone'} onPress={() => setF('undone')} />
      </View>
      {days.length === 0 ? (
        <Card style={{ alignItems: 'center', gap: 4, paddingVertical: 20 }}>
          <Text style={font.title}>За этот период задач нет</Text>
          <Small style={{ textAlign: 'center' }}>Список появится, как только у участника будут задачи в выбранном окне.</Small>
        </Card>
      ) : null}
      {days.map((day, idx) => {
        const list = pick(day);
        const isToday = idx === 0 && day.date === d.days[0]?.date;
        return (
          <View key={day.date} style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Caption>{formatDayMonth(day.date)}</Caption>
              <Small style={{ fontSize: 11 }}>
                {day.tasks.filter((t) => t.done).length} из {day.tasks.length}
              </Small>
            </View>
            <Card style={{ gap: 8 }}>
              {list.map((t) => (
                <View key={t.id} style={[ui.row, { gap: 8 }]}>
                  <Text style={{ color: t.done ? colors.green : colors.textMuted, width: 14 }}>{t.done ? '✓' : '○'}</Text>
                  <Text style={{ color: colors.text, fontSize: 13, flex: 1 }}>{t.text}</Text>
                  {t.fromModerator ? <Tag label="модератор" color={colors.blue} /> : null}
                  {t.done && t.doneAt ? <Small style={{ fontSize: 11 }}>{formatTime(t.doneAt)}</Small> : null}
                  {!t.done && !isToday ? <Tag label="ПРОПУСК" color={colors.red} /> : null}
                </View>
              ))}
            </Card>
          </View>
        );
      })}
      <Small style={{ fontSize: 11 }}>История за последние 14 дней</Small>
    </>
  );
}

function GoalsTab({ d }: { d: Dossier }) {
  return (
    <>
      <Card style={{ gap: 12 }}>
        <Caption>Глобальные цели и результаты</Caption>
        {d.goals.map((g) => (
          <View key={g.id} style={{ gap: 4 }}>
            <View style={[ui.row, { justifyContent: 'space-between' }]}>
              <View style={[ui.row, { gap: 6, flex: 1 }]}>
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: g.color }} />
                <Text style={font.title}>{g.title}</Text>
                {g.custom ? <Tag label="СВОЯ ЦЕЛЬ" color={colors.green} /> : null}
              </View>
              <Text style={{ color: colors.text, fontWeight: '600', fontSize: 13 }}>{Math.round(g.progress * 100)} %</Text>
            </View>
            <Small style={{ fontSize: 12 }}>{g.result ? `«${g.result}»` : 'Результат ещё не заполнен'}</Small>
          </View>
        ))}
      </Card>
      <Card style={{ gap: 10 }}>
        <Caption>Задачи и цели по срокам</Caption>
        {streamHorizons(d.stream)
          .filter((h) => h.enabled || d.interim.some((i) => i.horizon === h.id))
          .map((h) => {
          const list = d.interim.filter((i) => i.horizon === h.id);
          return (
            <View key={h.id} style={{ gap: 4 }}>
              <Small style={{ fontSize: 11 }}>
                {h.name.toUpperCase()}
                {h.enabled ? '' : ' · выключен'}
              </Small>
              {list.length === 0 ? <Small style={{ fontSize: 12 }}>Целей на этот срок пока нет</Small> : null}
              {list.map((i) => (
                <View key={i.id} style={{ gap: 4 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ color: colors.text, fontSize: 13, flex: 1 }}>{i.text}</Text>
                    <Small style={{ fontSize: 12 }}>
                      {i.progress}/{i.target ?? '—'} {i.unit ?? ''}
                    </Small>
                  </View>
                  <ProgressBar value={i.target ? i.progress / i.target : 0} color={colors.blue} height={4} />
                </View>
              ))}
            </View>
          );
        })}
      </Card>
    </>
  );
}

function StepsTab({ d }: { d: Dossier }) {
  const threshold = d.stream.stepsThreshold;
  const days = [...d.days].reverse();
  const max = Math.max(threshold * 1.3, ...days.map((x) => x.steps ?? 0));
  const reported = d.days.filter((x) => x.steps !== null);
  return (
    <>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Stat label="Среднее" value={d.stats.avgSteps === null ? '—' : `${(d.stats.avgSteps / 1000).toFixed(1)} тыс.`} />
        <Stat label="Порог взят" value={`${reported.filter((x) => (x.steps ?? 0) >= threshold).length}/${reported.length}`} />
        <Stat label="Не сдано" value={String(d.days.length - reported.length)} />
      </View>
      <Card style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={font.title}>{d.days.length} дн.</Text>
          <Small style={{ fontSize: 11 }}>порог {formatNumber(threshold)}</Small>
        </View>
        <View style={{ height: 110, flexDirection: 'row', alignItems: 'flex-end', gap: 4 }}>
          {days.map((x) => (
            <View
              key={x.date}
              style={{
                flex: 1,
                height: Math.max(x.steps ? 6 : 2, ((x.steps ?? 0) / max) * 110),
                borderRadius: 3,
                backgroundColor: x.steps === null ? colors.cardAlt : x.steps >= threshold ? colors.green : colors.borderStrong,
              }}
            />
          ))}
        </View>
      </Card>
      <Caption>Отправки</Caption>
      {reported.length === 0 ? (
        <Card style={{ alignItems: 'center', gap: 4, paddingVertical: 16 }}>
          <Text style={font.title}>Отчётных дней пока нет</Text>
          <Small style={{ textAlign: 'center' }}>Шаги за день появятся здесь, как только участник их отправит.</Small>
        </Card>
      ) : (
        <Card style={{ gap: 8 }}>
          {reported.map((x) => (
            <Row
              key={x.date}
              label={x.stepsSource ? `${formatDayMonth(x.date)} · ${x.stepsSource}` : formatDayMonth(x.date)}
              value={formatNumber(x.steps!)}
              valueColor={x.steps! >= threshold ? colors.green : colors.orange}
            />
          ))}
        </Card>
      )}
    </>
  );
}

function StatementsTab({ d }: { d: Dossier }) {
  const list = d.days.filter((x) => x.statement);
  const voice = list.filter((x) => x.statement!.kind === 'voice');
  const texts = list.filter((x) => x.statement!.kind !== 'voice');
  const avgLen = texts.length ? Math.round(texts.reduce((n, x) => n + x.statement!.text.length, 0) / texts.length) : null;
  const avgSec = voice.length ? voice.reduce((n, x) => n + (x.statement!.durationSec ?? 0), 0) / voice.length : null;
  return (
    <>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Stat label="Заявлений" value={`${list.length}/${d.days.length}`} />
        <Stat label="Средняя длина" value={avgSec !== null ? mmss(avgSec) : avgLen === null ? '—' : `${avgLen} симв.`} sub={avgSec !== null ? 'голосом' : undefined} />
      </View>
      {list.length === 0 ? (
        <Card style={{ alignItems: 'center', gap: 4, paddingVertical: 16 }}>
          <Text style={font.title}>За этот период заявлений нет</Text>
          <Small style={{ textAlign: 'center' }}>Список появится, как только участник пришлёт утреннее заявление.</Small>
        </Card>
      ) : null}
      {list.map((x) => (
        <Card key={x.date} style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={[font.title, { fontSize: 14 }]}>{formatDayMonth(x.date)}</Text>
            <Small style={{ fontSize: 11 }}>
              {x.statement!.kind === 'voice' ? 'голосом · ' : ''}в {formatTime(x.statement!.sentAt)}
            </Small>
          </View>
          {x.statement!.kind === 'voice' ? (
            <VoicePlayer
              linkPath={`/v1/mod/members/${d.member.id}/statements/${x.date}/audio-link`}
              durationSec={x.statement!.durationSec ?? undefined}
              accent={colors.blue}
            />
          ) : (
            <Text style={{ color: colors.text, fontSize: 14, lineHeight: 20 }}>{x.statement!.text}</Text>
          )}
          <FeedbackEditor memberId={d.member.id} date={x.date} value={x.statement!.feedback ?? null} />
        </Card>
      ))}
    </>
  );
}

/** Анализы участника. Открытие вкладки записывается в журнал доступа участника. */
function AnalysesTab({ memberId }: { memberId: string }) {
  const { showError } = useApp();
  const { data, error, loading, reload } = useQuery<Analyses>(`/v1/mod/members/${memberId}/analyses`);
  const [all, setAll] = useState(false);
  if (!data) return <LoadState loading={loading} error={error} onRetry={reload} />;
  const m = latestWithValues(data);
  const indexed = [...data.measurements].reverse().find((x) => x.index) ?? null;
  const withBlanks = [...data.measurements].reverse().find((x) => x.blanks.length) ?? null;
  return (
    <>
      <IndexCard m={indexed} target={data.targetIndex} />
      {!m ? (
        <Card style={{ alignItems: 'center', gap: 4, paddingVertical: 16 }}>
          <Text style={font.title}>Результатов пока нет</Text>
          <Small style={{ textAlign: 'center' }}>
            {data.measurements.length ? 'Участник ещё не ввёл значения.' : 'Откройте замер в настройках потока — участник получит просьбу сдать анализы.'}
          </Small>
        </Card>
      ) : (
        <>
          <Small style={{ fontSize: 12 }}>
            {m.name} · {m.summary.filled} из {m.summary.total} показателей{m.submittedAt ? ' · залито' : ' · ещё не залито'}
            {data.sex ? '' : ' · пол не указан'}
          </Small>
          <SummaryTiles m={m} />
          <Caption>{all ? 'Все показатели' : 'Отклонения и показатели у границы'}</Caption>
          {data.catalog
            .filter((c) => (all ? !!m.values[c.id] : ['low', 'high', 'border', 'unknown'].includes(m.values[c.id]?.status ?? '')))
            .map((c) => (
              <IndicatorRow key={c.id} c={c} m={m} />
            ))}
          <Button title={all ? 'Только отклонения' : 'Показать все показатели'} variant="secondary" small onPress={() => setAll(!all)} />
        </>
      )}
      {withBlanks ? (
        <>
          <Caption>Бланки · {withBlanks.name}</Caption>
          {withBlanks.blanks.map((b) => (
            <Card
              key={b.id}
              onPress={() => openBlank(`/v1/mod/members/${memberId}/blanks/${b.id}/link`).catch((e) => showError(errorText(e, 'Не удалось открыть')))}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name={b.mime === 'application/pdf' ? 'document-outline' : 'image-outline'} size={18} color={colors.blue} />
              <Text style={{ color: colors.text, flex: 1 }} numberOfLines={1}>
                {b.fileName}
              </Text>
              <Text style={{ color: colors.blue, fontWeight: '600' }}>Открыть</Text>
            </Card>
          ))}
        </>
      ) : null}
      <Small style={{ fontSize: 11 }}>{DISCLAIMER}</Small>
    </>
  );
}
