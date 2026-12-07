/**
 * Обратная связь команды на утреннее заявление: реакция и/или короткий ответ.
 * Команда ставит её в досье участника, участник видит под своим заявлением и получает пуш.
 */
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { api, ApiError } from '@/data/api';
import { useApp } from '@/data/store';
import { StatementFeedback } from '@/data/types';
import { formatTime } from '@/lib/date';
import { Button, Field, Small } from '@/ui';
import { colors } from '@/theme';

export const REACTIONS = ['👍', '🔥', '💪', '❤️', '👏'] as const;

/** Как участник видит ответ команды. */
export function FeedbackNote({ fb, accent = colors.green }: { fb: StatementFeedback; accent?: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }}>
      {fb.reaction ? <Text style={{ fontSize: 26 }}>{fb.reaction}</Text> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Small style={{ fontSize: 12 }} color={accent}>
          {fb.by ? `${fb.by} · команда` : 'Команда потока'}
          {fb.at ? ` · ${formatTime(fb.at)}` : ''}
        </Small>
        {fb.reply ? <Text style={{ color: colors.text, fontSize: 14, lineHeight: 20 }}>{fb.reply}</Text> : <Small style={{ fontSize: 13 }}>отметили ваше заявление</Small>}
      </View>
    </View>
  );
}

/** Ответ команды в досье: реакция одним нажатием, текст — по кнопке «Ответить». */
export function FeedbackEditor({ memberId, date, value }: { memberId: string; date: string; value: StatementFeedback | null }) {
  const { showError } = useApp();
  const [fb, setFb] = useState<StatementFeedback | null>(value);
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (reaction: string | null, reply: string | null) => {
    setBusy(true);
    try {
      const r = await api<{ feedback: StatementFeedback | null }>('PUT', `/v1/mod/members/${memberId}/statements/${date}/feedback`, { reaction, reply });
      setFb(r.feedback);
      setDraft(null);
    } catch (e) {
      showError(e instanceof ApiError ? e.message : 'Не удалось сохранить');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: 8, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {REACTIONS.map((r) => {
          const on = fb?.reaction === r;
          return (
            <Pressable
              key={r}
              disabled={busy}
              accessibilityLabel={on ? `Убрать реакцию ${r}` : `Реакция ${r}`}
              onPress={() => void save(on ? null : r, fb?.reply ?? null)}
              style={({ pressed }) => ({
                width: 38,
                height: 34,
                borderRadius: 10,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 1,
                borderColor: on ? colors.blue : colors.border,
                backgroundColor: on ? colors.blue + '22' : 'transparent',
                opacity: pressed ? 0.6 : 1,
              })}>
              <Text style={{ fontSize: 18 }}>{r}</Text>
            </Pressable>
          );
        })}
        <View style={{ flex: 1 }} />
        {draft === null ? (
          <Pressable onPress={() => setDraft(fb?.reply ?? '')} hitSlop={8}>
            <Small color={colors.blue}>{fb?.reply ? 'Изменить ответ' : 'Ответить'}</Small>
          </Pressable>
        ) : null}
      </View>
      {fb?.reply && draft === null ? (
        <View style={{ gap: 2 }}>
          <Small style={{ fontSize: 11 }}>{fb.by ? `ответ · ${fb.by}` : 'ответ команды'}</Small>
          <Text style={{ color: colors.text, fontSize: 14, lineHeight: 20 }}>{fb.reply}</Text>
        </View>
      ) : null}
      {draft !== null ? (
        <>
          <Field value={draft} onChangeText={setDraft} placeholder="Короткий ответ участнику" multiline maxLength={300} counter focusColor={colors.blue} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Отмена" variant="secondary" small style={{ flex: 1 }} disabled={busy} onPress={() => setDraft(null)} />
            {fb?.reply ? <Button title="Удалить" variant="secondary" small style={{ flex: 1 }} disabled={busy} onPress={() => void save(fb.reaction, null)} /> : null}
            <Button title="Отправить" variant="blue" small style={{ flex: 1 }} disabled={busy || !draft.trim()} onPress={() => void save(fb?.reaction ?? null, draft.trim())} />
          </View>
          <Small style={{ fontSize: 12 }}>Участник получит уведомление. Текст ответа в уведомление не попадает.</Small>
        </>
      ) : null}
    </View>
  );
}
