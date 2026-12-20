import { cleanText, fail, json, now, parseBody } from './security.js';

const setting = 'public_business_v1';
const maxReviews = 16;
const blank = () => ({ revision: 0, phone: '', reviews: [] });

async function read(env) {
  const raw = await env.DB.prepare('SELECT value FROM app_settings WHERE name=?').bind(setting).first('value');
  return { raw, data: raw ? JSON.parse(raw) : blank() };
}

export async function publicBusiness(env) {
  const { data } = await read(env);
  const reviews = data.reviews.filter(review => review.published).map(({ id, author, ru, kk }) => ({ id, author, ru, kk }));
  return json({ phone: data.phone, reviews });
}

function phoneNumber(raw) {
  const value = cleanText(raw, 0, 32);
  if (!value) return '';
  const phone = value.replace(/[\s().-]/g, '').replace(/^8(?=\d{10}$)/, '+7').replace(/^7(?=\d{10}$)/, '+7');
  if (!/^\+7\d{10}$/.test(phone)) fail(422, 'invalid_phone');
  return phone;
}

function reviewText(value, max) {
  const text = typeof value === 'string' ? value.replace(/[\r\n]+/g, ' ') : value;
  return cleanText(text, 2, max);
}

export async function teamBusiness(req, env, member) {
  const { raw, data } = await read(env);
  if (req.method === 'GET') return json(data);
  const body = await parseBody(req, 9000);
  if (body.revision !== data.revision) fail(409, 'stale_revision');
  if (body.op === 'phone') {
    data.phone = phoneNumber(body.phone);
  } else if (body.op === 'review') {
    if (body.permitted !== true) fail(422, 'permission_required');
    if (data.reviews.length >= maxReviews) fail(422, 'review_limit');
    data.reviews.unshift({
      id: crypto.randomUUID(), author: reviewText(body.author, 80),
      ru: reviewText(body.ru, 600), kk: reviewText(body.kk, 600),
      published: true, approvedBy: member.id, approvedAt: now()
    });
  } else if (['delete', 'hide', 'publish'].includes(body.op)) {
    const index = data.reviews.findIndex(review => review.id === body.id);
    if (index < 0) fail(404, 'not_found');
    if (body.op === 'delete') data.reviews.splice(index, 1);
    else {
      if (body.op === 'publish' && body.permitted !== true) fail(422, 'permission_required');
      const review = data.reviews[index];
      review.published = body.op === 'publish';
      if (review.published) { review.approvedBy = member.id; review.approvedAt = now(); }
    }
  } else fail(422, 'invalid_operation');

  data.revision++;
  const next = JSON.stringify(data);
  const write = raw === null
    ? env.DB.prepare('INSERT OR IGNORE INTO app_settings(name,value) VALUES(?,?)').bind(setting, next)
    : env.DB.prepare('UPDATE app_settings SET value=? WHERE name=? AND value=?').bind(next, setting, raw);
  const result = await write.run();
  if (result.meta.changes !== 1) fail(409, 'stale_revision');
  return json(data);
}
