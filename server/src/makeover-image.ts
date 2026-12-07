/**
 * Make Over, этап 3: примерка образа. Фото участника правится моделью GPT Image (OpenAI, Images API,
 * правка фото): новая причёска, макияж или груминг, одежда в выбранном стиле.
 * Лицо, черты, фигура и фон должны остаться прежними — это примерка, а не «улучшение» внешности.
 */
import { createHash } from 'node:crypto';

import OpenAI, { toFile } from 'openai';
import sharp from 'sharp';

export type LookKind = 'hair' | 'face' | 'style';
export type LookImager = { model: string; generate(input: { photo: Buffer; prompt: string; user: string }): Promise<Buffer> };

/** Сервис отказался менять фото (фильтр безопасности) — участнику понятный текст, обращение засчитывается. */
export class LookImageDeclined extends Error {}
/** Сбой сервиса (перегрузка, ключ, деньги на счёте, сеть) — обращение не засчитывается. */
export class LookImageFailed extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

/** Фото уменьшается до 1536 px: модели этого хватает, запрос легче. */
async function prepare(data: Buffer) {
  return sharp(data).rotate().resize({ width: 1536, height: 1536, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
}

type Quality = 'low' | 'medium' | 'high';

export function createLookImager(
  cfg: { apiKey: string; model: string; quality: string },
  fetchFn?: typeof fetch,
): LookImager | null {
  if (!cfg.apiKey) return null;
  const client = new OpenAI({ apiKey: cfg.apiKey, timeout: 180_000, maxRetries: 1, ...(fetchFn ? { fetch: fetchFn } : {}) });
  const quality: Quality = cfg.quality === 'low' || cfg.quality === 'high' ? cfg.quality : 'medium';
  return {
    model: cfg.model,
    async generate({ photo, prompt, user }) {
      try {
        const res = await client.images.edit({
          model: cfg.model,
          image: await toFile(await prepare(photo), 'photo.jpg', { type: 'image/jpeg' }),
          prompt,
          size: '1024x1536',
          quality,
          output_format: 'jpeg',
          output_compression: 90,
          // gpt-image-1.5 по умолчанию слабее держит черты лица; у gpt-image-2 и новее параметр не нужен
          ...(cfg.model.startsWith('gpt-image-1.5') ? { input_fidelity: 'high' as const } : {}),
          // обезличенный идентификатор для системы безопасности OpenAI (не имя и не телефон)
          safety_identifier: createHash('sha256').update(user).digest('hex').slice(0, 32),
        });
        const b64 = res.data?.[0]?.b64_json;
        if (!b64) throw new LookImageDeclined('Сервис не вернул картинку. Попробуйте ещё раз');
        // результат сохраняем в JPEG без метаданных
        return sharp(Buffer.from(b64, 'base64')).jpeg({ quality: 88 }).toBuffer();
      } catch (e) {
        if (e instanceof LookImageDeclined) throw e;
        if (e instanceof OpenAI.BadRequestError && /moderation|safety/i.test(`${e.code ?? ''} ${e.message}`)) {
          throw new LookImageDeclined('Сервис не стал менять это фото. Попробуйте другое фото или другой вариант');
        }
        if (e instanceof OpenAI.RateLimitError) {
          if (e.code === 'insufficient_quota') throw new LookImageFailed('На счёте OpenAI закончились деньги', 429);
          throw new LookImageFailed('Сервис генерации перегружен. Попробуйте через пару минут', 429);
        }
        if (e instanceof OpenAI.APIConnectionError) throw new LookImageFailed('Сервис генерации не ответил. Попробуйте ещё раз', 0);
        if (e instanceof OpenAI.APIError) {
          if ((e.status ?? 0) >= 500) throw new LookImageFailed('Сервис генерации перегружен. Попробуйте через пару минут', e.status ?? 500);
          throw new LookImageFailed(`OpenAI вернул ошибку ${e.status}: ${e.message.slice(0, 300)}`, e.status ?? 0);
        }
        throw e;
      }
    },
  };
}

/* ---------- Варианты для примерки ---------- */

export type Sex = 'female' | 'male' | null;

const PRESETS = {
  female: {
    cuts: ['Каре до плеч', 'Удлинённое каре', 'Боб с косым срезом', 'Пикси', 'Длинные слои', 'Шэг с чёлкой-шторкой'],
    colors: ['Свой цвет', 'Тёплый каштан', 'Шоколадный', 'Медовый блонд', 'Холодный бежевый блонд', 'Медно-рыжий', 'Тёмно-русый'],
    face: ['Естественный дневной макияж', 'Нюд с акцентом на губы', 'Стрелки и нюдовые губы', 'Мягкий smoky eyes', 'Свежая кожа без макияжа'],
  },
  male: {
    cuts: ['Классический кроп', 'Кроп с фейдом', 'Андеркат с текстурой', 'Удлинённая классика', 'Зачёс назад', 'Короткий бокс'],
    colors: ['Свой цвет', 'Темнее на тон', 'Тонировать седину'],
    face: ['Чисто выбрит', 'Лёгкая щетина', 'Короткая ухоженная борода', 'Полная борода', 'Усы и щетина'],
  },
};

export const STYLE_LOOKS: Record<string, { name: string; en: string }> = {
  'quiet-luxury': { name: 'Quiet Luxury', en: 'quiet luxury: understated expensive classics, cashmere, wool, tailored fit, muted tones' },
  'clean-aesthetic': { name: 'Clean Aesthetic', en: 'clean aesthetic: fresh minimal basics, light neutral colours, crisp and simple' },
  'dark-feminine': { name: 'Dark Feminine', en: 'dark feminine: deep rich colours, elegant and mysterious, fitted silhouettes' },
  'avant-garde': { name: 'Avant-garde', en: 'avant-garde: bold architectural shapes, statement pieces, fashion-forward' },
  'masculine-power': { name: 'Masculine Power', en: 'masculine power: strong structured silhouette, sharp tailoring, minimal details' },
  'modern-gentleman': { name: 'Modern Gentleman', en: 'modern gentleman: contemporary classic menswear, neat fit, refined details' },
};

/** Подсказки ИИ-разбора (этап 2), которые тоже можно примерить. */
type AiHints = { hair?: { cuts?: string[]; colors?: string[] }; makeupOrGrooming?: string; style?: { direction?: string } } | null;

/** Что можно примерить: готовые варианты по полу плюс подсказки последнего ИИ-разбора (они первыми). */
export function lookOptions(sex: Sex, ai: AiHints) {
  const p = PRESETS[sex ?? 'female'];
  const uniq = (a: string[]) => [...new Set(a.map((x) => x.trim()).filter(Boolean))];
  const styles = Object.keys(STYLE_LOOKS);
  const aiStyle = ai?.style?.direction && STYLE_LOOKS[ai.style.direction] ? ai.style.direction : null;
  return {
    // пол определяет, что показать: макияж или груминг
    sex,
    cuts: uniq([...(ai?.hair?.cuts ?? []), ...p.cuts]).slice(0, 12),
    colors: uniq([...(ai?.hair?.colors ?? []), ...p.colors]).slice(0, 12),
    face: uniq([...(ai?.makeupOrGrooming ? [ai.makeupOrGrooming] : []), ...p.face]).slice(0, 8),
    styles: aiStyle ? [aiStyle, ...styles.filter((s) => s !== aiStyle)] : styles,
    // какие варианты предложил ИИ-разбор — на экране отмечаются звёздочкой
    fromAi: uniq([...(ai?.hair?.cuts ?? []), ...(ai?.hair?.colors ?? []), ...(ai?.makeupOrGrooming ? [ai.makeupOrGrooming] : []), ...(aiStyle ? [aiStyle] : [])]),
  };
}

const KEEP =
  'Keep the person exactly recognisable: the same face, facial features and proportions, face shape, skin tone and texture, eyes, expression, head pose, body shape and weight, background and lighting. Do not beautify, slim, smooth or reshape the face or body. The result must look like a real unretouched photo of the same person.';

/** Текст запроса для модели. Варианты могут быть на русском — модель их понимает. */
export function lookPrompt(kind: LookKind, o: { cut?: string; color?: string; face?: string; style?: string }, sex: Sex, season: string | null) {
  const person = sex === 'male' ? 'man' : sex === 'female' ? 'woman' : 'person';
  if (kind === 'hair') {
    const color = !o.color || o.color === 'Свой цвет' ? 'keep the natural hair colour' : `hair colour: "${o.color}"`;
    return `Edit this photo of a real ${person}: change only the hairstyle to "${o.cut}"; ${color}. Clothing stays the same. ${KEEP} A realistic salon result, as if photographed right after a visit to a good hairdresser.`;
  }
  if (kind === 'face') {
    const what = sex === 'male' ? `change only the facial hair and grooming: "${o.face}"` : `change only the makeup: "${o.face}"`;
    return `Edit this photo of a real ${person}: ${what}. Hairstyle and clothing stay the same. ${KEEP} Natural, wearable and realistic.`;
  }
  const s = STYLE_LOOKS[o.style ?? ''];
  const palette = season ? ` Use colours that suit the "${season.replace('-', ' ')}" colour season.` : '';
  return `Edit this photo of a real ${person}: dress them in a complete, modest everyday outfit in the style of ${s?.en ?? o.style}.${palette} Change only the clothes, shoes and accessories; hairstyle stays the same. ${KEEP} Realistic fabrics, fit and lighting.`;
}

/** Подпись варианта для экрана. */
export function lookLabel(kind: LookKind, o: { cut?: string; color?: string; face?: string; style?: string }) {
  if (kind === 'hair') return o.color && o.color !== 'Свой цвет' ? `${o.cut} · ${o.color}` : `${o.cut}`;
  if (kind === 'face') return o.face ?? '';
  return STYLE_LOOKS[o.style ?? '']?.name ?? o.style ?? '';
}
