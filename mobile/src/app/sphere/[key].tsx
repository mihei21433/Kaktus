/**
 * Экран сферы: цель, дни недели и шаги выбранного дня (задачи цели) с номерами и галочками.
 * У «Здоровья» — шаги за день, рейтинг и анализы; у «Личного блога» — вход в публикации.
 */
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { useQuery } from '@/data/mod';
import { goalProgress, useApp } from '@/data/store';
import { type Rating, ratingOn, Task } from '@/data/types';
import { addDays, formatDayMonth, formatNumber, parseKey, todayKey } from '@/lib/date';
import { PHONE_STEPS_IOS } from '@/lib/health-steps';
import { Sphere, sphereByKey, sphereTasks } from '@/lib/spheres';
import { Caption, Card, ConfirmDialog, Header, Ionicons, LinkButton, ProgressBar, Screen, Small, Tag } from '@/ui';
import { colors, font } from '@/theme';

const SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const FULL = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
/** Отмечать выполнение можно за 7 прошедших дней; добавлять шаги — со вчерашнего дня и на 60 дней вперёд (как на сервере). */
const ADD_AHEAD = 60;

const monday = (date: string) => addDays(date, -((parseKey(date).getDay() + 6) % 7));

export default function SphereScreen() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const { state } = useApp();
  if (!state.membership.stream) return <Redirect href="/" />;
  const s = sphereByKey(state, key ?? '');
  if (!s) return <Redirect href="/home" />;
  return <SphereView s={s} />;
}

