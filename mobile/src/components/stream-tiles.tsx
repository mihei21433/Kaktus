/** Потоки плитками — в стиле сфер участника: список потоков и экран потока с разделами. */
import { router } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { LoadState } from '@/components/mod-ui';
import { MemberLabel, ROLE_LABEL, StreamRole, StreamSummary, useQuery } from '@/data/mod';
import { ratingOn, Stream } from '@/data/types';
import { diffDays, formatDayMonth, formatNumber, plural, todayInZone } from '@/lib/date';
import { Caption, Ionicons, ProgressBar, Small } from '@/ui';
import { colors } from '@/theme';

type Icon = ComponentProps<typeof Ionicons>['name'];

/** Цвет и значок потока — постоянные для потока (по его id). Красный и оранжевый не берём: они про «внимание». */
const LOOKS: { color: string; dim: string; icon: Icon }[] = [
  { color: colors.green, dim: colors.greenDim, icon: 'rocket-outline' },
  { color: colors.blue, dim: '#14263A', icon: 'flame-outline' },
  { color: colors.purple, dim: colors.purpleDim, icon: 'star-outline' },
  { color: colors.teal, dim: colors.tealDim, icon: 'planet-outline' },
];

export function streamLook(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return LOOKS[h % LOOKS.length];
}

export function programDay(s: Pick<Stream, 'startDate' | 'durationDays' | 'timezone'>) {
  return Math.min(s.durationDays, Math.max(1, diffDays(todayInZone(s.timezone), s.startDate) + 1));
}

const SEG: [MemberLabel, string][] = [
  ['on_plan', colors.green],
  ['behind', colors.orange],
  ['no_reports', colors.red],
  ['new', colors.textMuted],
];

/** Полоска «по плану / отстают / без отправок / новые». */
export function LabelBar({ counts, height = 6 }: { counts: Record<MemberLabel, number>; height?: number }) {
  const total = SEG.reduce((n, [k]) => n + counts[k], 0);
  return (
    <View style={{ flexDirection: 'row', height, borderRadius: height / 2, overflow: 'hidden', backgroundColor: colors.cardAlt, gap: 2 }}>
      {total ? SEG.map(([k, c]) => (counts[k] ? <View key={k} style={{ flex: counts[k], backgroundColor: c }} /> : null)) : null}
    </View>
  );
}

function IconBox({ icon, color, dim, size = 38 }: { icon: Icon; color: string; dim: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: 12, backgroundColor: dim, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={icon} size={Math.round(size * 0.5)} color={color} />
    </View>
  );
}

function Badge({ text, color, dim }: { text: string; color: string; dim: string }) {
  return (
    <View style={{ backgroundColor: dim, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3 }}>
      <Text style={{ color, fontSize: 11, fontWeight: '700' }}>{text}</Text>
    </View>
  );
}

function Tile({ children, color, onPress, label, style }: { children: ReactNode; color?: string; onPress: () => void; label: string; style?: object }) {
  return (
    <Pressable style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.85 : 1 })} accessibilityRole="button" accessibilityLabel={label} onPress={onPress}>
      <View
        style={[
          { flex: 1, backgroundColor: colors.card, borderRadius: 18, padding: 12, gap: 6, borderWidth: 1, borderColor: colors.border },
          color ? { borderTopWidth: 4, borderTopColor: color } : null,
          style,
        ]}>
        {children}
      </View>
    </Pressable>
  );
}

/** Что сейчас главное в потоке — одной плашкой. */
function streamBadge(s: StreamSummary) {
  if (s.pending) return { text: `${s.pending} ${plural(s.pending, ['заявка', 'заявки', 'заявок'])}`, color: colors.orange, dim: colors.orangeDim };
  if (s.write) return { text: `${s.write} написать`, color: colors.red, dim: colors.redDim };
  if (s.counts.no_reports) return { text: `${s.counts.no_reports} молчат`, color: colors.red, dim: colors.redDim };
  if (s.counts.behind) return { text: `${s.counts.behind} отстают`, color: colors.orange, dim: colors.orangeDim };
  if (s.members) return { text: 'всё ок', color: colors.green, dim: colors.greenDim };
  return null;
}

