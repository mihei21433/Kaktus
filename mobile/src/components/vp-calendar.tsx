/**
 * Календарь мероприятий в виде таблицы, как бумажный график программы:
 * неделя — строка из 7 дней, над ней даты, под ними клетки событий; многодневные события — полосой.
 * Нажатие на клетку — подробности снизу. Тренер и владелец добавляют, меняют и удаляют события.
 */
import { router } from 'expo-router';
import { ComponentRef, useRef, useState } from 'react';
import { LayoutChangeEvent, Modal, Pressable, ScrollView, Text, View } from 'react-native';

import { CalendarEvent, calendarApi, KINDS, useCalendar } from '@/data/calendar';
import { ApiError } from '@/data/api';
import { addDays, diffDays, parseKey, todayKey } from '@/lib/date';
import { colors, font } from '@/theme';
import { Button, ConfirmDialog, Header, Ionicons, Screen, Small } from '@/ui';

import { VpLogo } from './vp-folder';

const GAP = 4;
const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'нояб', 'дек'];
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const WEEKDAYS_FULL = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'];

/** Понедельник недели, в которую попадает дата. */
export function weekStart(key: string): string {
  return addDays(key, -((parseKey(key).getDay() + 6) % 7));
}

/** «Понедельник, 7 декабря» или «27–29 ноября». */
export function eventWhen(e: Pick<CalendarEvent, 'startDate' | 'endDate'>): string {
  const s = parseKey(e.startDate);
  if (e.endDate === e.startDate) {
    const wd = WEEKDAYS_FULL[(s.getDay() + 6) % 7];
    return `${wd[0].toUpperCase()}${wd.slice(1)}, ${s.getDate()} ${MONTHS_GEN[s.getMonth()]}`;
  }
  const f = parseKey(e.endDate);
  return s.getMonth() === f.getMonth()
    ? `${s.getDate()}–${f.getDate()} ${MONTHS_GEN[f.getMonth()]}`
    : `${s.getDate()} ${MONTHS_GEN[s.getMonth()]} – ${f.getDate()} ${MONTHS_GEN[f.getMonth()]}`;
}

type Segment = { event: CalendarEvent; col: number; span: number };

/** Недели календаря: от первой недели с событиями (или текущей) до последней (или +5 недель от текущей). */
function buildWeeks(events: CalendarEvent[], today: string) {
  const now = weekStart(today);
  let first = now;
  let last = addDays(now, 7 * 5);
  for (const e of events) {
    if (e.startDate < first) first = weekStart(e.startDate);
    if (e.endDate > last) last = weekStart(e.endDate);
  }
  const weeks: { start: string; lanes: Segment[][] }[] = [];
  for (let w = first; w <= last; w = addDays(w, 7)) {
    const end = addDays(w, 6);
    const segs = events
      .filter((e) => e.startDate <= end && e.endDate >= w)
      .map((e) => {
        const s = e.startDate < w ? w : e.startDate;
        const f = e.endDate > end ? end : e.endDate;
        return { event: e, col: diffDays(s, w), span: diffDays(f, s) + 1 };
      })
      .sort((a, b) => a.col - b.col || b.span - a.span);
    // несколько событий в один день — раскладываем по строкам
    const lanes: Segment[][] = [];
    for (const seg of segs) {
      const lane = lanes.find((l) => l.every((x) => x.col + x.span <= seg.col || seg.col + seg.span <= x.col));
      if (lane) lane.push(seg);
      else lanes.push([seg]);
    }
    weeks.push({ start: w, lanes: lanes.length ? lanes : [[]] });
  }
  return weeks;
}

/** Цвета клетки по виду события. */
function tileStyle(kind: CalendarEvent['kind']) {
  const c = KINDS[kind].color;
  if (kind === 'trainer') return { bg: '#3A4654', border: '#3A4654', text: '#E6EBF0' };
  if (kind === 'weekend') return { bg: '#000000', border: c, text: c };
  if (kind === 'vector') return { bg: '#26364F', border: '#3D5A86', text: '#CFE0FF' };
  return { bg: c + '29', border: c + '5C', text: c };
}

