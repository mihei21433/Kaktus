/**
 * Календарь мероприятий в виде таблицы, как бумажный график программы:
 * неделя — строка из 7 дней, над ней даты, под ними клетки событий; многодневные события — полосой.
 * Нажатие на клетку — подробности снизу. Тренер и владелец добавляют, меняют и удаляют события.
 */
import { router } from 'expo-router';
import { ComponentRef, useEffect, useRef, useState } from 'react';
import { Animated, GestureResponderEvent, LayoutChangeEvent, Modal, Pressable, ScrollView, Text, View } from 'react-native';

import { Calendar, CalendarEvent, calendarApi, KINDS, useCalendar } from '@/data/calendar';
import { ApiError } from '@/data/api';
import { addDays, diffDays, formatDayMonth, parseKey, plural, todayKey } from '@/lib/date';
import { colors, font } from '@/theme';
import { ActionSheet, Button, Caption, ConfirmDialog, Header, Ionicons, Screen, Small } from '@/ui';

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

/** Недели календаря: от первой недели с событиями (или текущей) до последней (или +12 недель от текущей). */
function buildWeeks(events: CalendarEvent[], today: string) {
  const now = weekStart(today);
  let first = now;
  let last = addDays(now, 7 * 12);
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

type TileProps = {
  seg: Segment;
  width: number;
  today: string;
  lifted?: boolean;
  onPress: () => void;
  onLongPress?: (e: GestureResponderEvent) => void;
  onPressOut?: () => void;
};

function Tile({ seg, width, today, lifted, onPress, onLongPress, onPressOut }: TileProps) {
  const e = seg.event;
  const wide = seg.span > 1;
  const isToday = e.startDate <= today && e.endDate >= today;
  const past = e.endDate < today;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${e.title}, ${eventWhen(e)}`}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressOut={onPressOut}
      delayLongPress={450}
      style={({ pressed }) => ({ opacity: lifted ? 0.25 : pressed ? 0.75 : past ? 0.45 : 1 })}>
      <TileFace event={e} span={seg.span} width={width} highlight={isToday} wide={wide} />
    </Pressable>
  );
}

/** Внешний вид клетки события — и в таблице, и «в руке» при перетаскивании. */
function TileFace({ event: e, span, width, highlight, wide }: { event: CalendarEvent; span: number; width: number; highlight?: boolean; wide: boolean }) {
  const st = tileStyle(e.kind);
  const { title, sub } = tileText(e, span);
  // узкая клетка: длинное слово сначала уменьшаем, а если не помещается и так — переносим по слогам через дефис
  const fit = (width - 4) / 0.88; // сколько «букв × размер шрифта» влезает в строку
  const longest = Math.max(...title.split(/\s+/).map((w) => w.length));
  const small = Math.max(7, Math.min(8, fit / longest));
  const label = wide ? title : title.split(/\s+/).map((w) => (w.length * small > fit ? `${w.slice(0, Math.ceil(w.length / 2))}-\n${w.slice(Math.ceil(w.length / 2))}` : w)).join(' ');
  return (
    <View
      style={{
        width,
        height: 52,
        borderRadius: 10,
        borderWidth: highlight ? 2 : e.kind === 'weekend' ? 1.5 : 1,
        borderColor: highlight ? colors.green : st.border,
        backgroundColor: st.bg,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 2,
      }}>
      <Text
        numberOfLines={wide ? 2 : 4}
        style={{
          color: st.text,
          fontSize: wide ? (span > 2 ? 14 : 11) : small,
          lineHeight: wide ? (span > 2 ? 17 : 13) : small * 1.2,
          fontWeight: '800',
          textTransform: 'uppercase',
          letterSpacing: wide ? (span > 2 ? 1.5 : 0.5) : 0,
          textAlign: 'center',
        }}>
        {label}
      </Text>
      {sub ? <Text style={{ color: st.text, fontSize: wide ? 11 : 8.5, fontWeight: '600', opacity: 0.85, marginTop: 1 }}>{sub}</Text> : null}
    </View>
  );
}

type Drag = { event: CalendarEvent; offset: number; length: number; target: string | null };
type Area = { x: number; y: number; w: number; h: number };

/** Таблица-календарь. streamId — для команды; без него — календарь потока участника. */
export function CalendarScreen({ streamId, onBack }: { streamId?: string; onBack?: () => void }) {
  const { data, error, apply } = useCalendar(streamId);
  const [width, setWidth] = useState(0);
  const [open, setOpen] = useState<CalendarEvent | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const [dayMenu, setDayMenu] = useState<string | null>(null);
  const [programDay, setProgramDay] = useState<string | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const areaView = useRef<ComponentRef<typeof View>>(null);
  // всё, что нужно жестам между кадрами, — в ref: читается только в обработчиках
  const g = useRef({
    drag: null as Drag | null,
    granted: false,
    area: { x: 0, y: 0, w: 0, h: 0 } as Area,
    scrollY: 0,
    weeks: new Map<string, { y: number; h: number }>(),
    cell: 0,
    edgeTimer: null as ReturnType<typeof setInterval> | null,
    lastPoint: { x: 0, y: 0 },
    toastTimer: null as ReturnType<typeof setTimeout> | null,
    onDrop: (_d: Drag) => {},
  });
  const [ghost] = useState(() => new Animated.ValueXY({ x: 0, y: 0 }));
  const today = todayKey();
  const thisWeek = weekStart(today);
  const weeks = data ? buildWeeks(data.events, today) : [];
  const cell = width ? (width - GAP * 6) / 7 : 0;
  const editStream = streamId ?? data?.streamId;
  const canDrag = !!data?.canEdit && !!editStream;

  const measureArea = () =>
    areaView.current?.measureInWindow((x, y, w, h) => {
      g.current.area = { x, y, w, h };
    });

  const onWeekLayout = (start: string) => (ev: LayoutChangeEvent) => {
    g.current.weeks.set(start, { y: ev.nativeEvent.layout.y, h: ev.nativeEvent.layout.height });
    if (start !== thisWeek || scrolled || !scroll.current) return;
    scroll.current.scrollTo({ y: Math.max(0, ev.nativeEvent.layout.y - 4), animated: false });
    setScrolled(true);
  };

  /** Какой день под пальцем. */
  const dayAt = (pageX: number, pageY: number): string | null => {
    const s = g.current;
    const y = pageY - s.area.y + s.scrollY;
    for (const [start, w] of s.weeks) {
      if (y >= w.y && y < w.y + w.h + 8) {
        const col = Math.min(6, Math.max(0, Math.floor((pageX - s.area.x) / (s.cell + GAP))));
        return addDays(start, col);
      }
    }
    return null;
  };

  const showToast = (text: string, undo?: () => void) => {
    if (g.current.toastTimer) clearTimeout(g.current.toastTimer);
    setToast({ text, undo });
    g.current.toastTimer = setTimeout(() => setToast(null), 5000);
  };

  const stopEdge = () => {
    if (g.current.edgeTimer) clearInterval(g.current.edgeTimer);
    g.current.edgeTimer = null;
  };

  const moveTo = (pageX: number, pageY: number) => {
    const s = g.current;
    const d = s.drag;
    if (!d) return;
    s.lastPoint = { x: pageX, y: pageY };
    // «схваченный» день события — под пальцем
    const left = Math.min(d.offset, 6) * (s.cell + GAP) + s.cell / 2;
    ghost.setValue({ x: pageX - s.area.x - left, y: pageY - s.area.y - 26 });
    const target = dayAt(pageX, pageY);
    if (target !== d.target) {
      s.drag = { ...d, target };
      setDrag(s.drag);
    }
    // у края — листаем календарь, пока палец там
    const edge = pageY < s.area.y + 40 ? -1 : pageY > s.area.y + s.area.h - 40 ? 1 : 0;
    if (!edge) return stopEdge();
    if (s.edgeTimer) return;
    s.edgeTimer = setInterval(() => {
      if (!g.current.drag) return stopEdge();
      g.current.scrollY = Math.max(0, g.current.scrollY + edge * 14);
      scroll.current?.scrollTo({ y: g.current.scrollY, animated: false });
      const p = g.current.lastPoint;
      const t = dayAt(p.x, p.y);
      const cur = g.current.drag;
      if (cur && t !== cur.target) {
        g.current.drag = { ...cur, target: t };
        setDrag(g.current.drag);
      }
    }, 30);
  };

  const endDrag = (drop: boolean) => {
    const s = g.current;
    const d = s.drag;
    stopEdge();
    s.drag = null;
    s.granted = false;
    setDrag(null);
    if (drop && d) g.current.onDrop(d);
  };

  /** Перенос: событие встаёт так, чтобы «схваченный» день оказался под пальцем; длина сохраняется. */
  const onDrop = (d: Drag) => {
    if (!d.target || !data || !editStream) return;
    const startDate = addDays(d.target, -d.offset);
    if (startDate === d.event.startDate) return;
    const endDate = addDays(startDate, d.length - 1);
    const before = data;
    const e = d.event;
    const input = (from: string, to: string) => ({ kind: e.kind, title: e.title, startDate: from, endDate: to, time: e.time, description: e.description });
    apply({ ...data, events: data.events.map((x) => (x.id === e.id ? { ...x, startDate, endDate } : x)).sort((a, b) => a.startDate.localeCompare(b.startDate)) });
    calendarApi
      .save(editStream, input(startDate, endDate), e.id)
      .then((c) => {
        apply(c);
        showToast(`Перенесено: ${eventWhen({ startDate, endDate })}`, () => {
          apply(before);
          calendarApi
            .save(editStream, input(e.startDate, e.endDate), e.id)
            .then((c2) => {
              apply(c2);
              showToast('Перенос отменён');
            })
            .catch((err) => showToast(err instanceof ApiError ? err.message : 'Не удалось отменить — проверьте интернет'));
        });
      })
      .catch((err) => {
        apply(before);
        showToast(err instanceof ApiError ? err.message : 'Не удалось перенести — проверьте интернет');
      });
  };

  useEffect(() => {
    g.current.onDrop = onDrop;
  });

  const startDrag = (event: CalendarEvent, e: GestureResponderEvent) => {
    const { pageX, pageY } = e.nativeEvent;
    measureArea();
    g.current.cell = cell;
    const grabbed = dayAt(pageX, pageY) ?? event.startDate;
    const length = diffDays(event.endDate, event.startDate) + 1;
    const offset = Math.min(length - 1, Math.max(0, diffDays(grabbed, event.startDate)));
    g.current.drag = { event, offset, length, target: grabbed };
    g.current.granted = false;
    setDrag(g.current.drag);
    moveTo(pageX, pageY);
  };

  // отпустили палец, так и не сдвинув — просто «кладём» событие обратно
  const pressOut = () =>
    setTimeout(() => {
      if (g.current.drag && !g.current.granted) endDrag(false);
    }, 60);

  const inTarget = (day: string) => !!drag?.target && day >= addDays(drag.target, -drag.offset) && day <= addDays(drag.target, drag.length - 1 - drag.offset);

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

  const ghostLen = drag ? Math.min(drag.length, 7) : 1;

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
        <View
          ref={areaView}
          style={{ flex: 1 }}
          onLayout={measureArea}
          onStartShouldSetResponderCapture={() => !!g.current.drag}
          onMoveShouldSetResponderCapture={() => !!g.current.drag}
          onResponderGrant={() => {
            g.current.granted = true;
          }}
          onResponderMove={(e) => moveTo(e.nativeEvent.pageX, e.nativeEvent.pageY)}
          onResponderRelease={() => endDrag(true)}
          onResponderTerminate={() => endDrag(false)}
          onResponderTerminationRequest={() => false}>
          <ScrollView
            ref={scroll}
            style={{ flex: 1 }}
            scrollEnabled={!drag}
            scrollEventThrottle={16}
            onScroll={(e) => {
              g.current.scrollY = e.nativeEvent.contentOffset.y;
            }}
            contentContainerStyle={{ paddingBottom: 24 }}
            showsVerticalScrollIndicator={false}>
            {data.events.length === 0 ? (
              <Small style={{ textAlign: 'center', paddingVertical: 10 }}>
                {data.canEdit ? 'Событий пока нет. Нажмите на день, с которого начинается I Weekend, — «Вставить программу». Или добавьте событие кнопкой «+».' : 'Тренер ещё не заполнил календарь потока.'}
              </Small>
            ) : data.canEdit ? (
              <Small style={{ textAlign: 'center', fontSize: 12, paddingTop: 2 }}>Нажмите на день — вставить программу или добавить событие. Зажмите событие — перетащить</Small>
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
                      const hit = inTarget(day);
                      return (
                        <Pressable
                          key={day}
                          disabled={!canDrag}
                          accessibilityLabel={canDrag ? `День ${d.getDate()} ${MONTHS_GEN[d.getMonth()]}` : undefined}
                          onPress={() => setDayMenu(day)}
                          style={{ width: cell, alignItems: 'center', borderRadius: 8, backgroundColor: hit ? colors.green : 'transparent' }}>
                          <Text style={{ fontSize: 14, fontWeight: '700', color: hit ? colors.greenText : isToday ? colors.green : past ? colors.textMuted : colors.text }}>{d.getDate()}</Text>
                          <Text style={{ fontSize: 9, color: hit ? colors.greenText : isToday ? colors.green : colors.textMuted, fontWeight: isToday || hit ? '700' : '400' }}>
                            {isToday ? 'сегодня' : MONTHS_SHORT[d.getMonth()]}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  {w.lanes.map((lane, li) => {
                    const out = [];
                    for (let c = 0; c < 7; ) {
                      const seg = lane.find((s) => s.col === c);
                      if (seg) {
                        out.push(
                          <Tile
                            key={seg.event.id}
                            seg={seg}
                            width={cell * seg.span + GAP * (seg.span - 1)}
                            today={today}
                            lifted={drag?.event.id === seg.event.id}
                            onPress={() => setOpen(seg.event)}
                            onLongPress={canDrag ? (e) => startDrag(seg.event, e) : undefined}
                            onPressOut={canDrag ? pressOut : undefined}
                          />,
                        );
                        c += seg.span;
                      } else {
                        const day = addDays(w.start, c);
                        out.push(
                          <Pressable
                            key={`e${c}`}
                            disabled={!canDrag || li > 0}
                            onPress={() => setDayMenu(day)}
                            style={{
                              width: cell,
                              height: li ? 0 : 52,
                              borderRadius: 10,
                              backgroundColor: colors.card,
                              opacity: !li && inTarget(day) ? 1 : day < today ? 0.3 : 0.55,
                              borderWidth: !li && inTarget(day) ? 1.5 : 0,
                              borderColor: colors.green,
                              borderStyle: 'dashed',
                            }}
                          />,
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

          {drag ? (
            <Animated.View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                transform: [...ghost.getTranslateTransform(), { scale: 1.08 }],
                shadowColor: '#000',
                shadowOpacity: 0.5,
                shadowRadius: 12,
                shadowOffset: { width: 0, height: 6 },
                elevation: 12,
              }}>
              <TileFace event={drag.event} span={ghostLen} width={cell * ghostLen + GAP * (ghostLen - 1)} wide={ghostLen > 1} highlight />
            </Animated.View>
          ) : null}
        </View>
      )}

      {toast ? (
        <View
          style={{
            position: 'absolute',
            left: 16,
            right: 16,
            bottom: 16,
            backgroundColor: colors.cardAlt,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: colors.borderStrong,
            paddingVertical: 12,
            paddingHorizontal: 14,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
          }}>
          <Text style={{ flex: 1, color: colors.text, fontSize: 14 }}>{toast.text}</Text>
          {toast.undo ? (
            <Pressable
              hitSlop={10}
              accessibilityRole="button"
              onPress={() => {
                const u = toast.undo;
                setToast(null);
                u?.();
              }}>
              <Text style={{ color: colors.green, fontWeight: '700', fontSize: 14 }}>Отменить</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <EventSheet event={open} canEdit={!!data?.canEdit} canDelete={data?.canDelete ?? !!data?.canEdit} streamId={editStream} onClose={() => setOpen(null)} />
      <ActionSheet
        visible={!!dayMenu}
        title={dayMenu ? eventWhen({ startDate: dayMenu, endDate: dayMenu }) : undefined}
        onClose={() => setDayMenu(null)}
        items={[
          { label: 'Вставить программу с этого дня', color: colors.green, onPress: () => setProgramDay(dayMenu) },
          { label: 'Добавить событие на этот день', onPress: () => editStream && dayMenu && router.push({ pathname: '/calendar-edit', params: { streamId: editStream, date: dayMenu } }) },
        ]}
      />
      {programDay && editStream && data ? (
        <ProgramDialog
          day={programDay}
          streamId={editStream}
          existing={data.events.length}
          onClose={() => setProgramDay(null)}
          onDone={(c) => {
            const before = data.events;
            setProgramDay(null);
            apply(c);
            showToast('Программа вставлена', () =>
              calendarApi
                .restore(editStream, before)
                .then((c2) => {
                  apply(c2);
                  showToast('Вставка отменена');
                })
                .catch((err) => showToast(err instanceof ApiError ? err.message : 'Не удалось отменить — проверьте интернет')),
            );
          }}
        />
      ) : null}
    </Screen>
  );
}

/** Вставить программу по образцу: выбранный день — первый день I Weekend. */
function ProgramDialog({ day, streamId, existing, onClose, onDone }: { day: string; streamId: string; existing: number; onClose: () => void; onDone: (c: Calendar) => void }) {
  const wd = (parseKey(day).getDay() + 6) % 7; // 0 — понедельник, 4 — пятница
  const friday = addDays(day, (4 - wd + 7) % 7);
  const [start, setStart] = useState<string | null>(wd === 4 ? day : null);
  const [mode, setMode] = useState<'add' | 'replace' | null>(existing ? null : 'add');
  const [info, setInfo] = useState<{ count: number; endDate: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!start) return;
    let alive = true;
    calendarApi
      .program(streamId, start)
      .then((r) => alive && setInfo(r))
      .catch(() => alive && setInfo(null));
    return () => {
      alive = false;
    };
  }, [streamId, start]);

  const go = async () => {
    if (!start || !mode) return;
    setBusy(true);
    setErr(null);
    try {
      onDone(await calendarApi.insertProgram(streamId, start, mode));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Не удалось вставить — проверьте интернет');
    } finally {
      setBusy(false);
    }
  };

  const option = (label: string, on: boolean, onPress: () => void, note?: string) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={{ padding: 12, borderRadius: 12, borderWidth: 1, borderColor: on ? colors.green : colors.border, backgroundColor: on ? colors.greenDim : colors.cardAlt }}>
      <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>{label}</Text>
      {note ? <Small style={{ fontSize: 12, marginTop: 2 }}>{note}</Small> : null}
    </Pressable>
  );

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: 16 }}>
        <View style={{ backgroundColor: colors.card, borderRadius: 18, padding: 18, gap: 10 }}>
          <Text style={font.title}>Вставить программу</Text>
          <Small>Все мероприятия встанут по образцу графика VECTOR PRO. Выбранный день — первый день I Weekend.</Small>
          {wd !== 4 ? (
            <>
              <Caption>В образце I Weekend начинается в пятницу</Caption>
              {option(`Пятница, ${parseKey(friday).getDate()} ${MONTHS_GEN[parseKey(friday).getMonth()]}`, start === friday, () => setStart(friday), 'дни недели — как в образце')}
              {option(`Оставить: ${eventWhen({ startDate: day, endDate: day }).toLowerCase()}`, start === day, () => setStart(day), 'все мероприятия сдвинутся по дням недели')}
            </>
          ) : null}
          {existing ? (
            <>
              <Caption>В календаре уже есть события: {existing}</Caption>
              {option('Добавить к имеющимся', mode === 'add', () => setMode('add'))}
              {option('Заменить все', mode === 'replace', () => setMode('replace'), 'нынешние события календаря удалятся')}
            </>
          ) : null}
          {start && info ? (
            <Small color={colors.text}>
              Будет добавлено {info.count} {plural(info.count, ['событие', 'события', 'событий'])}: с {formatDayMonth(start)} по {formatDayMonth(info.endDate)}.
            </Small>
          ) : null}
          {err ? <Small color={colors.red}>{err}</Small> : null}
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
            <Button title="Отмена" variant="secondary" style={{ flex: 1 }} small onPress={onClose} />
            <Button title={busy ? 'Вставляем…' : 'Вставить'} style={{ flex: 1 }} small disabled={!start || !mode || busy} onPress={go} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** Подробности события снизу экрана. */
function EventSheet({ event, canEdit, canDelete, streamId, onClose }: { event: CalendarEvent | null; canEdit: boolean; canDelete: boolean; streamId?: string; onClose: () => void }) {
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
                    {canDelete ? <Button title="Удалить" variant="secondary" style={{ flex: 1 }} onPress={() => setConfirm(true)} /> : null}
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