function SphereView({ s }: { s: Sphere }) {
  const { state, actions } = useApp();
  const today = todayKey();
  const [date, setDate] = useState(today);
  const [week, setWeek] = useState(monday(today));
  const [draft, setDraft] = useState('');
  const [removing, setRemoving] = useState<Task | null>(null);

  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const steps = sphereTasks(state.tasks, s, date);
  const done = steps.filter((t) => t.completions[date]).length;
  // Прошедшие дни закрыты: только просмотр. Отмечать — сегодня; добавлять и удалять — сегодня и вперёд.
  const past = date < today;
  const canMark = date === today;
  const canAdd = !!s.goal && !past && date <= addDays(today, ADD_AHEAD);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/home'));

  const add = () => {
    const text = draft.trim();
    if (!text || !s.goal) return;
    actions.addTask({ goalId: s.goal.id, text, date, repeatDaily: false });
    setDraft('');
  };

  return (
    <Screen header={<Header title={s.title} onBack={back} />}>
      {s.goal ? (
        <Card background={s.dim} borderColor={s.dim} style={{ gap: 6 }} onPress={() => router.push({ pathname: '/goal/[id]', params: { id: s.goal?.id ?? '' } })}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Caption color={s.color}>Моя цель</Caption>
            {s.goal.result ? <Caption color={colors.text}>{Math.round(goalProgress(s.goal) * 100)} %</Caption> : null}
          </View>
          {s.goal.result ? (
            <>
              <Text style={[font.title, { lineHeight: 22 }]}>{s.goal.result}</Text>
              <ProgressBar value={goalProgress(s.goal)} color={s.color} height={5} />
              <Small style={{ fontSize: 12 }}>Процент — по отмеченным критериям цели · открыть ›</Small>
            </>
          ) : (
            <Text style={{ color: colors.orange, fontSize: 15, fontWeight: '600' }}>Цель ещё не заполнена — заполнить ›</Text>
          )}
        </Card>
      ) : null}

      {s.kind === 'health' ? <HealthBlock /> : null}
      {s.kind === 'blog' && state.membership.stream?.modules.blog ? (
        <Card onPress={() => router.push('/blog')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Ionicons name="logo-instagram" size={22} color={colors.purple} />
          <View style={{ flex: 1 }}>
            <Text style={[font.title, { fontSize: 15 }]}>Публикации и лента команды</Text>
            <Small style={{ fontSize: 12 }}>Добавить рилс, отметить лайки и комментарии</Small>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </Card>
      ) : null}

      {s.goal ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Pressable accessibilityLabel="Прошлая неделя" hitSlop={8} onPress={() => setWeek(addDays(week, -7))} style={{ padding: 4 }}>
              <Ionicons name="chevron-back" size={20} color={colors.textSecondary} />
            </Pressable>
            <View style={{ flex: 1, flexDirection: 'row', gap: 5 }}>
              {days.map((d, i) => {
                const sel = d === date;
                const has = sphereTasks(state.tasks, s, d).length > 0;
                return (
                  <Pressable
                    key={d}
                    accessibilityRole="button"
                    accessibilityState={{ selected: sel }}
                    accessibilityLabel={`${FULL[parseKey(d).getDay()]}, ${formatDayMonth(d)}`}
                    onPress={() => setDate(d)}
                    style={{
                      flex: 1,
                      height: 62,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: sel ? s.color : d === today ? colors.borderStrong : colors.border,
                      backgroundColor: sel ? s.color : colors.card,
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 1,
                    }}>
                    <Text style={{ fontSize: 11, color: sel ? colors.greenText : colors.textSecondary }}>{SHORT[i]}</Text>
                    <Text style={{ fontSize: 16, fontWeight: '700', color: sel ? colors.greenText : colors.text }}>{parseKey(d).getDate()}</Text>
                    <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: has ? (sel ? colors.greenText : s.color) : 'transparent' }} />
                  </Pressable>
                );
              })}
            </View>
            <Pressable accessibilityLabel="Следующая неделя" hitSlop={8} onPress={() => setWeek(addDays(week, 7))} style={{ padding: 4 }}>
              <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
            </Pressable>
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Caption>
              {date === today ? 'Сегодня' : FULL[parseKey(date).getDay()]}, {formatDayMonth(date)}
            </Caption>
            {steps.length ? <Small style={{ fontSize: 12 }}>{done} из {steps.length} выполнено</Small> : null}
          </View>

          <Card style={{ paddingVertical: 2 }}>
            {steps.length === 0 ? (
              <Small style={{ paddingVertical: 16, textAlign: 'center' }}>{canAdd ? 'На этот день шагов нет — добавьте первый' : 'В этот день шагов не было'}</Small>
            ) : (
              steps.map((t, i) => {
                const isDone = !!t.completions[date];
                return (
                  <Pressable
                    key={t.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: isDone, disabled: !canMark }}
                    disabled={past}
                    onPress={() => (canMark ? actions.toggleTask(t.id, date) : undefined)}
                    onLongPress={() => (t.fromModerator || past ? undefined : setRemoving(t))}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                      paddingVertical: 12,
                      minHeight: 48,
                      borderBottomWidth: i < steps.length - 1 ? 1 : 0,
                      borderBottomColor: colors.border,
                    }}>
                    <Text style={{ width: 22, fontSize: 14, fontWeight: '700', color: colors.textMuted }}>{i + 1}</Text>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={{ fontSize: 15, color: isDone ? colors.textMuted : colors.text, textDecorationLine: isDone ? 'line-through' : 'none' }}>
                        {t.text}
                        {t.minValue ? <Text style={{ color: colors.textSecondary }}>{` · ${t.minValue} ${t.unit ?? ''}`}</Text> : null}
                      </Text>
                      {t.repeatDaily || t.fromModerator ? (
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          {t.repeatDaily ? <Tag label="каждый день" color={colors.textSecondary} /> : null}
                          {t.fromModerator ? <Tag label="от тренера" color={colors.blue} /> : null}
                        </View>
                      ) : null}
                      {t.comment ? <Small style={{ fontSize: 12 }}>Тренер: {t.comment}</Small> : null}
                    </View>
                    <View
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: 8,
                        borderWidth: 2,
                        borderColor: isDone ? colors.green : colors.borderStrong,
                        backgroundColor: isDone ? colors.green : 'transparent',
                        alignItems: 'center',
                        justifyContent: 'center',
                        opacity: canMark ? 1 : 0.4,
                      }}>
                      {isDone ? <Ionicons name="checkmark" size={16} color={colors.greenText} /> : null}
                    </View>
                  </Pressable>
                );
              })
            )}
          </Card>
          {date > today && steps.length ? <Small style={{ fontSize: 12 }}>Отметить шаг можно в его день</Small> : null}

          {canAdd ? (
            <>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                  value={draft}
                  onChangeText={setDraft}
                  onSubmitEditing={add}
                  returnKeyType="done"
                  maxLength={200}
                  placeholder="Новый шаг"
                  placeholderTextColor={colors.textMuted}
                  accessibilityLabel="Новый шаг"
                  style={{ flex: 1, height: 46, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.input, color: colors.text, paddingHorizontal: 12, fontSize: 15 }}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Добавить шаг"
                  disabled={!draft.trim()}
                  onPress={add}
                  style={{ width: 46, height: 46, borderRadius: 12, backgroundColor: s.color, alignItems: 'center', justifyContent: 'center', opacity: draft.trim() ? 1 : 0.4 }}>
                  <Ionicons name="add" size={26} color={colors.greenText} />
                </Pressable>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <LinkButton
                  title="Шаг с настройками ›"
                  color={colors.textSecondary}
                  onPress={() => router.push({ pathname: '/task-new', params: { goalId: s.goal?.id ?? '', date } })}
                />
                <Small style={{ fontSize: 11, alignSelf: 'center' }}>удалить — долгое нажатие</Small>
              </View>
            </>
          ) : past ? (
            <Small style={{ fontSize: 12 }}>День прошёл — шаги изменить нельзя</Small>
          ) : null}
        </>
      ) : (
        <Small>Цель «{s.title}» в вашем потоке не задана — шаги появятся, когда тренер её добавит.</Small>
      )}

      <ConfirmDialog
        visible={!!removing}
        title="Удалить шаг?"
        message={
          removing?.repeatDaily && removing.date < today
            ? `«${removing.text}» перестанет появляться с сегодняшнего дня. Прошлые дни и отметки останутся.`
            : `«${removing?.text ?? ''}»`
        }
        confirmLabel="Удалить"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) actions.deleteTask(removing.id);
          setRemoving(null);
        }}
      />
    </Screen>
  );
}

