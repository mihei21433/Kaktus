/** «Блог»: подключение Instagram (подставной), публикации, поддержка команды, таблица тренера, удаление данных. */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { createHmac } from 'node:crypto';

import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Db, migrate, openDb } from '../src/db/index.js';
import { runInstagramSync } from '../src/instagram/sync.js';
import { InstagramClient } from '../src/instagram/client.js';

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;

// Подставной Instagram: код входа → ключ, ключ → аккаунт, публикации и комментарии
const DAY = 864e5;
const ago = (d: number) => new Date(Date.now() - d * DAY).toISOString();
// свежие публикации — минуты назад, чтобы «эта неделя» не ломалась в ночь на понедельник
const accounts: Record<string, { id: string; username: string }> = {
  anna: { id: '1001', username: 'anna.ivanova' },
  boris: { id: '1002', username: 'Boris_Petrov' },
  vera: { id: '1003', username: 'vera.s' },
};
const mediaOf: Record<string, unknown[]> = {
  anna: [
    { id: '9001', media_type: 'VIDEO', media_product_type: 'REELS', permalink: 'https://www.instagram.com/reel/A1/', timestamp: ago(1 / 1440), like_count: 50, comments_count: 3 },
    { id: '9002', media_type: 'IMAGE', media_product_type: 'STORY', permalink: 'https://www.instagram.com/stories/x/', timestamp: ago(2 / 1440) },
    { id: '9003', media_type: 'CAROUSEL_ALBUM', media_product_type: 'FEED', permalink: 'https://www.instagram.com/p/A3/', timestamp: ago(3 / 1440), like_count: 20, comments_count: 1 },
    { id: '9004', media_type: 'VIDEO', media_product_type: 'REELS', permalink: 'https://www.instagram.com/reel/A4/', timestamp: ago(4 / 1440), like_count: 10, comments_count: 0 },
    { id: '9005', media_type: 'VIDEO', media_product_type: 'REELS', permalink: 'https://www.instagram.com/reel/OLD/', timestamp: ago(200) },
  ],
  boris: [{ id: '9101', media_type: 'VIDEO', media_product_type: 'REELS', permalink: 'https://www.instagram.com/reel/B1/', timestamp: ago(5 / 1440), like_count: 5, comments_count: 0 }],
  vera: [],
};
const commentsOf: Record<string, unknown[]> = {
  '9001': [{ id: 'c1', username: 'boris_petrov' }, { id: 'c2', username: 'stranger' }, { id: 'c3', from: { username: 'BORIS_PETROV' } }],
  '9003': [{ id: 'c4', username: 'vera.s' }],
};
const calls: string[] = [];
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
async function fakeInstagram(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  calls.push(url.pathname);
  if (url.pathname === '/oauth/access_token') {
    const code = new URLSearchParams(String(init?.body)).get('code')!;
    const who = code.replace('code-', '');
    return json({ access_token: `short-${who}`, user_id: accounts[who].id });
  }
  if (url.pathname === '/access_token') return json({ access_token: url.searchParams.get('access_token')!.replace('short-', 'long-'), expires_in: 5184000 });
  const token = url.searchParams.get('access_token') ?? '';
  const who = token.replace('long-', '');
  if (!accounts[who]) return json({ error: { message: 'Invalid OAuth access token', type: 'OAuthException', code: 190 } }, 400);
  if (url.pathname.endsWith('/me')) return json({ user_id: accounts[who].id, username: accounts[who].username, account_type: 'MEDIA_CREATOR', followers_count: 500 });
  if (url.pathname.endsWith('/me/media')) return json({ data: mediaOf[who] });
  if (url.pathname.endsWith('/me/stories'))
    return json({ data: who === 'anna' ? [{ id: '9501', media_type: 'IMAGE', media_product_type: 'STORY', permalink: 'https://www.instagram.com/stories/anna.ivanova/9501/', timestamp: ago(1 / 1440) }] : [] });
  if (url.pathname.endsWith('/9501/insights')) return json({ data: [{ name: 'views', values: [{ value: 120 }] }, { name: 'replies', values: [{ value: 2 }] }] });
  const m = url.pathname.match(/\/(\d+)\/comments$/);
  if (m) return json({ data: commentsOf[m[1]] ?? [] });
  return json({ error: { message: 'not found' } }, 404);
}
const cfg = loadConfig({ NODE_ENV: 'test', DEV_RETURN_CODES: 'true', INSTAGRAM_APP_ID: 'app1', INSTAGRAM_APP_SECRET: 'secret-of-app' });