/** Плитка потока в списке «Потоки». */
export function StreamTile({ s }: { s: StreamSummary }) {
  const look = streamLook(s.id);
  const active = s.counts.on_plan + s.counts.behind + s.counts.no_reports + s.counts.new;
  const pct = active ? Math.round((s.counts.on_plan / active) * 100) : null;
  const badge = streamBadge(s);
  return (
    <Tile color={look.color} label={`Поток ${s.name}`} onPress={() => router.push({ pathname: '/mod/hub/[id]', params: { id: s.id } })} style={{ minHeight: 178 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <IconBox icon={look.icon} color={look.color} dim={look.dim} />
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ fontSize: 20, fontWeight: '800', color: look.color }}>{pct === null ? '—' : `${pct}%`}</Text>
          <Text style={{ fontSize: 10, color: colors.textSecondary }}>по плану</Text>
        </View>
      </View>
      <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text, marginTop: 4 }} numberOfLines={1}>
        {s.name}
      </Text>
      <Small style={{ fontSize: 11 }}>
        День {programDay(s)} из {s.durationDays} · {s.members} уч.
      </Small>
      <View style={{ marginTop: 'auto', gap: 8 }}>
        <LabelBar counts={s.counts} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
          <Small style={{ fontSize: 11, flexShrink: 1 }}>{ROLE_LABEL[s.myRole] ?? 'Модератор'}</Small>
          {badge ? <Badge {...badge} /> : null}
        </View>
      </View>
    </Tile>
  );
}

export function NewStreamTile() {
  return (
    <Pressable
      style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.85 : 1 })}
      accessibilityRole="button"
      accessibilityLabel="Новый поток"
      onPress={() => router.push('/mod/stream-new')}>
      <View style={{ flex: 1, minHeight: 178, borderRadius: 18, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#14263A', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="add" size={24} color={colors.blue} />
        </View>
        <Text style={{ color: colors.blue, fontWeight: '600', fontSize: 14 }}>Новый поток</Text>
      </View>
    </Pressable>
  );
}

/** Маленькая плитка-кнопка: значок и подпись. */
export function ActionTile({ icon, color, dim, title, onPress }: { icon: Icon; color: string; dim: string; title: string; onPress: () => void }) {
  return (
    <Pressable style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.85 : 1 })} accessibilityRole="button" accessibilityLabel={title} onPress={onPress}>
      <View style={{ flex: 1, backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, paddingVertical: 10, paddingHorizontal: 4, alignItems: 'center', gap: 6 }}>
        <IconBox icon={icon} color={color} dim={dim} size={34} />
        <Text style={{ fontSize: 11, color: colors.textSecondary, textAlign: 'center' }} numberOfLines={2}>
          {title}
        </Text>
      </View>
    </Pressable>
  );
}

/** Раскладка плиток по строкам; в неполной строке — пустые места, чтобы плитки были одной ширины. */
export function TileGrid({ cols, gap = 10, stretchLast, children }: { cols: number; gap?: number; stretchLast?: boolean; children: ReactNode[] }) {
  const items = children.filter(Boolean);
  const rows: ReactNode[][] = [];
  for (let i = 0; i < items.length; i += cols) rows.push(items.slice(i, i + cols));
  return (
    <View style={{ gap }}>
      {rows.map((r, i) => (
        <View key={i} style={{ flexDirection: 'row', gap }}>
          {r}
          {Array.from({ length: stretchLast && i === rows.length - 1 && r.length === 1 ? 0 : cols - r.length }, (_, k) => (
            <View key={`e${k}`} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
    </View>
  );
}

/* ---------- Экран потока ---------- */

export type StreamHubData = Stream & {
  myRole: StreamRole;
  day: number;
  members: number;
  pending: number;
  counts: Record<MemberLabel, number>;
  taskRate: number | null;
  avgSteps: number | null;
  statementsToday: number;
  awaitingReply: number;
  write: { count: number; names: string[] };
  measurement: { name: string; deadline: string; missing: number } | null;
  blogWeek: { posts: number; authors: number };
  nextEvent: { title: string; startDate: string; endDate: string; time: string; today: boolean } | null;
  makeoverDay: number | null;
  makeoverStart: string | null;
  goals: number;
};

function Dot({ n, color }: { n: number; color: string }) {
  if (!n) return null;
  return (
    <View style={{ position: 'absolute', top: 8, right: 8, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: colors.bg, fontSize: 11, fontWeight: '800' }}>{n > 99 ? '99+' : n}</Text>
    </View>
  );
}

function SectionTile({ icon, color, dim, title, sub, dot, dotColor, onPress }: { icon: Icon; color: string; dim: string; title: string; sub: string; dot?: number; dotColor?: string; onPress: () => void }) {
  return (
    <Tile label={`${title}: ${sub}`} onPress={onPress} style={{ minHeight: 112 }}>
      <IconBox icon={icon} color={color} dim={dim} size={36} />
      <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text, marginTop: 4 }} numberOfLines={1}>
        {title}
      </Text>
      <Text style={{ fontSize: 11, lineHeight: 15, color: colors.textSecondary }} numberOfLines={2}>
        {sub}
      </Text>
      <Dot n={dot ?? 0} color={dotColor ?? colors.orange} />
    </Tile>
  );
}

function TodayTile({ icon, color, dim, value, unit, title, sub, onPress }: { icon: Icon; color: string; dim: string; value: string; unit: string; title: string; sub: string; onPress: () => void }) {
  return (
    <Tile color={color} label={`${title}: ${value} ${unit}`} onPress={onPress} style={{ minHeight: 128 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <IconBox icon={icon} color={color} dim={dim} />
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ fontSize: 20, fontWeight: '800', color }}>{value}</Text>
          <Text style={{ fontSize: 10, color: colors.textSecondary }}>{unit}</Text>
        </View>
      </View>
      <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text, marginTop: 4 }}>{title}</Text>
      <Small style={{ fontSize: 11 }}>{sub}</Small>
    </Tile>
  );
}

function MiniStat({ value, label, color }: { value: string; label: string; color?: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: colors.cardAlt, borderRadius: 14, padding: 10 }}>
      <Text style={{ fontSize: 18, fontWeight: '800', color: color ?? colors.text }}>{value}</Text>
      <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 2 }}>{label}</Text>
    </View>
  );
}

