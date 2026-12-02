/**
 * Клиент Instagram API (вход через Instagram, «Instagram API with Instagram Login»).
 * Только чтение: профиль, свои рилсы и посты, комментарии под ними.
 * fetch подменяется в автотестах — настоящий Instagram для них не нужен.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export type IgConfig = { appId: string; appSecret: string; redirectUri: string; graphVersion: string };
export type Fetch = typeof fetch;

export const SCOPES = ['instagram_business_basic', 'instagram_business_manage_comments'];

export type IgMedia = {
  id: string;
  media_type?: string;
  media_product_type?: string;
  permalink: string;
  timestamp: string;
  like_count?: number;
  comments_count?: number;
};
export type IgComment = { id: string; username?: string; from?: { id?: string; username?: string }; timestamp?: string };

export class IgError extends Error {
  constructor(
    message: string,
    public status: number,
    /** ключ доступа больше не действует — нужно подключить заново */
    public tokenInvalid = false,
  ) {
    super(message);
  }
}

export class InstagramClient {
  constructor(
    private cfg: IgConfig,
    private http: Fetch = fetch,
  ) {}

  /** Подписанный запрос Meta (отключение, удаление данных), проверенный секретом приложения. */
  parseSigned(signed: string) {
    return parseSignedRequest(signed, this.cfg.appSecret);
  }

  get configured() {
    return !!(this.cfg.appId && this.cfg.appSecret);
  }

  authorizeUrl(state: string) {
    const q = new URLSearchParams({ client_id: this.cfg.appId, redirect_uri: this.cfg.redirectUri, response_type: 'code', scope: SCOPES.join(','), state });
    return `https://www.instagram.com/oauth/authorize?${q}`;
  }

  private async json<T>(res: Response): Promise<T> {
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number; type?: string }; error_message?: string };
    if (!res.ok || body.error) {
      const msg = body.error?.message ?? body.error_message ?? `Instagram ответил ${res.status}`;
      const invalid = res.status === 401 || body.error?.code === 190 || body.error?.type === 'OAuthException';
      throw new IgError(msg, res.status, invalid);
    }
    return body as T;
  }

  /** Код из возврата после входа → короткий ключ (1 час) → долгий ключ (60 дней). */
  async exchangeCode(code: string): Promise<{ token: string; expiresIn: number; igUserId: string }> {
    const form = new URLSearchParams({ client_id: this.cfg.appId, client_secret: this.cfg.appSecret, grant_type: 'authorization_code', redirect_uri: this.cfg.redirectUri, code });
    const short = await this.json<{ access_token: string; user_id: string | number }>(
      await this.http('https://api.instagram.com/oauth/access_token', { method: 'POST', body: form }),
    );
    const q = new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: this.cfg.appSecret, access_token: short.access_token });
    const long = await this.json<{ access_token: string; expires_in: number }>(await this.http(`https://graph.instagram.com/access_token?${q}`));
    return { token: long.access_token, expiresIn: long.expires_in, igUserId: String(short.user_id) };
  }

  /** Продлить долгий ключ ещё на 60 дней (можно, если ему больше суток). */
  async refresh(token: string): Promise<{ token: string; expiresIn: number }> {
    const q = new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: token });
    const r = await this.json<{ access_token: string; expires_in: number }>(await this.http(`https://graph.instagram.com/refresh_access_token?${q}`));
    return { token: r.access_token, expiresIn: r.expires_in };
  }

  private graph(path: string, params: Record<string, string>, token: string) {
    const q = new URLSearchParams({ ...params, access_token: token });
    return `https://graph.instagram.com/${this.cfg.graphVersion}/${path}?${q}`;
  }

  async me(token: string): Promise<{ user_id: string; username: string; account_type?: string }> {
    const r = await this.json<{ user_id?: string | number; id?: string; username: string; account_type?: string }>(
      await this.http(this.graph('me', { fields: 'user_id,username,account_type' }, token)),
    );
    return { user_id: String(r.user_id ?? r.id), username: r.username, account_type: r.account_type };
  }

  /** Публикации новее since (по страницам, до maxPages). */
  async media(token: string, since: Date, maxPages = 10): Promise<IgMedia[]> {
    const out: IgMedia[] = [];
    let url: string | undefined = this.graph('me/media', { fields: 'id,media_type,media_product_type,permalink,timestamp,like_count,comments_count', limit: '50' }, token);
    for (let i = 0; url && i < maxPages; i++) {
      const page: { data: IgMedia[]; paging?: { next?: string } } = await this.json(await this.http(url));
      for (const m of page.data) {
        if (new Date(m.timestamp) < since) return out;
        out.push(m);
      }
      url = page.paging?.next;
    }
    return out;
  }

  async comments(token: string, mediaId: string, maxPages = 5): Promise<IgComment[]> {
    const out: IgComment[] = [];
    let url: string | undefined = this.graph(`${mediaId}/comments`, { fields: 'id,username,from,timestamp', limit: '50' }, token);
    for (let i = 0; url && i < maxPages; i++) {
      const page: { data: IgComment[]; paging?: { next?: string } } = await this.json(await this.http(url));
      out.push(...page.data);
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