/** Здоровье в цифрах: шаги за сегодня, рейтинг недели, анализы и индекс. */
function HealthBlock() {
  const { state } = useApp();
  const stream = state.membership.stream!;
  const today = todayKey();
  const steps = state.steps[today] ?? 0;
  const rating = useQuery<Rating>(!state.demo && ratingOn(stream) ? '/v1/me/rating' : null).data;
  const a = state.analyses;
  return (
    <View style={{ gap: 10 }}>
      {stream.modules.steps ? (
        <Card onPress={() => router.push('/steps')} style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={[font.title, { fontSize: 15 }]}>Шаги сегодня</Text>
            <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800' }}>{formatNumber(steps)}</Text>
          </View>
          <ProgressBar value={steps / stream.stepsThreshold} color={colors.orange} height={4} />
          <Small style={{ fontSize: 12 }}>{steps >= stream.stepsThreshold ? 'Порог выполнен' : `До порога ${formatNumber(stream.stepsThreshold - steps)}`} ·{' '}
            {PHONE_STEPS_IOS && !state.demo ? 'из ♥ Apple Health ›' : 'ввести или подключить ›'}
          </Small>
        </Card>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {stream.modules.analyses ? (
          <Card onPress={() => router.push('/analyses')} style={{ flex: 1, gap: 2 }}>
            <Small style={{ fontSize: 12 }}>Индекс здоровья</Small>
            <Text style={{ color: colors.green, fontSize: 20, fontWeight: '800' }}>{a?.index == null ? '—' : `${a.index}%`}</Text>
            <Small style={{ fontSize: 11 }}>{a?.current && !a.current.submitted ? `Сдать до ${formatDayMonth(a.current.deadline)}` : `цель ${a?.targetIndex ?? 75}% · анализы ›`}</Small>
          </Card>
        ) : null}
        {rating ? (
          <Card onPress={() => router.push('/rating')} style={{ flex: 1, gap: 2 }}>
            <Small style={{ fontSize: 12 }}>Рейтинг недели</Small>
            <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800' }}>{rating.me ? `${rating.me.rank} из ${rating.total}` : '—'}</Text>
            <Small style={{ fontSize: 11 }}>{rating.me ? `${formatNumber(rating.me.total)} шагов` : 'кто впереди?'}</Small>
          </Card>
        ) : null}
      </View>
    </View>
  );
}