function eventText(e: NonNullable<StreamHubData['nextEvent']>) {
  const when = e.today ? 'сегодня' : formatDayMonth(e.startDate);
  return `${when}${e.time ? ` ${e.time}` : ''}: ${e.title}`;
}

/** Содержимое экрана потока: день программы, кто как идёт, «Сегодня» и разделы плитками. */
export function StreamHub({ id, greeting }: { id: string; greeting?: ReactNode }) {
  const { data: d, error, loading, reload } = useQuery<StreamHubData>(`/v1/mod/streams/${id}/hub`);
  if (!d) return <LoadState loading={loading} error={error} onRetry={reload} />;
  const look = streamLook(d.id);
  const go = (pathname: string) => () => router.push({ pathname: pathname as never, params: { id } });
  const legend: [string, number, string][] = [
    ['По плану', d.counts.on_plan, colors.green],
    ['Отстают', d.counts.behind, colors.orange],
    ['Без отправок', d.counts.no_reports, colors.red],
    ...(d.counts.new ? ([['Новые', d.counts.new, colors.textMuted]] as [string, number, string][]) : []),
  ];

  const sections = [
    <SectionTile key="m" icon="people-outline" color={colors.blue} dim="#14263A" title="Участники" sub={`${d.members} · досье каждого`} dot={d.write.count} dotColor={colors.red} onPress={go('/mod/stream/[id]')} />,
    <SectionTile key="r" icon="person-add-outline" color={colors.orange} dim={colors.orangeDim} title="Заявки" sub={d.pending ? 'ждут одобрения' : 'новых нет'} dot={d.pending} onPress={() => router.push('/requests')} />,
    <SectionTile key="c" icon="calendar-outline" color={colors.teal} dim={colors.tealDim} title="Календарь" sub={d.nextEvent ? eventText(d.nextEvent) : 'событий впереди нет'} onPress={go('/mod/calendar/[id]')} />,
    d.modules.analyses ? (
      <SectionTile
        key="a"
        icon="pulse-outline"
        color={colors.green}
        dim={colors.greenDim}
        title="Анализы"
        sub={d.measurement ? (d.measurement.missing ? `${d.measurement.missing} не сдали «${d.measurement.name}»` : `«${d.measurement.name}» сдали все`) : 'индекс здоровья'}
        dot={d.measurement?.missing}
        onPress={go('/mod/health/[id]')}
      />
    ) : null,
    <SectionTile key="mo" icon="sparkles-outline" color={colors.purple} dim={colors.purpleDim} title="Make Over" sub={d.makeoverDay ? `день ${d.makeoverDay} · фото и план` : d.makeoverStart ? `старт ${formatDayMonth(d.makeoverStart)}` : 'старт не назначен'} onPress={go('/mod/makeover/[id]')} />,
    d.modules.blog ? (
      <SectionTile key="b" icon="logo-instagram" color="#E1306C" dim="#3A1426" title="Блог" sub={`${d.blogWeek.posts} ${plural(d.blogWeek.posts, ['публикация', 'публикации', 'публикаций'])} за неделю`} onPress={go('/mod/blog/[id]')} />
    ) : null,
    d.modules.goals ? (
      <SectionTile key="g" icon="flag-outline" color={colors.blue} dim="#14263A" title="Цели" sub={`${d.goals} ${plural(d.goals, ['глобальная цель', 'глобальные цели', 'глобальных целей'])}`} onPress={go('/mod/goals/[id]')} />
    ) : null,
    ratingOn(d) ? (
      <SectionTile key="rt" icon="trophy-outline" color={colors.orange} dim={colors.orangeDim} title="Рейтинг" sub="шаги за неделю" onPress={() => router.push({ pathname: '/rating', params: { streamId: id } })} />
    ) : null,
    <SectionTile key="br" icon="paper-plane-outline" color={colors.orange} dim={colors.orangeDim} title="Рассылка" sub="написать всем" onPress={() => router.push('/broadcasts')} />,
    <SectionTile key="s" icon="settings-outline" color={colors.textSecondary} dim={colors.cardAlt} title="Настройки" sub="код, правила, команда, программа" onPress={go('/mod/stream-settings/[id]')} />,
  ];

  return (
    <>
      {greeting}
      <View style={{ backgroundColor: colors.card, borderRadius: 20, borderWidth: 1, borderColor: colors.border, borderTopWidth: 4, borderTopColor: look.color, padding: 14, gap: 12 }}>
        <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
          <View style={{ width: 92, height: 92, borderRadius: 46, borderWidth: 8, borderColor: look.dim, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 26, fontWeight: '800', color: colors.text }}>{d.day}</Text>
            <Text style={{ fontSize: 10, color: colors.textSecondary }}>день из {d.durationDays}</Text>
          </View>
          <View style={{ flex: 1, gap: 6 }}>
            <Small style={{ fontSize: 12 }}>
              {d.members} {plural(d.members, ['участник', 'участника', 'участников'])} · код {d.code}
            </Small>
            {legend.map(([t, n, c]) => (
              <View key={t} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c }} />
                <Text style={{ color: colors.text, fontSize: 13, flex: 1 }}>{t}</Text>
                <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>{n}</Text>
              </View>
            ))}
          </View>
        </View>
        <ProgressBar value={d.day / d.durationDays} color={look.color} height={5} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <MiniStat value={d.taskRate === null ? '—' : `${Math.round(d.taskRate * 100)}%`} label="задачи за 7 дней" color={colors.green} />
        {d.modules.statements ? <MiniStat value={`${d.statementsToday}/${d.members}`} label="заявления сегодня" /> : null}
        {d.modules.steps ? <MiniStat value={d.avgSteps === null ? '—' : formatNumber(Math.round(d.avgSteps))} label="шагов в среднем" /> : null}
      </View>

      <Caption>Сегодня</Caption>
      <TileGrid cols={2}>
        {[
          <TodayTile
            key="w"
            icon="chatbubble-ellipses-outline"
            color={d.write.count ? colors.red : colors.green}
            dim={d.write.count ? colors.redDim : colors.greenDim}
            value={String(d.write.count)}
            unit={plural(d.write.count, ['человек', 'человека', 'человек'])}
            title="Кому написать"
            sub={d.write.count ? d.write.names.join(', ') + (d.write.count > d.write.names.length ? '…' : '') : 'никого — все в ритме'}
            onPress={() => router.push({ pathname: '/mod/attention', params: { streamId: id } })}
          />,
          d.modules.statements ? (
            <TodayTile
              key="s"
              icon="checkbox-outline"
              color={colors.green}
              dim={colors.greenDim}
              value={String(d.awaitingReply)}
              unit="ждут ответа"
              title="Заявления"
              sub={d.awaitingReply ? 'поставьте реакцию или ответьте' : `сегодня ${d.statementsToday} из ${d.members}`}
              onPress={go('/mod/stream/[id]')}
            />
          ) : null,
        ]}
      </TileGrid>

      <Caption>Разделы потока</Caption>
      <TileGrid cols={3} stretchLast>
        {sections}
      </TileGrid>
    </>
  );
}