/** Подпись в клетке: у типовых встреч — короткое название вида, у остальных — своё название. */
function tileText(e: CalendarEvent, span: number): { title: string; sub: string } {
  const k = KINDS[e.kind];
  const typical = ['startup', 'trainer', 'buddy', 'family'].includes(e.kind) && e.title === k.label;
  const title = typical ? k.short : e.title;
  const sub = e.time && (span > 1 || title.length <= 14) ? e.time : '';
  return { title, sub };
}

function Tile({ seg, width, today, onPress }: { seg: Segment; width: number; today: string; onPress: () => void }) {
  const e = seg.event;
  const st = tileStyle(e.kind);
  const wide = seg.span > 1;
  const { title, sub } = tileText(e, seg.span);
  const isToday = e.startDate <= today && e.endDate >= today;
  const past = e.endDate < today;
  // узкая клетка: длинное слово сначала уменьшаем, а если не помещается и так — переносим по слогам через дефис
  const fit = (width - 4) / 0.88; // сколько «букв × размер шрифта» влезает в строку
  const longest = Math.max(...title.split(/\s+/).map((w) => w.length));
  const small = Math.max(7, Math.min(8, fit / longest));
  const label = wide ? title : title.split(/\s+/).map((w) => (w.length * small > fit ? `${w.slice(0, Math.ceil(w.length / 2))}-\n${w.slice(Math.ceil(w.length / 2))}` : w)).join(' ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${e.title}, ${eventWhen(e)}`}
      onPress={onPress}
      style={({ pressed }) => ({
        width,
        height: 52,
        borderRadius: 10,
        borderWidth: e.kind === 'weekend' ? 1.5 : 1,
        borderColor: isToday ? colors.green : st.border,
        backgroundColor: st.bg,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 2,
        opacity: pressed ? 0.75 : past ? 0.45 : 1,
        ...(isToday ? { borderWidth: 2 } : null),
      })}>
      <Text
        numberOfLines={wide ? 2 : 4}
        style={{
          color: st.text,
          fontSize: wide ? 14 : small,
          lineHeight: wide ? 17 : small * 1.2,
          fontWeight: '800',
          textTransform: 'uppercase',
          letterSpacing: wide ? 1.5 : 0,
          textAlign: 'center',
        }}>
        {label}
      </Text>
      {sub ? <Text style={{ color: st.text, fontSize: wide ? 11 : 8.5, fontWeight: '600', opacity: 0.85, marginTop: 1 }}>{sub}</Text> : null}
    </Pressable>
  );
}

