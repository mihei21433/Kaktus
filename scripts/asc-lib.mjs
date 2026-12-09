/** Запросы к App Store Connect API. Ключ — из секретов (ASC_API_KEY, ASC_KEY_ID, ASC_ISSUER_ID). */
import { createPrivateKey, sign } from 'node:crypto';
import { appendFileSync } from 'node:fs';

export const summary = (s) => process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, s + '\n');

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
function token() {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'ES256', kid: process.env.ASC_KEY_ID, typ: 'JWT' });
  const body = b64({ iss: process.env.ASC_ISSUER_ID, iat: now, exp: now + 1100, aud: 'appstoreconnect-v1' });
  const key = createPrivateKey(process.env.ASC_API_KEY);
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${head}.${body}.${sig}`;
}

export async function asc(method, path, body) {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
    method,
    headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify({ data: body }) : undefined,
  });
  const text = await r.text();
  const j = text ? JSON.parse(text) : {};
  if (!r.ok) {
    // у 409 Apple кладёт причины в meta.associatedErrors — без них непонятно, чего не хватает
    const assoc = (j.errors || []).flatMap((x) => Object.values(x.meta?.associatedErrors || {}).flat());
    const more = assoc.map((x) => `\n  — ${x.detail || x.title} (${x.code})`).join('');
    const e = new Error(`${method} ${path} → ${r.status}: ${(j.errors || []).map((x) => x.detail || x.title).join('; ')}${more}`);
    e.status = r.status;
    e.body = j;
    throw e;
  }
  return j;
}
