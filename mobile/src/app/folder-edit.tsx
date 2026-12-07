/** Изменение раздела папки VP — только тренер и владелец. Без id — новый раздел. */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { VpText } from '@/components/vp-folder';
import { ApiError } from '@/data/api';
import { folderApi, useFolder, vpFill } from '@/data/folder';
import { Button, Caption, Card, ConfirmDialog, Field, Header, Screen, Small } from '@/ui';
import { colors } from '@/theme';

export default function FolderEditScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data } = useFolder();
  const list = data?.sections ?? [];
  const index = list.findIndex((s) => s.id === id);
  const section = index >= 0 ? list[index] : undefined;
  return data ? <Editor key={section?.id ?? 'new'} id={section?.id ?? null} index={index} count={list.length} title={section?.title ?? ''} body={section?.body ?? ''} canEdit={data.canEdit} number={data.number} /> : <Screen header={<Header title="Папка VP" onBack={() => router.back()} />}><Small>Загружаем…</Small></Screen>;
}

function Editor(p: { id: string | null; index: number; count: number; title: string; body: string; canEdit: boolean; number?: number }) {
  const [title, setTitle] = useState(p.title);
  const [body, setBody] = useState(p.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [index, setIndex] = useState(p.index);

  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      after?.();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Нет связи — изменения не сохранены');
    } finally {
      setBusy(false);
    }
  };

  if (!p.canEdit) {
    return (
      <Screen header={<Header title="Папка VP" onBack={() => router.back()} />}>
        <Small>Менять папку могут тренер и владелец.</Small>
      </Screen>
    );
  }

  return (
    <Screen header={<Header title={p.id ? 'Изменить раздел' : 'Новый раздел'} onBack={() => router.back()} />}>
      <Field label="Название" value={title} onChangeText={setTitle} maxLength={120} placeholder="Например: Правила VECTOR PRO {N}" />
      <Field label="Текст" value={body} onChangeText={setBody} multiline maxLength={20000} style={{ minHeight: 260 }} placeholder="Текст раздела" />
      <Card style={{ gap: 4 }}>
        <Caption>Как оформить</Caption>
        <Small style={{ fontSize: 12 }}>Пустая строка — новый абзац.</Small>
        <Small style={{ fontSize: 12 }}>«# Заголовок» в начале строки — подзаголовок.</Small>
        <Small style={{ fontSize: 12 }}>**текст** — жирный.</Small>
        <Small style={{ fontSize: 12 }}>{'{N}'} — номер потока (берётся из названия), {'{N+1}'}, {'{N+2}'} — следующие потоки.</Small>
        <Small style={{ fontSize: 12 }}>Строка «::треугольник» — схема «Гипотеза → Действие → Анализ».</Small>
      </Card>
      <Button title={preview ? 'Скрыть предпросмотр' : 'Предпросмотр'} variant="secondary" onPress={() => setPreview(!preview)} />
      {preview ? (
        <Card background="#141414" borderColor="#2A2A2A">
          <VpText body={vpFill(body, p.number)} />
        </Card>
      ) : null}
      {error ? <Small color={colors.red}>{error}</Small> : null}
      <Button
        title={busy ? 'Сохраняем…' : 'Сохранить'}
        disabled={busy || !title.trim()}
        onPress={() => run(() => folderApi.save(p.id, title.trim(), body), () => router.back())}
      />
      {p.id ? (
        <>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button
              title="↑ Выше"
              variant="secondary"
              small
              disabled={busy || index <= 0}
              style={{ flex: 1 }}
              onPress={() => run(() => folderApi.move(p.id!, 'up'), () => setIndex(index - 1))}
            />
            <Button
              title="↓ Ниже"
              variant="secondary"
              small
              disabled={busy || index >= p.count - 1}
              style={{ flex: 1 }}
              onPress={() => run(() => folderApi.move(p.id!, 'down'), () => setIndex(index + 1))}
            />
          </View>
          <Small style={{ fontSize: 12 }}>Место в папке: {index + 1} из {p.count}. Изменения сразу видят все участники и команда.</Small>
          <Button title="Удалить раздел" variant="danger" disabled={busy} onPress={() => setRemoving(true)} />
        </>
      ) : null}
      <ConfirmDialog
        visible={removing}
        title="Удалить раздел?"
        message={`«${p.title}» пропадёт из папки у всех.`}
        confirmLabel="Удалить"
        onCancel={() => setRemoving(false)}
        onConfirm={() => {
          setRemoving(false);
          void run(() => folderApi.remove(p.id!), () => router.dismissAll());
        }}
      />
    </Screen>
  );
}