/** Таблица-календарь. streamId — для команды; без него — календарь потока участника. */
export function CalendarScreen({ streamId, onBack }: { streamId?: string; onBack?: () => void }) {
  const { data, error } = useCalendar(streamId);
  const [width, setWidth] = useState(0);
  const [open, setOpen] = useState<CalendarEvent | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const today = todayKey();
  const thisWeek = weekStart(today);
  const weeks = data ? buildWeeks(data.events, today) : [];
  const cell = width ? (width - GAP * 6) / 7 : 0;
  const editStream = streamId ?? data?.streamId;

  const onWeekLayout = (start: string) => (ev: LayoutChangeEvent) => {
    if (start !== thisWeek || scrolled || !scroll.current) return;
    scroll.current.scrollTo({ y: Math.max(0, ev.nativeEvent.layout.y - 4), animated: false });
    setScrolled(true);
  };

  const addButton =
    data?.canEdit && editStream ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Добавить событие"
        onPress={() => router.push({ pathname: '/calendar-edit', params: { streamId: editStream } })}
        style={({ pressed }) => ({
          width: 38,
          height: 38,
          borderRadius: 19,
          backgroundColor: colors.card,
          borderWidth: 1,
          borderColor: colors.border,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: pressed ? 0.7 : 1,
        })}>
        <Ionicons name="add" size={24} color={colors.green} />
      </Pressable>
    ) : null;

  return (
    <Screen
      inTabs={!onBack}
      scroll={false}
      header={
        onBack ? (
          <Header
            title={data?.streamName ? `Календарь · ${data.streamName}` : 'Календарь'}
            onBack={onBack}
            rightIcon={data?.canEdit ? 'add' : undefined}
            onRight={data?.canEdit && editStream ? () => router.push({ pathname: '/calendar-edit', params: { streamId: editStream } }) : undefined}
          />
        ) : undefined
      }
      contentStyle={{ paddingHorizontal: 12, paddingBottom: 0, gap: 0 }}>
      {!onBack ? (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingHorizontal: 4, marginBottom: 10 }}>
          <View style={{ gap: 6 }}>
            <VpLogo />
            <Text style={font.h1}>Календарь</Text>
          </View>
          {addButton}
        </View>
      ) : (
        <View style={{ height: 8 }} />
      )}

      <View style={{ flexDirection: 'row', gap: GAP, paddingBottom: 6 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {WEEKDAYS.map((d, i) => (
          <Text key={d} style={{ flex: 1, textAlign: 'center', color: i > 4 ? colors.textSecondary : colors.textMuted, fontSize: 12, fontWeight: '700' }}>
            {d}
          </Text>
        ))}
      </View>

      {!data ? (
        <Small style={{ padding: 8 }}>{error ?? 'Загружаем…'}</Small>
      ) : (
        <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
          {data.events.length === 0 ? (
            <Small style={{ textAlign: 'center', paddingVertical: 10 }}>
              {data.canEdit ? 'Событий пока нет — добавьте первое кнопкой «+».' : 'Тренер ещё не заполнил календарь потока.'}
            </Small>
          ) : null}
          {cell > 0 &&
            weeks.map((w) => (
              <View key={w.start} onLayout={onWeekLayout(w.start)} style={{ marginTop: 8 }}>
                <View style={{ flexDirection: 'row', gap: GAP, marginBottom: 4 }}>
                  {Array.from({ length: 7 }, (_, i) => {
                    const day = addDays(w.start, i);
                    const d = parseKey(day);
                    const isToday = day === today;
                    const past = day < today;
                    return (
                      <View key={day} style={{ width: cell, alignItems: 'center' }}>
                        <Text style={{ fontSize: 14, fontWeight: '700', color: isToday ? colors.green : past ? colors.textMuted : colors.text }}>{d.getDate()}</Text>
                        <Text style={{ fontSize: 9, color: isToday ? colors.green : colors.textMuted, fontWeight: isToday ? '700' : '400' }}>
                          {isToday ? 'сегодня' : MONTHS_SHORT[d.getMonth()]}
                        </Text>
                      </View>
                    );
                  })}
                </View>
                {w.lanes.map((lane, li) => {
                  const out = [];
                  for (let c = 0; c < 7; ) {
                    const seg = lane.find((s) => s.col === c);
                    if (seg) {
                      out.push(<Tile key={seg.event.id} seg={seg} width={cell * seg.span + GAP * (seg.span - 1)} today={today} onPress={() => setOpen(seg.event)} />);
                      c += seg.span;
                    } else {
                      out.push(
                        <View key={`e${c}`} style={{ width: cell, height: li ? 0 : 52, borderRadius: 10, backgroundColor: colors.card, opacity: addDays(w.start, c) < today ? 0.3 : 0.55 }} />,
                      );
                      c++;
                    }
                  }
                  return (
                    <View key={li} style={{ flexDirection: 'row', gap: GAP, marginTop: li ? GAP : 0 }}>
                      {out}
                    </View>
                  );
                })}
              </View>
            ))}
        </ScrollView>
      )}

      <EventSheet event={open} canEdit={!!data?.canEdit} streamId={editStream} onClose={() => setOpen(null)} />
    </Screen>
  );
}

