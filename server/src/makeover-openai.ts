/**
 * Make Over через OpenAI: ИИ-разбор образа (текстовая модель с распознаванием фото, ответ по строгой схеме)
 * и примерка образа (правка фото моделью изображений). Ключ — только на сервере (OPENAI_API_KEY).
 * Во внешний сервис уходят только фото Make Over, пол и выбранный вариант — без имени, телефона и других данных.
 * Модели можно задать явно (OPENAI_TEXT_MODEL, OPENAI_IMAGE_MODEL); иначе берутся из доступных ключу.
 */
import sharp from 'sharp';
import { z } from 'zod';

import { LookAiError, LookResult, type LookAnalyzer } from './makeover-ai.js';
import { LookImageDeclined, LookImageFailed, type LookImager } from './makeover-image.js';

export type OpenAiConfig = { apiKey: string; textModel: string; imageModel: string; baseUrl: string };

/** Ошибка ответа OpenAI: status — код HTTP (0 — нет связи). */
export class OpenAiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string | null = null,
  ) {
    super(message);
  }
}

type ModelInfo = { id: string; created: number };

const NOT_CHAT = /audio|realtime|transcribe|tts|search|image|embedding|moderation|codex|instruct|preview|oss|pro\b|-pro|nano|chat-latest|davinci|babbage|dall-e|whisper|sora|computer|deep-research|\d{4}-\d{2}-\d{2}/;

/** Текстовая модель: самая новая из основных (без mini/nano/pro и снимков по дате). */
export function pickTextModel(models: ModelInfo[]): string | null {
  const main = models.filter((m) => /^gpt-\d/.test(m.id) && !NOT_CHAT.test(m.id));
  const full = main.filter((m) => !/mini/.test(m.id));
  const list = (full.length ? full : main).sort((a, b) => b.created - a.created);
  return list[0]?.id ?? null;
}

/** Модель изображений: самая новая из gpt-image (полная, не mini). */
export function pickImageModel(models: ModelInfo[]): string | null {
  const all = models.filter((m) => /^gpt-image/.test(m.id) && !/\d{4}-\d{2}-\d{2}/.test(m.id));
  const full = all.filter((m) => !/mini/.test(m.id));
  const list = (full.length ? full : all).sort((a, b) => b.created - a.created);
  return list[0]?.id ?? null;
}

/** Строгая схема для OpenAI: у каждого объекта все поля обязательны и лишних нет. */
export function strictSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema) as Record<string, unknown>;
  delete json.$schema;
  const fix = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(fix);
    if (!node || typeof node !== 'object') return;
    const o = node as Record<string, unknown>;
    if (o.type === 'object' && o.properties && typeof o.properties === 'object') {
      o.required = Object.keys(o.properties);
      o.additionalProperties = false;
    }
    for (const v of Object.values(o)) fix(v);
  };
  fix(json);
  return json;
}

async function errorOf(res: Response): Promise<OpenAiError> {
  const text = await res.text().catch(() => '');
  let message = text.slice(0, 300);
  let code: string | null = null;
  try {
    const j = JSON.parse(text) as { error?: { message?: string; code?: string | null; type?: string } };
    message = j.error?.message ?? message;
    code = j.error?.code ?? j.error?.type ?? null;
  } catch {
    // ответ не JSON — оставляем текст
  }
  return new OpenAiError(`OpenAI ${res.status}: ${message}`, res.status, code);
}

