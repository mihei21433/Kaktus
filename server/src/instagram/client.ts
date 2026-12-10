/**
 * Клиент Instagram API. Только чтение: профиль и подписчики, рилсы и посты, сторис, комментарии.
 * Два способа входа:
 *  - facebook — «единый вход» через Facebook (Facebook Login for Business с конфигурацией, INSTAGRAM_CONFIG_ID).
 *    Так Meta подключает новые приложения с конца 2026 года. Запросы — graph.facebook.com/{ig-user-id}/…
 *  - instagram — «вход через Instagram» (для старых приложений Meta). Запросы — graph.instagram.com/me/…
 * fetch подменяется в автотестах — настоящий Instagram для них не нужен.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export type IgLogin = 'facebook' | 'instagram';
export type IgConfig = {
  appId: string;
  appSecret: string;
  redirectUri: string;
  graphVersion: string;
  /** способ входа; по умолчанию — facebook, если задан configId */
  login?: IgLogin;
  /** ID конфигурации «Входа через Facebook для компаний» */
  configId?: string;
  /** адреса Meta — меняются только на локальном стенде */
  graphBase?: string;
  dialogBase?: string;
};
export type Fetch = typeof fetch;

export const SCOPES = ['instagram_business_basic', 'instagram_business_manage_comments'];
/** Разрешения для конфигурации входа через Facebook (вписываются в кабинете Meta) */
export const FB_SCOPES = ['instagram_basic', 'instagram_manage_comments', 'instagram_manage_insights', 'pages_show_list', 'business_management'];
/** «Никогда не истекает» — ключ системного пользователя Meta */
export const NEVER = new Date('2100-01-01T00:00:00Z');

export type IgMedia = {
  id: string;
  media_type?: string;
  media_product_type?: string;
  permalink?: string;
  timestamp: string;
  like_count?: number;
  comments_count?: number;
};
export type IgComment = { id: string; username?: string; from?: { id?: string; username?: string }; timestamp?: string };
export type IgProfile = { user_id: string; username: string; account_type?: string; followers_count?: number };
export type IgToken = { token: string; expiresIn: number | null; igUserId: string; fbUserId?: string };

export class IgError extends Error {
  constructor(
    message: string,
    public status: number,
    /** ключ доступа больше не действует — нужно подключить заново */
    public tokenInvalid = false,
    public code?: string,
  ) {
    super(message);
  }
}

export class InstagramClient {
  readonly login: IgLogin;
  private graphBase: string;
  private dialogBase: string;

  constructor(
    private cfg: IgConfig,
    private http: Fetch = fetch,
  ) {
    this.login = cfg.login ?? (cfg.configId ? 'facebook' : 'instagram');
    this.graphBase = (cfg.graphBase ?? (this.login === 'facebook' ? 'https://graph.facebook.com' : 'https://graph.instagram.com')).replace(/\/$/, '');
    this.dialogBase = (cfg.dialogBase ?? (this.login === 'facebook' ? 'https://www.facebook.com' : 'https://www.instagram.com')).replace(/\/$/, '');
  }

  /** Подписанный запрос Meta (отключение, удаление данных), проверенный секретом приложения. */
  parseSigned(signed: string) {
    return parseSignedRequest(signed, this.cfg.appSecret);
  }

  get configured() {
    return !!(this.cfg.appId && this.cfg.appSecret && (this.login === 'instagram' || this.cfg.configId));
  }

  /** Ключ входа через Instagram можно продлевать; ключ входа через Facebook — нет (системный не истекает). */
  get canRefresh() {
    return this.login === 'instagram';
  }

  authorizeUrl(state: string) {
    if (this.login === 'facebook') {
      const q = new URLSearchParams({
        client_id: this.cfg.appId,
        redirect_uri: this.cfg.redirectUri,
        response_type: 'code',
        config_id: this.cfg.configId ?? '',
        override_default_response_type: 'true',
        state,
      });
      return `${this.dialogBase}/${this.cfg.graphVersion}/dialog/oauth?${q}`;
    }
    const q = new URLSearchParams({ client_id: this.cfg.appId, redirect_uri: this.cfg.redirectUri, response_type: 'code', scope: SCOPES.join(','), state });
    return `${this.dialogBase}/oauth/authorize?${q}`;
  }