/** Подробности события снизу экрана. */
function EventSheet({ event, canEdit, streamId, onClose }: { event: CalendarEvent | null; canEdit: boolean; streamId?: string; onClose: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const today = todayKey();
  const k = event ? KINDS[event.kind] : null;
  const st = event ? tileStyle(event.kind) : null;

  const remove = async () => {
    if (!event || !streamId) return;
    setBusy(true);
    try {
      await calendarApi.remove(streamId, event.id);
      setConfirm(false);
      onClose();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Не удалось удалить — проверьте интернет');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={!!event} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' }} onPress={onClose}>
        <Pressable onPress={() => {}} style={{ backgroundColor: colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingTop: 10, paddingBottom: 34, gap: 10 }}>
          <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: colors.borderStrong, alignSelf: 'center', marginBottom: 6 }} />
          {event && k && st ? (
            <>
              <Text style={{ color: event.startDate <= today && event.endDate >= today ? colors.green : colors.textSecondary, fontSize: 12, fontWeight: '800', letterSpacing: 1 }}>
                {(event.startDate <= today && event.endDate >= today ? 'СЕГОДНЯ · ' : '') + eventWhen(event).toUpperCase()}
              </Text>
              <Text style={{ color: colors.text, fontSize: 24, fontWeight: '800' }}>{event.title}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: st.bg, borderWidth: 1, borderColor: st.border }}>
                  <Text style={{ color: st.text, fontSize: 12, fontWeight: '700' }}>{k.label}</Text>
                </View>
                {event.time ? <Text style={{ color: colors.textSecondary, fontSize: 15 }}>{event.time}</Text> : null}
              </View>
              {event.description ? (
                <View style={{ backgroundColor: colors.cardAlt, borderRadius: 12, padding: 14 }}>
                  <Text style={{ color: '#C9D2DB', fontSize: 14, lineHeight: 20 }}>{event.description}</Text>
                </View>
              ) : null}
              {err ? <Small color={colors.red}>{err}</Small> : null}
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
                {canEdit && streamId ? (
                  <>
                    <Button title="Удалить" variant="secondary" style={{ flex: 1 }} onPress={() => setConfirm(true)} />
                    <Button
                      title="Изменить"
                      style={{ flex: 1 }}
                      onPress={() => {
                        onClose();
                        router.push({ pathname: '/calendar-edit', params: { streamId, id: event.id } });
                      }}
                    />
                  </>
                ) : (
                  <Button title="Закрыть" variant="secondary" style={{ flex: 1 }} onPress={onClose} />
                )}
              </View>
            </>
          ) : null}
        </Pressable>
      </Pressable>
      <ConfirmDialog
        visible={confirm}
        title="Удалить событие?"
        message={event ? `«${event.title}» пропадёт из календаря потока у всех участников.` : undefined}
        confirmLabel={busy ? 'Удаляем…' : 'Удалить'}
        onConfirm={remove}
        onCancel={() => setConfirm(false)}
      />
    </Modal>
  );
}

/** Выбор дня: месяц с листанием, нажатие — выбрать дату. */
export function DayPicker({ value, onChange, min }: { value: string; onChange: (v: string) => void; min?: string }) {
  const [month, setMonth] = useState(value.slice(0, 7) + '-01');
  const first = parseKey(month);
  const shift = (n: number) => {
    const d = new Date(first.getFullYear(), first.getMonth() + n, 1);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`);
  };
  const start = weekStart(month);
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const rows = [0, 1, 2, 3, 4, 5].map((r) => days.slice(r * 7, r * 7 + 7)).filter((r) => r.some((d) => d.slice(0, 7) === month.slice(0, 7)));
  const today = todayKey();
  const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
  return (
    <View style={{ backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 10, gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
        <Pressable hitSlop={10} onPress={() => shift(-1)} accessibilityLabel="Предыдущий месяц">
          <Ionicons name="chevron-back" size={20} color={colors.textSecondary} />
        </Pressable>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>
          {MONTHS[first.getMonth()]} {first.getFullYear()}
        </Text>
        <Pressable hitSlop={10} onPress={() => shift(1)} accessibilityLabel="Следующий месяц">
          <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row' }}>
        {WEEKDAYS.map((d) => (
          <Text key={d} style={{ flex: 1, textAlign: 'center', color: colors.textMuted, fontSize: 11, fontWeight: '700' }}>
            {d}
          </Text>
        ))}
      </View>
      {rows.map((r) => (
        <View key={r[0]} style={{ flexDirection: 'row' }}>
          {r.map((d) => {
            const inMonth = d.slice(0, 7) === month.slice(0, 7);
            const sel = d === value;
            const off = !!min && d < min;
            return (
              <Pressable key={d} disabled={off} onPress={() => onChange(d)} style={{ flex: 1, alignItems: 'center', paddingVertical: 3 }}>
                <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: sel ? colors.green : 'transparent', borderWidth: d === today && !sel ? 1 : 0, borderColor: colors.green }}>
                  <Text style={{ color: sel ? colors.greenText : off ? colors.border : inMonth ? colors.text : colors.textMuted, fontSize: 14, fontWeight: sel ? '800' : '500' }}>
                    {parseKey(d).getDate()}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