before(async () => {
  const url = process.env.TEST_DATABASE_URL;
  db = await openDb({ url });
  if (url) await db.query('drop schema public cascade; create schema public');
  await migrate(db);
  app = await buildApp(db, cfg, {
    igFetch: fakeInstagram,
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
  let json: J = {};
  try {
    json = res.json();
  } catch {}
  return { status: res.statusCode, body: json };
}
async function login(target: string) {
  const r = await call('POST', '/v1/auth/request-code', undefined, { channel: 'sms', target });
  return (await call('POST', '/v1/auth/verify', undefined, { channel: 'sms', target, code: r.body.devCode })).body as { accessToken: string; userId: string };
}
async function connect(token: string, who: string) {
  const r = await call('POST', '/v1/me/instagram/connect', token, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const url = new URL(r.body.url);
  assert.equal(url.host, 'www.instagram.com');
  assert.equal(url.searchParams.get('scope'), 'instagram_business_basic,instagram_business_manage_comments');
  const res = await app.inject({ method: 'GET', url: `/v1/instagram/callback?code=code-${who}&state=${url.searchParams.get('state')}` });
  return res.headers.location as string;
}

describe('Блог', () => {
  let trainer: { accessToken: string; userId: string };
  const p: Record<string, { accessToken: string; userId: string }> = {};
  let streamId: string;

  it('подготовка: поток с «Блогом» и трое участников', async () => {
    trainer = await login('+77180000000');
    await db.query(`update users set is_moderator = true, platform_role = 'trainer' where id = $1`, [trainer.userId]);
    const s = (await call('POST', '/v1/mod/streams', trainer.accessToken, { name: 'Блогеры', requireApproval: false })).body;
    streamId = s.id;
    // поток начался месяц назад — иначе сразу после полуночи свежие публикации «до начала потока»
    await db.query(`update streams set start_date = current_date - 30 where id = $1`, [streamId]);
    const names: Record<string, string> = { anna: 'Анна Иванова', boris: 'Борис Петров', vera: 'Вера Смирнова' };
    let i = 1;
    for (const who of ['anna', 'boris', 'vera']) {
      p[who] = await login(`+7718000000${i++}`);
      await call('POST', '/v1/me/consent', p[who].accessToken, { version: 'v1' });
      await call('POST', '/v1/me/join', p[who].accessToken, { code: s.code });
      await db.query('update users set name = $2 where id = $1', [p[who].userId, names[who]]);
    }
    // раздел выключен — нельзя
    assert.equal((await call('GET', '/v1/me/blog', p.anna.accessToken)).status, 403);
    assert.equal((await call('PATCH', `/v1/mod/streams/${streamId}`, trainer.accessToken, { modules: { blog: true } })).status, 200);
  });

  it('подключение через вход в Instagram; ключ хранится зашифрованным', async () => {
    assert.equal(await connect(p.anna.accessToken, 'anna'), 'kaktus://blog?ig=ok');
    assert.equal(await connect(p.boris.accessToken, 'boris'), 'kaktus://blog?ig=ok');
    assert.equal(await connect(p.vera.accessToken, 'vera'), 'kaktus://blog?ig=ok');
    const [a] = await db.query<{ token_enc: string; username: string }>('select token_enc, username from instagram_accounts where user_id = $1', [p.anna.userId]);
    assert.equal(a.username, 'anna.ivanova');
    assert.ok(!a.token_enc.includes('long-anna'));
    const st = await call('GET', '/v1/me/instagram', p.anna.accessToken);
    assert.equal(st.body.connected, true);
    // чужая подпись возврата — ошибка
    const bad = await app.inject({ method: 'GET', url: '/v1/instagram/callback?code=code-anna&state=подделка' });
    assert.match(String(bad.headers.location), /ig=error/);
    // тот же Instagram у другого человека — нельзя
    const r = await call('POST', '/v1/me/instagram/connect', trainer.accessToken, {});
    assert.equal(r.status, 409); // тренер не в потоке
  });

  it('синхронизация: рилсы и посты (без старых), сторис с просмотрами, подписчики, комментарии команды', async () => {
    await db.query('update instagram_accounts set last_sync_at = null');
    const ig = new InstagramClient(cfg.instagram, fakeInstagram);
    assert.equal(await runInstagramSync(db, ig, cfg.jwtSecret), 3);
    const blog = await call('GET', '/v1/me/blog?period=week', p.anna.accessToken);
    assert.equal(blog.status, 200, JSON.stringify(blog.body));
    assert.deepEqual(blog.body.counts, { reels: 2, posts: 1, stories: 1 });
    assert.equal(blog.body.followers.count, 500);
    const story = blog.body.media.find((m: J) => m.id === '9501');
    assert.deepEqual([story.kind, story.views, story.replies, story.notSupported], ['story', 120, 2, []]);
    // сторис в поддержке не считаются: у Анны 3 публикации без сторис
    assert.equal(blog.body.teamSize, 2);
    const reel = blog.body.media.find((m: J) => m.id === '9001');
    assert.equal(reel.permalink, 'https://www.instagram.com/reel/A1/');
    assert.deepEqual(reel.commented, ['Борис П.']); // ник сопоставлен без учёта регистра, посторонний не считается
    assert.deepEqual(reel.notSupported, ['Вера С.']);
    const post = blog.body.media.find((m: J) => m.id === '9003');
    assert.deepEqual(post.commented, ['Вера С.']);
    // повторная синхронизация не задваивает
    await db.query('update instagram_accounts set last_sync_at = null');
    await runInstagramSync(db, ig, cfg.jwtSecret);
    const [{ n }] = await db.query<{ n: number }>(`select count(*)::int as n from ig_support where kind = 'comment'`);
    assert.equal(n, 2);
  });

  it('лайк коллеге отмечается; свою публикацию отметить нельзя; лента показывает мою поддержку', async () => {
    assert.equal((await call('PUT', '/v1/me/blog/media/9001/like', p.boris.accessToken, { done: true })).status, 200);
    assert.equal((await call('PUT', '/v1/me/blog/media/9101/like', p.boris.accessToken, { done: true })).body.error, 'own_media');
    const reel = (await call('GET', '/v1/me/blog', p.anna.accessToken)).body.media.find((m: J) => m.id === '9001');
    assert.deepEqual(reel.liked, ['Борис П.']);
    const feed = (await call('GET', '/v1/me/blog/feed', p.boris.accessToken)).body;
    const it9001 = feed.items.find((x: J) => x.id === '9001');
    assert.equal(it9001.author.name, 'Анна И.');
    assert.equal(it9001.myComment, true);
    assert.equal(it9001.myLike, true);
    assert.ok(!feed.items.some((x: J) => x.id === '9101')); // своих в ленте нет
    assert.deepEqual(feed.week, { supported: 1, total: 3 });
  });

  it('таблица тренера и публикации участника', async () => {
    const t = (await call('GET', `/v1/mod/streams/${streamId}/blog?period=stream`, trainer.accessToken)).body;
    assert.equal(t.connected, 3);
    const row = (n: string) => t.members.find((m: J) => m.name === n);
    assert.deepEqual([row('Анна И.').reels, row('Анна И.').posts], [2, 1]);
    assert.deepEqual([row('Борис П.').commentsGiven, row('Борис П.').likesGiven, row('Борис П.').teamMedia], [1, 1, 3]);
    assert.equal(row('Вера С.').commentsGiven, 1);
    assert.deepEqual(t.totals.reels, 3);
    const mid = row('Анна И.').membershipId;
    const m = (await call('GET', `/v1/mod/members/${mid}/blog`, trainer.accessToken)).body;
    assert.equal(m.instagram, 'anna.ivanova');
    assert.equal(m.media.length, 4); // 2 рилса, пост и сторис
    assert.equal(row('Анна И.').stories, 1);
    assert.equal(row('Анна И.').followers, 500);
    // участник чужие таблицы не видит
    assert.equal((await call('GET', `/v1/mod/streams/${streamId}/blog`, p.anna.accessToken)).status, 403);
  });

  it('без Meta: своя публикация по ссылке, отметки коллег, удаление', async () => {
    const add = (who: string, body: unknown) => call('POST', '/v1/me/blog/media', p[who].accessToken, body);
    assert.equal((await add('vera', { url: 'https://example.com/reel/ABCDE' })).body.error, 'bad_link');
    assert.equal((await add('vera', { url: 'https://www.instagram.com/vera.s/' })).body.error, 'bad_link');
    assert.equal((await add('vera', { url: 'https://www.instagram.com/reel/AbC12' , date: '2001-01-01' })).body.error, 'bad_date');
    const r = await add('vera', { url: 'instagram.com/vera.s/reel/DQx_Y-9kL1z/?igsh=abc' });
    assert.equal(r.status, 200);
    assert.equal(r.body.kind, 'reel');
    assert.equal(r.body.permalink, 'https://www.instagram.com/reel/DQx_Y-9kL1z/');
    const post = await add('vera', { url: 'https://www.instagram.com/p/CzPOST123/?img_index=1', kind: 'post' });
    assert.equal(post.body.kind, 'post');
    // повтор — своим и чужим
    assert.equal((await add('vera', { url: 'https://instagram.com/reel/DQx_Y-9kL1z' })).status, 409);
    assert.equal((await add('anna', { url: 'https://instagram.com/reel/DQx_Y-9kL1z' })).body.message, 'Эту публикацию уже добавил другой участник');
    // коллеги отмечают лайк и комментарий
    const id = r.body.id;
    assert.equal((await call('PUT', `/v1/me/blog/media/${id}/comment`, p.anna.accessToken, { done: true })).status, 200);
    assert.equal((await call('PUT', `/v1/me/blog/media/${id}/like`, p.anna.accessToken, { done: true })).status, 200);
    assert.equal((await call('PUT', `/v1/me/blog/media/${id}/like`, p.vera.accessToken, { done: true })).body.error, 'own_media');
    const mine = (await call('GET', '/v1/me/blog', p.vera.accessToken)).body;
    const m = mine.media.find((x: J) => x.id === id);
    assert.equal(m.manual, true);
    assert.deepEqual([m.commented, m.liked], [['Анна И.'], ['Анна И.']]);
    assert.ok(mine.counts.reels >= 1 && mine.counts.posts >= 1);
    const feed = (await call('GET', '/v1/me/blog/feed', p.anna.accessToken)).body;
    const f = feed.items.find((x: J) => x.id === id);
    assert.deepEqual([f.myLike, f.myComment], [true, true]);
    // снять комментарий
    await call('PUT', `/v1/me/blog/media/${id}/comment`, p.anna.accessToken, { done: false });
    assert.equal((await call('GET', '/v1/me/blog/feed', p.anna.accessToken)).body.items.find((x: J) => x.id === id).myComment, false);
    // таблица тренера видит активных
    const t = (await call('GET', `/v1/mod/streams/${streamId}/blog?period=week`, trainer.accessToken)).body;
    assert.ok(t.active >= 1);
    // удалить может только автор
    assert.equal((await call('DELETE', `/v1/me/blog/media/${id}`, p.anna.accessToken)).status, 404);
    assert.equal((await call('DELETE', `/v1/me/blog/media/${id}`, p.vera.accessToken)).status, 200);
    assert.equal((await call('DELETE', `/v1/me/blog/media/${post.body.id}`, p.vera.accessToken)).status, 200);
    // сторис по ссылке: вид не меняется на рилс
    const st = await add('vera', { url: 'https://www.instagram.com/stories/vera.s/3512345678901234567?utm_source=ig_story_item_share', kind: 'reel' });
    assert.equal(st.status, 200, JSON.stringify(st.body));
    assert.deepEqual([st.body.kind, st.body.permalink], ['story', 'https://www.instagram.com/stories/vera.s/3512345678901234567/']);
    assert.ok(!(await call('GET', '/v1/me/blog/feed', p.anna.accessToken)).body.items.some((x: J) => x.id === st.body.id)); // сторис не в ленте поддержки
    assert.equal((await call('DELETE', `/v1/me/blog/media/${st.body.id}`, p.vera.accessToken)).status, 200);
  });

  it('Meta: удаление данных по подписанному запросу и отключение', async () => {
    const payload = Buffer.from(JSON.stringify({ user_id: '1003', algorithm: 'HMAC-SHA256' })).toString('base64url');
    const sig = createHmac('sha256', 'secret-of-app').update(payload).digest('base64url');
    const bad = await app.inject({ method: 'POST', url: '/v1/instagram/data-deletion', payload: { signed_request: `xxx.${payload}` } });
    assert.equal(bad.statusCode, 400);
    const r = await app.inject({ method: 'POST', url: '/v1/instagram/data-deletion', payload: { signed_request: `${sig}.${payload}` } });
    assert.equal(r.statusCode, 200);
    assert.match(r.json().url, /data-deletion\/status\?code=/);
    assert.equal((await call('GET', '/v1/me/instagram', p.vera.accessToken)).body.connected, false);
    // отключение из приложения удаляет публикации
    assert.equal((await call('POST', '/v1/me/instagram/disconnect', p.anna.accessToken)).status, 200);
    const [{ n }] = await db.query<{ n: number }>('select count(*)::int as n from ig_media where user_id = $1', [p.anna.userId]);
    assert.equal(n, 0);
  });
});
