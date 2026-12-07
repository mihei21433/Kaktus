/** Make Over в досье участника: фото по контрольным дням, цветотип с подтверждением, план и отметки индекса образа. */
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { LookResultView } from '@/components/makeover-ai-result';
import { LookGrid } from '@/components/makeover-looks-ui';
import { ACCENT, BeautyIndexCard, CheckpointChips, SeasonDetails, ShotRow, checkpointTitle } from '@/components/makeover-ui';
import { LoadState } from '@/components/mod-ui';
import { errorText } from '@/data/analyses';
import { api } from '@/data/api';
import { type Makeover, planCount } from '@/data/makeover';
import { useQuery } from '@/data/mod';
import { useApp } from '@/data/store';
import { AREAS, LEVELS, MARK_CHECKPOINTS, SEASONS, SHOTS, seasonById } from '@/lib/makeover';
import { Button, Caption, Card, Chip, ProgressBar, Small } from '@/ui';
import { colors, font } from '@/theme';

const LEVEL_COLOR = [colors.textSecondary, colors.orange, colors.green];

export function MakeoverTab({ memberId }: { memberId: string }) {
  const { showError } = useApp();
  const { data, error, loading, reload } = useQuery<Makeover>(`/v1/mod/members/${memberId}/makeover`);
  const [cp, setCp] = useState<number | null>(null);
  const [markCp, setMarkCp] = useState<number | null>(null);
  const [seasonMenu, setSeasonMenu] = useState(false);
  const [showAi, setShowAi] = useState(false);

  if (!data) return <LoadState loading={loading} error={error} onRetry={reload} />;

  const save = async (path: string, body: unknown) => {
    try {
      await api('PUT', `/v1/mod/members/${memberId}/makeover/${path}`, body);
      await reload();
    } catch (e) {
      showError(errorText(e, 'Не удалось сохранить'));
    }
  };

  const checkpoint = cp ?? data.checkpoint;
  const markAt = markCp ?? (MARK_CHECKPOINTS.find((c) => c >= data.checkpoint) ?? 14);
  const season = seasonById(data.season);
  const count = planCount(data);
  const level = (area: string) => data.marks.find((m) => m.area === area && m.checkpoint === markAt)?.level ?? null;
  const shotsAt = (c: number) => data.photos.filter((p) => p.checkpoint === c).length;

  return (
    <>
      <Card style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={[font.title, { flex: 1 }]}>План WOW 14</Text>
          <Small style={{ fontSize: 12 }}>{data.day === null ? 'старт не назначен' : `день ${data.day}`}</Small>
        </View>
        <ProgressBar value={count.total ? count.done / count.total : 0} color={ACCENT} />
        <Small style={{ fontSize: 12 }}>
          Выполнено {count.done} из {count.total} пунктов
        </Small>
      </Card>

      <Caption>Фото</Caption>
      {!data.consent && !data.photos.length ? (
        <Card>
          <Small color={colors.text}>Участник ещё не дал согласие на фото Make Over.</Small>
        </Card>
      ) : (
        <>
          <CheckpointChips value={checkpoint} onChange={setCp} mark={(c) => (shotsAt(c) ? ` · ${shotsAt(c)}` : '')} />
          <Text style={[font.title, { fontSize: 14 }]}>{checkpointTitle(checkpoint)}</Text>
          <ShotRow photos={data.photos} checkpoint={checkpoint} shots={SHOTS} height={160} />
          {checkpoint > 1 ? (
            <>
              <Small style={{ fontSize: 12 }}>Точка А для сравнения</Small>
              <ShotRow photos={data.photos} checkpoint={1} shots={SHOTS} height={110} />
            </>
          ) : null}
        </>
      )}

      <Caption>Цветотип</Caption>
      {season ? (
        <SeasonDetails season={season} confirmed={data.seasonConfirmed} />
      ) : (
        <Card>
          <Small color={colors.text}>Участник ещё не прошёл тест цветотипа. Можно указать цветотип самим.</Small>
        </Card>
      )}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {season && !data.seasonConfirmed ? (
          <Button title="Подтвердить" small style={{ flex: 1 }} onPress={() => void save('season', { season: data.season, confirmed: true })} />
        ) : null}
        <Button title={seasonMenu ? 'Скрыть' : season ? 'Изменить' : 'Указать цветотип'} variant="secondary" small style={{ flex: 1 }} onPress={() => setSeasonMenu(!seasonMenu)} />
      </View>
      {seasonMenu ? (
        <Card style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {SEASONS.map((s) => (
            <Chip
              key={s.id}
              label={s.name}
              color={ACCENT}
              selected={s.id === data.season}
              onPress={() => {
                setSeasonMenu(false);
                void save('season', { season: s.id, confirmed: true });
              }}
            />
          ))}
          {season ? (
            <Chip
              label="Убрать"
              color={colors.red}
              onPress={() => {
                setSeasonMenu(false);
                void save('season', { season: null, confirmed: false });
              }}
            />
          ) : null}
        </Card>
      ) : null}

      <Caption>ИИ-разбор</Caption>
      {data.ai ? (
        <>
          <Card style={{ gap: 8 }}>
            <Small color={colors.text}>
              ИИ предлагает цветотип «{seasonById(data.ai.result.color.season)?.name ?? data.ai.result.color.season}» — гипотеза, проверьте драпировкой вживую.
            </Small>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {data.ai.result.color.season !== data.season || !data.seasonConfirmed ? (
                <Button
                  title="Принять цветотип"
                  small
                  style={{ flex: 1 }}
                  onPress={() => void save('season', { season: data.ai!.result.color.season, confirmed: true })}
                />
              ) : null}
              <Button title={showAi ? 'Скрыть разбор' : 'Весь разбор'} variant="secondary" small style={{ flex: 1 }} onPress={() => setShowAi(!showAi)} />
            </View>
          </Card>
          {showAi ? <LookResultView result={data.ai.result} createdAt={data.ai.createdAt} forTeam /> : null}
        </>
      ) : (
        <Card>
          <Small color={colors.text}>
            {!data.aiAvailable
              ? 'ИИ-разбор ещё не подключён на сервере.'
              : data.aiConsent
                ? 'Участник ещё не запускал разбор.'
                : 'Участник не давал согласия на передачу фото в сервис ИИ.'}
          </Small>
        </Card>
      )}

      <Caption>Примерка образа</Caption>
      {data.looks.some((l) => l.status === 'done') ? (
        <>
          <Small style={{ fontSize: 12 }}>Сначала — «мой выбор» участника. Нажмите на картинку, чтобы сравнить с фото «до».</Small>
          <LookGrid
            looks={[...data.looks.filter((l) => l.status === 'done')].sort((a, b) => Number(b.chosen) - Number(a.chosen))}
            photos={data.photos}
          />
        </>
      ) : (
        <Card>
          <Small color={colors.text}>
            {!data.looksAvailable
              ? 'Примерка ещё не подключена на сервере.'
              : data.looksConsent
                ? 'Участник ещё ничего не примерял.'
                : 'Участник не давал согласия на передачу фото в сервис генерации.'}
          </Small>
        </Card>
      )}

      <Caption>Индекс образа</Caption>
      <BeautyIndexCard index={data.index} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {MARK_CHECKPOINTS.map((c) => (
          <Chip key={c} label={`День ${c}`} color={colors.purple} selected={markAt === c} onPress={() => setMarkCp(c)} />
        ))}
      </View>
      <Card style={{ gap: 12 }}>
        <Small style={{ fontSize: 12 }}>Отметьте, что изменилось к дню {markAt}. Повторное нажатие снимает отметку.</Small>
        {AREAS.map((a) => {
          const cur = level(a.id);
          return (
            <View key={a.id} style={{ gap: 6 }}>
              <Text style={{ color: colors.text, fontSize: 14 }}>{a.label}</Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {LEVELS.map((l, i) => (
                  <Pressable
                    key={l}
                    onPress={() => void save('marks', { area: a.id, checkpoint: markAt, level: cur === i ? null : i })}
                    style={{
                      flex: 1,
                      paddingVertical: 7,
                      borderRadius: 8,
                      borderWidth: 1,
                      alignItems: 'center',
                      borderColor: cur === i ? LEVEL_COLOR[i] : colors.border,
                      backgroundColor: cur === i ? LEVEL_COLOR[i] + '22' : 'transparent',
                    }}>
                    <Text style={{ color: cur === i ? LEVEL_COLOR[i] : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>{l}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          );
        })}
      </Card>

    </>
  );
}
