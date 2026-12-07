/**
 * ИИ-разбор Make Over: фото участника → Claude (Anthropic) → цветотип и рекомендации по строгой схеме.
 * Во внешний сервис уходят только фото Make Over и пол участника — без имени, телефона и других данных.
 * Результат — гипотеза для участника и тренера, не диагноз и не обязательный план.
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import sharp from 'sharp';
import { z } from 'zod';

import { SEASONS } from './makeover.js';

export const STYLE_DIRECTIONS = ['quiet-luxury', 'clean-aesthetic', 'dark-feminine', 'avant-garde', 'masculine-power', 'modern-gentleman'] as const;

export const LookResult = z.object({
  photoQuality: z.object({
    ok: z.boolean().describe('Хватает ли фото для уверенного разбора'),
    issues: z.array(z.string()).describe('Что мешает: свет, фильтр, макияж, тень, ракурс. Пусто, если всё хорошо'),
  }),
  color: z.object({
    season: z.enum(SEASONS),
    confidence: z.enum(['low', 'medium', 'high']),
    undertone: z.enum(['warm', 'cool', 'neutral']),
    contrast: z.enum(['low', 'medium', 'high']),
    depth: z.enum(['light', 'medium', 'deep']),
    chroma: z.enum(['soft', 'medium', 'bright']),
    why: z.string().describe('2–3 предложения: по каким признакам выбран цветотип'),
    alternative: z.enum(SEASONS).nullable().describe('Второй вероятный цветотип, если сомнения'),
  }),
  face: z.object({ shape: z.string(), features: z.string().describe('Сильные черты, которые стоит подчеркнуть') }),
  hair: z.object({
    cuts: z.array(z.string()).describe('2–4 стрижки или формы с пояснением'),
    colors: z.array(z.string()).describe('2–4 оттенка окрашивания'),
    avoid: z.string(),
    masterNote: z.string().describe('Готовая записка для парикмахера: что сделать'),
  }),
  brows: z.string(),
  makeupOrGrooming: z.string().describe('Женщинам — макияж, мужчинам — борода, усы, уход'),
  skin: z.string().describe('Базовый уход без лечения и процедур'),
  style: z.object({
    direction: z.enum(STYLE_DIRECTIONS),
    why: z.string(),
    silhouettes: z.array(z.string()),
    keyPieces: z.array(z.string()).describe('3–6 вещей, с которых начать'),
    avoid: z.string(),
  }),
  first14: z.array(z.string()).describe('3–5 конкретных шагов на первые 14 дней для заметного результата'),
  summary: z.string().describe('Главное в 2–3 предложениях, обращаясь к человеку на «вы»'),
});
export type LookResult = z.infer<typeof LookResult>;

export type LookPhoto = { shot: 'front' | 'profile' | 'full'; data: Buffer };
export type LookInput = { photos: LookPhoto[]; sex: 'female' | 'male' | null };
export type LookAnalyzer = { model: string; analyze(input: LookInput): Promise<LookResult> };

/** Отказ модели или неразборчивый ответ — участнику показываем понятный текст. */
export class LookAiError extends Error {}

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

const SHOT_LABEL = { front: 'анфас', profile: 'профиль', full: 'в полный рост' } as const;
const SEX_LABEL = { female: 'женщина', male: 'мужчина' } as const;

/** Фото уменьшается до 1568 px по длинной стороне — этого хватает модели и экономит токены. */
async function prepare(data: Buffer): Promise<string> {
  const out = await sharp(data).rotate().resize({ width: 1568, height: 1568, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  return out.toString('base64');
}

export function createLookAnalyzer(cfg: { apiKey: string; model: string }): LookAnalyzer | null {
  if (!cfg.apiKey) return null;
  const client = new Anthropic({ apiKey: cfg.apiKey, timeout: 120_000, maxRetries: 1 });
  return {
    model: cfg.model,
    async analyze({ photos, sex }) {
      const content: Anthropic.Beta.BetaContentBlockParam[] = [];
      for (const p of photos) {
        content.push({ type: 'text', text: `Фото: ${SHOT_LABEL[p.shot]}` });
        content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await prepare(p.data) } });
      }
      content.push({ type: 'text', text: `Пол: ${sex ? SEX_LABEL[sex] : 'не указан'}. Сделайте разбор образа.` });
      const res = await client.beta.messages.parse({
        model: cfg.model,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium', format: betaZodOutputFormat(LookResult) },
        system: SYSTEM,
        messages: [{ role: 'user', content }],
      });
      if (res.stop_reason === 'refusal') throw new LookAiError('Сервис ИИ отказался разбирать эти фото. Попробуйте другие фото или пройдите тест цветотипа.');
      if (!res.parsed_output) throw new LookAiError('ИИ вернул неполный ответ. Попробуйте ещё раз.');
      return res.parsed_output;
    },
  };
}
