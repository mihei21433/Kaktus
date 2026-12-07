/** «Мой поток»: команда глазами участника. Обратная связь команды на утреннее заявление. */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Db, migrate, openDb } from '../src/db/index.js';
import { todayIn } from '../src/lib/time.js';

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
const pushes: { userId: string; title: string; data: unknown }[] = [];
const today = todayIn('Asia/Almaty');

before(async () => {
  const url = process.env.TEST_DATABASE_URL;
  db = await openDb({ url });
  if (url) await db.query('drop schema public cascade; create schema public');
  await migrate(db);
  app = await buildApp(db, loadConfig({ NODE_ENV: 'test', DEV_RETURN_CODES: 'true' }), {
    logger: false,
    messenger: { sendSms: async () => {}, sendEmail: async () => {} },
    push: { notifyUser: async (userId: string, title: string, _body: string, data?: unknown) => void pushes.push({ userId, title, data }) },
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

describe('Команда потока и ответ на заявление', () => {
  let trainer: { accessToken: string; userId: string };
  let helper: { accessToken: string; userId: string };
  let anna: { accessToken: string; userId: string };
  let outsider: { accessToken: string; userId: string };
  let streamId: string;
  let memberId: string;

  it('участник видит всю команду с ролями, телефон — только у владельца потока', async () => {
    trainer = await login('+77061000000');
    await db.query(`update users set is_moderator = true, platform_role = 'trainer', name = 'Марина', contact_phone = '+77061000000' where id = $1`, [trainer.userId]);
    const s = await call('POST', '/v1/mod/streams', trainer.accessToken, { name: 'Поток', requireApproval: false });
    streamId = s.body.id;
    await call('POST', `/v1/mod/streams/${streamId}/team`, trainer.accessToken, { contact: '+77061000001', name: 'Ольга' });
    helper = await login('+77061000001');
    await db.query(`update users set contact_phone = '+77061000001' where id = $1`, [helper.userId]);

    anna = await login('+77061000009');
    await call('POST', '/v1/me/consent', anna.accessToken, { version: 'v1' });
    assert.equal((await call('POST', '/v1/me/join', anna.accessToken, { code: s.body.code })).status, 200);
    memberId = (await call('GET', `/v1/mod/streams/${streamId}/members`, trainer.accessToken)).body[0].id;

    const t = await call('GET', '/v1/me/team', anna.accessToken);
    assert.equal(t.status, 200, JSON.stringify(t.body));
    assert.deepEqual(
      t.body.members.map((m: J) => [m.name, m.role, m.main]),
      [
        ['Марина', 'Тренер', true],
        ['Ольга', 'Модератор', false],
      ],
    );
    assert.equal(t.body.members[0].phone, '+77061000000');
    assert.equal(t.body.members[1].phone, null);

    outsider = await login('+77061000008');
    assert.equal((await call('GET', '/v1/me/team', outsider.accessToken)).status, 409);
  });

  it('модератор ставит реакцию и отвечает — участник видит и получает пуш без текста', async () => {
    assert.equal((await call('PUT', `/v1/mod/members/${memberId}/statements/${today}/feedback`, helper.accessToken, { reaction: '👍', reply: null })).status, 404);
    await call('PUT', `/v1/me/statements/${today}`, anna.accessToken, { text: 'Сегодня бегу 5 км' });

    pushes.length = 0;
    const r = await call('PUT', `/v1/mod/members/${memberId}/statements/${today}/feedback`, helper.accessToken, { reaction: '👍', reply: null });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.feedback.reaction, '👍');
    assert.equal(r.body.feedback.by, 'Ольга');
    assert.equal(pushes.length, 1);
    assert.equal(pushes[0].userId, anna.userId);
    assert.deepEqual(pushes[0].data, { type: 'statement_feedback', date: today });

    const reply = 'Отлично, держим темп!';
    await call('PUT', `/v1/mod/members/${memberId}/statements/${today}/feedback`, helper.accessToken, { reaction: '👍', reply });
    assert.equal(pushes.length, 2);
    assert.ok(!JSON.stringify(pushes).includes('темп'), 'текст ответа не уходит в пуш');

    // повтор того же — без нового пуша
    await call('PUT', `/v1/mod/members/${memberId}/statements/${today}/feedback`, helper.accessToken, { reaction: '👍', reply });
    assert.equal(pushes.length, 2);

    const st = await call('GET', '/v1/me/state', anna.accessToken);
    assert.deepEqual(
      { ...st.body.statements[today].feedback, at: undefined },
      { reaction: '👍', reply, by: 'Ольга', at: undefined },
    );
    const dossier = await call('GET', `/v1/mod/members/${memberId}`, trainer.accessToken);
    const day = dossier.body.days.find((d: J) => d.date === today);
    assert.equal(day.statement.feedback.reply, reply);
  });

  it('пустые значения убирают ответ; чужая реакция и чужой поток — отказ', async () => {
    const r = await call('PUT', `/v1/mod/members/${memberId}/statements/${today}/feedback`, helper.accessToken, { reaction: null, reply: '  ' });
    assert.equal(r.body.feedback, null);
    assert.equal((await call('GET', '/v1/me/state', anna.accessToken)).body.statements[today].feedback, undefined);
    assert.equal((await call('PUT', `/v1/mod/members/${memberId}/statements/${today}/feedback`, helper.accessToken, { reaction: '💩', reply: null })).status, 400);
    assert.equal((await call('PUT', `/v1/mod/members/${memberId}/statements/${today}/feedback`, anna.accessToken, { reaction: '👍', reply: null })).status, 403);

    const other = await login('+77061000007');
    await db.query(`update users set is_moderator = true where id = $1`, [other.userId]);
    assert.equal((await call('PUT', `/v1/mod/members/${memberId}/statements/${today}/feedback`, other.accessToken, { reaction: '👍', reply: null })).status, 404);
  });
});
