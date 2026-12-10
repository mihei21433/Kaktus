import path from 'node:path';

const env = process.env;
const isProd = env.NODE_ENV === 'production';

function required(name: string): string {
  const v = env[name];
  if (!v) throw new Error(`Не задана переменная окружения ${name}`);
  return v;
}

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig(overrides: Partial<Record<string, string>> = {}) {
  const get = (k: string) => overrides[k] ?? env[k];
  const prod = (overrides.NODE_ENV ?? env.NODE_ENV) === 'production';
  const jwtSecret = get('JWT_SECRET') ?? (prod ? required('JWT_SECRET') : 'dev-secret-не-использовать-на-сервере-0123456789');
  if (prod && jwtSecret.length < 32) throw new Error('JWT_SECRET должен быть не короче 32 символов');
  const devCodes = get('DEV_RETURN_CODES') ?? (prod ? 'false' : 'true');
  if (prod && devCodes === 'true') throw new Error('DEV_RETURN_CODES нельзя включать в production');

  return {
    isProd: prod,
    port: Number(get('PORT') ?? 3000),
    host: get('HOST') ?? '0.0.0.0',
    databaseUrl: get('DATABASE_URL'),
    dataDir: get('DATA_DIR') ?? path.resolve('data'),
    /** Голосовые заявления и другие файлы участников */
    /** Технический предел одного голосового файла (защита диска от забытой записи), МБ */
    voiceMaxBytes: Number(get('VOICE_MAX_MB') ?? 300) * 1024 * 1024,
    uploadDir: get('UPLOAD_DIR') ?? path.join(get('DATA_DIR') ?? path.resolve('data'), 'uploads'),
    jwtSecret,
    accessTtlSec: 15 * 60,
    refreshTtlDays: 60,
    otpTtlMin: 10,
    otpMaxAttempts: 5,
    /** Вернуть код входа в ответе API — только для локального теста без SMS. */
    devReturnCodes: devCodes === 'true',
    /** Адрес веб-версии: ссылки-приглашения и QR-коды ведут сюда */
    appUrl: (get('APP_URL') ?? 'https://app.vectorfamily.kz').replace(/\/$/, ''),
    /**
     * Instagram (Meta). Вход через Facebook (единый вход): INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET и INSTAGRAM_CONFIG_ID.
     * Без них «Подключить Instagram» не показывается, «Блог» работает по ссылкам.
     */
    instagram: {
      login: (get('INSTAGRAM_LOGIN') as 'facebook' | 'instagram' | undefined) || undefined,
      configId: get('INSTAGRAM_CONFIG_ID') ?? '',
      graphBase: get('INSTAGRAM_GRAPH_BASE') || undefined,
      dialogBase: get('INSTAGRAM_DIALOG_BASE') || undefined,
      appId: get('INSTAGRAM_APP_ID') ?? '',
      appSecret: get('INSTAGRAM_APP_SECRET') ?? '',
      redirectUri: get('INSTAGRAM_REDIRECT_URI') ?? 'https://api.vectorfamily.kz/v1/instagram/callback',
      graphVersion: get('INSTAGRAM_GRAPH_VERSION') ?? 'v25.0',
    },
    sms: {
      provider: (get('SMS_PROVIDER') ?? 'console') as 'console' | 'mobizon',
      mobizonApiKey: get('MOBIZON_API_KEY'),
      mobizonApiUrl: get('MOBIZON_API_URL') ?? 'https://api.mobizon.kz',
      sender: get('SMS_SENDER'),
    },
    email: {
      provider: (get('EMAIL_PROVIDER') ?? 'console') as 'console' | 'smtp',
      smtpUrl: get('SMTP_URL'),
      from: get('EMAIL_FROM') ?? 'Кактус <no-reply@kaktus.kz>',
    },
    push: { enabled: (get('PUSH_ENABLED') ?? 'false') === 'true' },
    /** ИИ-разбор Make Over (Anthropic): без ключа кнопка «Разобрать» отвечает «не настроено» */
    anthropic: { apiKey: get('ANTHROPIC_API_KEY') ?? '', model: get('MAKEOVER_AI_MODEL') ?? 'claude-opus-5-5' },
    gemini: { apiKey: get('GEMINI_API_KEY') ?? '', model: get('MAKEOVER_IMAGE_MODEL') ?? 'gemini-2.5-flash-image' },
    /** OpenAI для Make Over (ИИ-разбор и примерка). Если ключ задан — используется вместо Anthropic и Gemini. */
    openai: {
      apiKey: get('OPENAI_API_KEY') ?? '',
      textModel: get('OPENAI_TEXT_MODEL') ?? '',
      imageModel: get('OPENAI_IMAGE_MODEL') ?? '',
      baseUrl: get('OPENAI_BASE_URL') ?? 'https://api.openai.com/v1',
    },
  };
}

export { isProd };