export function createOpenAi(cfg: OpenAiConfig, fetchFn: typeof fetch = fetch) {
  if (!cfg.apiKey) return null;
  const base = cfg.baseUrl.replace(/\/$/, '');
  const auth = { Authorization: `Bearer ${cfg.apiKey}` };

  let modelsCache: Promise<ModelInfo[]> | null = null;
  const models = () => {
    modelsCache ??= (async () => {
      const res = await fetchFn(`${base}/models`, { headers: auth, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw await errorOf(res);
      const j = (await res.json()) as { data?: ModelInfo[] };
      return j.data ?? [];
    })().catch((e) => {
      modelsCache = null; // следующая попытка спросит заново
      throw e;
    });
    return modelsCache;
  };
  const textModel = async () => cfg.textModel || pickTextModel(await models()) || 'gpt-4.1';
  const imageModel = async () => cfg.imageModel || pickImageModel(await models()) || 'gpt-image-1';

  const analyzer: LookAnalyzer = {
    model: cfg.textModel || 'openai',
    async analyze({ photos, sex }) {
      const content: unknown[] = [];
      for (const p of photos) {
        content.push({ type: 'text', text: `Фото: ${SHOT_LABEL[p.shot]}` });
        const jpg = await sharp(p.data).rotate().resize({ width: 1536, height: 1536, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
        content.push({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${jpg.toString('base64')}`, detail: 'high' } });
      }
      content.push({ type: 'text', text: `Пол: ${sex ? SEX_LABEL[sex] : 'не указан'}. Сделайте разбор образа.` });
      let res: Response;
      try {
        res = await fetchFn(`${base}/chat/completions`, {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: await textModel(),
            messages: [
              { role: 'system', content: SYSTEM },
              { role: 'user', content },
            ],
            response_format: { type: 'json_schema', json_schema: { name: 'look_result', strict: true, schema: strictSchema(LookResult) } },
            max_completion_tokens: 16000,
          }),
          signal: AbortSignal.timeout(180_000),
        });
      } catch (e) {
        if (e instanceof OpenAiError) throw e;
        throw new OpenAiError('OpenAI не ответил', 0);
      }
      if (!res.ok) throw await errorOf(res);
      const j = (await res.json()) as { choices?: { message?: { content?: string | null; refusal?: string | null }; finish_reason?: string }[] };
      const msg = j.choices?.[0]?.message;
      if (msg?.refusal) throw new LookAiError('Сервис ИИ отказался разбирать эти фото. Попробуйте другие фото или пройдите тест цветотипа.');
      try {
        return LookResult.parse(JSON.parse(msg?.content ?? ''));
      } catch {
        throw new LookAiError('ИИ вернул неполный ответ. Попробуйте ещё раз.');
      }
    },
  };

  const imager: LookImager = {
    model: cfg.imageModel || 'openai',
    async generate({ photo, prompt }) {
      const jpg = await sharp(photo).rotate().resize({ width: 1536, height: 1536, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
      const model = await imageModel().catch((e: unknown) => {
        throw new LookImageFailed(e instanceof Error ? e.message : 'OpenAI: список моделей недоступен', e instanceof OpenAiError ? e.status : 0);
      });
      const send = async (extra: boolean) => {
        const form = new FormData();
        form.append('model', model);
        form.append('prompt', prompt);
        form.append('image', new Blob([new Uint8Array(jpg)], { type: 'image/jpeg' }), 'photo.jpg');
        form.append('n', '1');
        if (extra) {
          // сохранить лицо как можно точнее; средняя детализация — дешевле
          form.append('input_fidelity', 'high');
          form.append('quality', 'medium');
          form.append('size', 'auto');
        }
        try {
          return await fetchFn(`${base}/images/edits`, { method: 'POST', headers: auth, body: form, signal: AbortSignal.timeout(180_000) });
        } catch {
          throw new LookImageFailed('Сервис генерации не ответил. Попробуйте ещё раз', 0);
        }
      };
      let res = await send(true);
      if (!res.ok) {
        const err = await errorOf(res);
        if (err.code === 'moderation_blocked' || /safety|moderation|content policy/i.test(err.message)) {
          throw new LookImageDeclined('Сервис не стал менять это фото. Попробуйте другое фото или другой вариант');
        }
        // модель не знает дополнительных настроек — повторяем с самыми простыми
        if (err.status === 400 && /param|unknown|unsupported|invalid/i.test(err.message)) res = await send(false);
        else throw imageFailure(err);
        if (!res.ok) {
          const err2 = await errorOf(res);
          if (err2.code === 'moderation_blocked' || /safety|moderation|content policy/i.test(err2.message)) {
            throw new LookImageDeclined('Сервис не стал менять это фото. Попробуйте другое фото или другой вариант');
          }
          throw imageFailure(err2);
        }
      }
      const j = (await res.json()) as { data?: { b64_json?: string; url?: string }[] };
      const item = j.data?.[0];
      let raw: Buffer | null = item?.b64_json ? Buffer.from(item.b64_json, 'base64') : null;
      if (!raw && item?.url) {
        const r = await fetchFn(item.url, { signal: AbortSignal.timeout(60_000) }).catch(() => null);
        if (r?.ok) raw = Buffer.from(await r.arrayBuffer());
      }
      if (!raw) throw new LookImageDeclined('Сервис не вернул картинку. Попробуйте ещё раз');
      // результат сохраняем в JPEG без метаданных
      return sharp(raw).jpeg({ quality: 88 }).toBuffer();
    },
  };

  return { analyzer, imager };
}

function imageFailure(err: OpenAiError) {
  if (err.status === 429 || err.status >= 500) return new LookImageFailed('Сервис генерации перегружен. Попробуйте через пару минут', err.status);
  return new LookImageFailed(err.message, err.status);
}

const SHOT_LABEL = { front: 'анфас', profile: 'профиль', full: 'в полный рост' } as const;
const SEX_LABEL = { female: 'женщина', male: 'мужчина' } as const;

const SYSTEM = `Вы — стилист и колорист программы VECTOR PRO MAKE OVER. Участник проходит трёхмесячную трансформацию образа и хочет заметных изменений уже через 14 дней.

По фото определите:
- цветотип по системе 12 сезонов (подтон, контраст, глубина, насыщенность) — честно оцените уверенность: свет, фильтры и камера искажают цвет;
- форму лица и черты, которые стоит подчеркнуть;
- стрижки и оттенки окрашивания, брови, макияж (или груминг для мужчин), базовый уход за кожей;
- стилевое направление из шести: quiet-luxury, clean-aesthetic, dark-feminine, avant-garde, masculine-power, modern-gentleman — и с каких вещей начать;
- 3–5 конкретных шагов на первые 14 дней.

Правила:
- Пишите по-русски, обращайтесь на «вы», коротко и конкретно, как стилист на консультации.
- Раскрывайте индивидуальность, а не подгоняйте под шаблон красоты. Никаких оценок привлекательности, веса и фигуры, никакой критики тела.
- Не давайте медицинских советов и не назначайте косметологических процедур. Если что-то стоит обсудить с врачом или косметологом, так и скажите — без обещаний результата.
- Если фото плохое (тёплый свет, фильтр, макияж, тень, низкое качество), отметьте это в photoQuality и снизьте уверенность.
- Если на фото нет человека или лица не видно, верните photoQuality.ok = false, а остальные поля заполните общими советами с уверенностью low.`;
