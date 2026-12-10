/** «Блог»: подключение Instagram через «единый вход» Facebook (подставной Meta), сторис, подписчики, удаление данных. */
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Db, migrate, openDb } from '../src/db/index.js';
import { InstagramClient } from '../src/instagram/client.js';
import { runInstagramSync } from '../src/instagram/sync.js';

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;

const ago = (min: number) => new Date(Date.now() - min * 60e3).toISOString();
// who → Instagram-аккаунт; gleb находится через страницы Facebook, nobody не выбрал Instagram
const ig: Record<string, { id: string; username: string; followers: number }> = {
  lena: { id: '17841400000000001', username: 'lena.fit', followers: 100 },
  gleb: { id: '17841400000000002', username: 'gleb_run', followers: 40 },
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
async function fakeMeta(input: string | URL | Request): Promise<Response> {
  const url = new URL(String(input));
  const path = url.pathname.replace(/^\/v25\.0/, '');
  const qp = url.searchParams;
  if (url.host !== 'graph.facebook.com') return json({ error: { message: 'wrong host' } }, 500);
  if (path === '/oauth/access_token') {
    assert.equal(qp.get('client_secret'), 'fb-secret');
    return json({ access_token: `suat-${qp.get('code')!.replace('fb-', '')}`, token_type: 'bearer' });
  }
  if (path === '/debug_token') {
    assert.equal(qp.get('access_token'), 'fbapp|fb-secret');
    const who = qp.get('input_token')!.replace('suat-', '');
    const scopes = who === 'lena' ? [{ scope: 'instagram_basic', target_ids: [ig.lena.id] }] : [{ scope: 'pages_show_list', target_ids: ['555'] }];
    return json({ data: { user_id: `fb-${who}`, granular_scopes: scopes } });
  }
  const who = (qp.get('access_token') ?? '').replace('suat-', '');
  if (!['lena', 'gleb', 'nobody'].includes(who)) return json({ error: { message: 'Invalid OAuth access token', type: 'OAuthException', code: 190 } }, 400);
  if (path === '/me/accounts') return json({ data: who === 'gleb' ? [{ id: '555' }, { id: '556', instagram_business_account: { id: ig.gleb.id } }] : [] });
  const acc = Object.values(ig).find((a) => path.startsWith(`/${a.id}`));
  if (acc && path === `/${acc.id}`) return json({ id: acc.id, username: acc.username, followers_count: acc.followers });
  if (acc && path === `/${acc.id}/media`)
    return json({
      data:
        acc === ig.lena
          ? [{ id: 'L1', media_type: 'VIDEO', media_product_type: 'REELS', permalink: 'https://www.instagram.com/reel/L1/', timestamp: ago(5), like_count: 7, comments_count: 1 }]
          : [],
    });
  if (acc && path === `/${acc.id}/stories`) return json({ data: acc === ig.lena ? [{ id: 'S1', media_type: 'IMAGE', media_product_type: 'STORY', timestamp: ago(30) }] : [] });
  // статистика сторис без разрешения — ошибка прав, не ломает синхронизацию
  if (path === '/S1/insights') return json({ error: { message: '(#10) Application does not have permission', type: 'OAuthException', code: 10 } }, 400);
  if (path === '/L1/comments') return json({ data: [{ id: 'c1', username: 'GLEB_RUN' }] });
  return json({ error: { message: `not found ${path}` } }, 404);
}
const cfg = loadConfig({ NODE_ENV: 'test', DEV_RETURN_CODES: 'true', INSTAGRAM_APP_ID: 'fbapp', INSTAGRAM_APP_SECRET: 'fb-secret', INSTAGRAM_CONFIG_ID: 'cfg123' });

before(async () => {
  const url = process.env.TEST_DATABASE_URL;
  db = await openDb({ url });
  if (url) await db.query('drop schema public cascade; create schema public');
  await migrate(db);
  app = await buildApp(db, cfg, {
    igFetch: fakeMeta,
    logger: false,
    messenger: { sendSms: async () => {}, sendEmail: async () => {} },
    push: { notifyUser: async () => {} },
  });
});
after(async () => {
  await app.close();
  await db.close();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
async function call(method: string, url: string, token?: string, body?: unknown) {
  const res = await app.inject({ method: method as 'GET', url, headers: token ? { authorization: `Bearer ${token}` } : {}, payload: body as string });
  let j: J = {};
  try {
    j = res.json();
  } catch {}
  return { status: res.statusCode, body: j };
}
async function login(target: string) {
  const r = await call('POST', '/v1/auth/request-code', undefined, { channel: 'sms', target });
  return (await call('POST', '/v1/auth/verify', undefined, { channel: 'sms', target, code: r.body.devCode })).body as { accessToken: string; userId: string };
}
async function connect(token: string, who: string) {
  const r = await call('POST', '/v1/me/instagram/connect', token, { return: 'web' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const url = new URL(r.body.url);
  assert.equal(`${url.host}${url.pathname}`, 'www.facebook.com/v25.0/dialog/oauth');
  assert.equal(url.searchParams.get('config_id'), 'cfg123');
  const res = await app.inject({ method: 'GET', url: `/v1/instagram/callback?code=fb-${who}&state=${url.searchParams.get('state')}` });
  return String(res.headers.location);
}

describe('Блог: вход через Facebook', () => {
  const p: Record<string, { accessToken: string; userId: string }> = {};
  let trainer: { accessToken: string; userId: string };
  let streamId: string;

  it('подготовка', async () => {
    trainer = await login('+77190000000');
    await db.query(`update users set is_moderator = true, platform_role = 'trainer' where id = $1`, [trainer.userId]);
    const s = (await call('POST', '/v1/mod/streams', trainer.accessToken, { name: 'Блог FB', requireApproval: false })).body;
    streamId = s.id;
    await db.query(`update streams set start_date = current_date - 30 where id = $1`, [streamId]);
    await call('PATCH', `/v1/mod/streams/${streamId}`, trainer.accessToken, { modules: { blog: true } });
    let i = 1;
    for (const [who, name] of [['lena', 'Лена Ким'], ['gleb', 'Глеб Ли'], ['nobody', 'Нина Б']]) {
      p[who] = await login(`+7719000000${i++}`);
      await call('POST', '/v1/me/consent', p[who].accessToken, { version: 'v1' });
      await call('POST', '/v1/me/join', p[who].accessToken, { code: s.code });
      await db.query('update users set name = $2 where id = $1', [p[who].userId, name]);
    }
    const st = (await call('GET', '/v1/me/instagram', p.lena.accessToken)).body;
    assert.deepEqual([st.configured, st.login], [true, 'facebook']);
  });

  it('подключение: аккаунт из разрешений ключа или через страницы; бессрочный ключ; без Instagram — понятная ошибка', async () => {
    assert.equal(await connect(p.lena.accessToken, 'lena'), 'https://app.vectorfamily.kz/blog?ig=ok');
    assert.equal(await connect(p.gleb.accessToken, 'gleb'), 'https://app.vectorfamily.kz/blog?ig=ok');
    assert.equal(await connect(p.nobody.accessToken, 'nobody'), 'https://app.vectorfamily.kz/blog?ig=error&reason=noig');
    const [a] = await db.query<{ ig_user_id: string; fb_user_id: string; login: string; followers_count: number; y: number }>(
      'select ig_user_id, fb_user_id, login, followers_count, extract(year from token_expires_at)::int as y from instagram_accounts where user_id = $1',
      [p.lena.userId],
    );
    assert.deepEqual([a.ig_user_id, a.fb_user_id, a.login, a.followers_count, a.y], [ig.lena.id, 'fb-lena', 'facebook', 100, 2100]);
    const [g] = await db.query<{ ig_user_id: string }>('select ig_user_id from instagram_accounts where user_id = $1', [p.gleb.userId]);
    assert.equal(g.ig_user_id, ig.gleb.id);
  });

  it('синхронизация: рилс, сторис (без статистики), подписчики и рост, комментарий коллеги', async () => {
    // три дня назад было 90 подписчиков
    await db.query(`insert into ig_followers (user_id, day, followers) values ($1, current_date - 3, 90)`, [p.lena.userId]);
    await db.query('update instagram_accounts set last_sync_at = null');
    assert.equal(await runInstagramSync(db, new InstagramClient(cfg.instagram, fakeMeta), cfg.jwtSecret), 2);
    const [{ last_error }] = await db.query<{ last_error: string | null }>('select last_error from instagram_accounts where user_id = $1', [p.lena.userId]);
    assert.equal(last_error, null);
    const b = (await call('GET', '/v1/me/blog?period=stream', p.lena.accessToken)).body;
    assert.deepEqual(b.counts, { reels: 1, posts: 0, stories: 1 });
    assert.equal(b.followers.count, 100);
    assert.equal(b.followers.delta, 10);
    assert.ok(b.followers.history.length >= 2);
    const story = b.media.find((m: J) => m.kind === 'story');
    assert.equal(story.permalink, 'https://www.instagram.com/stories/lena.fit/S1/');
    assert.equal(story.views, null);
    assert.deepEqual(b.media.find((m: J) => m.id === 'L1').commented, ['Глеб Л.']);
    const t = (await call('GET', `/v1/mod/streams/${streamId}/blog?period=stream`, trainer.accessToken)).body;
    const lena = t.members.find((m: J) => m.name === 'Лена К.');
    assert.deepEqual([lena.stories, lena.followers, lena.followersDelta, lena.instagram], [1, 100, 10, 'lena.fit']);
    assert.equal(t.totals.stories, 1);
  });

  it('Meta: удаление данных по ID в Facebook', async () => {
    const payload = Buffer.from(JSON.stringify({ user_id: 'fb-lena', algorithm: 'HMAC-SHA256' })).toString('base64url');
    const sig = createHmac('sha256', 'fb-secret').update(payload).digest('base64url');
    const r = await app.inject({ method: 'POST', url: '/v1/instagram/data-deletion', payload: { signed_request: `${sig}.${payload}` } });
    assert.equal(r.statusCode, 200);
    assert.equal((await call('GET', '/v1/me/instagram', p.lena.accessToken)).body.connected, false);
    const [{ n }] = await db.query<{ n: number }>('select (select count(*) from ig_media where user_id = $1) + (select count(*) from ig_followers where user_id = $1) as n', [
      p.lena.userId,
    ]);
    assert.equal(Number(n), 0);
  });
});