  private async json<T>(res: Response): Promise<T> {
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number; type?: string }; error_message?: string };
    if (!res.ok || body.error) {
      const msg = body.error?.message ?? body.error_message ?? `Instagram ответил ${res.status}`;
      const invalid = res.status === 401 || body.error?.code === 190 || (body.error?.type === 'OAuthException' && body.error?.code !== 10 && body.error?.code !== 100);
      throw new IgError(msg, res.status, invalid);
    }
    return body as T;
  }

  /** Код из возврата после входа → ключ доступа и Instagram-аккаунт. */
  async exchangeCode(code: string): Promise<IgToken> {
    return this.login === 'facebook' ? this.exchangeFacebook(code) : this.exchangeInstagram(code);
  }

  /** Вход через Instagram: короткий ключ (1 час) → долгий (60 дней). */
  private async exchangeInstagram(code: string): Promise<IgToken> {
    const form = new URLSearchParams({ client_id: this.cfg.appId, client_secret: this.cfg.appSecret, grant_type: 'authorization_code', redirect_uri: this.cfg.redirectUri, code });
    const short = await this.json<{ access_token: string; user_id: string | number }>(
      await this.http('https://api.instagram.com/oauth/access_token', { method: 'POST', body: form }),
    );
    const q = new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: this.cfg.appSecret, access_token: short.access_token });
    const long = await this.json<{ access_token: string; expires_in: number }>(await this.http(`${this.graphBase}/access_token?${q}`));
    return { token: long.access_token, expiresIn: long.expires_in, igUserId: String(short.user_id) };
  }

  /**
   * Вход через Facebook: код → ключ. Конфигурация с «ключом системного пользователя» даёт бессрочный ключ;
   * обычный ключ пользователя (если конфигурация такая) меняем на долгий (60 дней).
   * Instagram-аккаунт — из разрешений ключа (debug_token), иначе — через страницы Facebook.
   */
  private async exchangeFacebook(code: string): Promise<IgToken> {
    const v = this.cfg.graphVersion;
    const app = { client_id: this.cfg.appId, client_secret: this.cfg.appSecret };
    let t = await this.json<{ access_token: string; expires_in?: number }>(
      await this.http(`${this.graphBase}/${v}/oauth/access_token?${new URLSearchParams({ ...app, redirect_uri: this.cfg.redirectUri, code })}`),
    );
    if (t.expires_in && t.expires_in < 3 * 86400) {
      t = await this.json(
        await this.http(`${this.graphBase}/${v}/oauth/access_token?${new URLSearchParams({ ...app, grant_type: 'fb_exchange_token', fb_exchange_token: t.access_token })}`),
      );
    }
    const dbg = await this.json<{ data?: { user_id?: string; granular_scopes?: { scope: string; target_ids?: string[] }[] } }>(
      await this.http(
        `${this.graphBase}/${v}/debug_token?${new URLSearchParams({ input_token: t.access_token, access_token: `${this.cfg.appId}|${this.cfg.appSecret}` })}`,
      ),
    );
    let igUserId = dbg.data?.granular_scopes?.find((g) => g.scope === 'instagram_basic')?.target_ids?.[0];
    if (!igUserId) {
      const pages = await this.json<{ data?: { instagram_business_account?: { id: string } }[] }>(
        await this.http(this.url('me/accounts', { fields: 'instagram_business_account' }, t.access_token)),
      );
      igUserId = pages.data?.find((p) => p.instagram_business_account)?.instagram_business_account?.id;
    }
    if (!igUserId) throw new IgError('Не выбран Instagram-аккаунт', 400, false, 'no_instagram');
    return { token: t.access_token, expiresIn: t.expires_in || null, igUserId, fbUserId: dbg.data?.user_id };
  }

  /** Продлить долгий ключ входа через Instagram ещё на 60 дней (можно, если ему больше суток). */
  async refresh(token: string): Promise<{ token: string; expiresIn: number }> {
    const q = new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: token });
    const r = await this.json<{ access_token: string; expires_in: number }>(await this.http(`${this.graphBase}/refresh_access_token?${q}`));
    return { token: r.access_token, expiresIn: r.expires_in };
  }

  private url(path: string, params: Record<string, string>, token: string) {
    const q = new URLSearchParams({ ...params, access_token: token });
    return `${this.graphBase}/${this.cfg.graphVersion}/${path}?${q}`;
  }

  /** Чей Instagram: «me» при входе через Instagram, ID аккаунта — при входе через Facebook. */
  private who(igUserId: string) {
    return this.login === 'facebook' ? igUserId : 'me';
  }

  async me(token: string, igUserId = ''): Promise<IgProfile> {
    const fields = this.login === 'facebook' ? 'id,username,followers_count' : 'user_id,username,account_type,followers_count';
    const r = await this.json<{ user_id?: string | number; id?: string; username: string; account_type?: string; followers_count?: number }>(
      await this.http(this.url(this.who(igUserId), { fields }, token)),
    );
    return { user_id: String(r.user_id ?? r.id), username: r.username, account_type: r.account_type, followers_count: r.followers_count };
  }

  /** Публикации новее since (по страницам, до maxPages). */
  async media(token: string, since: Date, igUserId = '', maxPages = 10): Promise<IgMedia[]> {
    return this.pages<IgMedia>(
      this.url(`${this.who(igUserId)}/media`, { fields: 'id,media_type,media_product_type,permalink,timestamp,like_count,comments_count', limit: '50' }, token),
      maxPages,
      (m) => new Date(m.timestamp) >= since,
    );
  }

  /** Живые сторис (Instagram отдаёт только последние 24 часа). */
  async stories(token: string, igUserId = ''): Promise<IgMedia[]> {
    return this.pages<IgMedia>(this.url(`${this.who(igUserId)}/stories`, { fields: 'id,media_type,media_product_type,permalink,timestamp', limit: '50' }, token), 3);
  }

  /** Просмотры и ответы на сторис. Если Meta не дала разрешение на статистику — пусто, без ошибки. */
  async storyInsights(token: string, storyId: string): Promise<{ views?: number; replies?: number }> {
    try {
      const r = await this.json<{ data?: { name: string; values?: { value: number }[]; total_value?: { value: number } }[] }>(
        await this.http(this.url(`${storyId}/insights`, { metric: 'views,replies' }, token)),
      );
      const val = (n: string) => {
        const m = r.data?.find((x) => x.name === n);
        return m?.total_value?.value ?? m?.values?.[0]?.value;
      };
      return { views: val('views'), replies: val('replies') };
    } catch (e) {
      if (e instanceof IgError && e.tokenInvalid) throw e;
      return {};
    }
  }

  async comments(token: string, mediaId: string, maxPages = 5): Promise<IgComment[]> {
    return this.pages<IgComment>(this.url(`${mediaId}/comments`, { fields: 'id,username,from,timestamp', limit: '50' }, token), maxPages);
  }

  /** Постранично; keep — пока возвращает true (публикации идут от новых к старым). */
  private async pages<T>(first: string, maxPages: number, keep: (x: T) => boolean = () => true): Promise<T[]> {
    const out: T[] = [];
    let url: string | undefined = first;
    for (let i = 0; url && i < maxPages; i++) {
      const page: { data: T[]; paging?: { next?: string } } = await this.json(await this.http(url));
      for (const x of page.data ?? []) {
        if (!keep(x)) return out;
        out.push(x);
      }
      url = page.paging?.next;
    }
    return out;
  }
}

/** Подписанный запрос Meta (отключение приложения, удаление данных): проверка подписи секретом приложения. */
export function parseSignedRequest(signed: string, appSecret: string): { user_id?: string } | null {
  const [sig, payload] = signed.split('.');
  if (!sig || !payload) return null;
  const expected = createHmac('sha256', appSecret).update(payload).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}
