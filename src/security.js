const encoder = new TextEncoder();
const badChars = /[\p{Cc}\p{Cf}]/u;
export const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const now = () => Math.floor(Date.now() / 1000);
export const demo = env => String(env.DEMO_MODE).toLowerCase() !== 'false';
export class ApiError extends Error {
  constructor(status, code, headers = {}) { super(code); this.status = status; this.headers = headers; }
}
export function fail(status, code) { throw new ApiError(status, code); }
export function cleanText(value, min, max) {
  if (typeof value !== 'string') fail(422, 'invalid_text');
  const v = value.trim().normalize('NFC');
  if (v.length < min || v.length > max || badChars.test(v)) fail(422, 'invalid_text');
  return v;
}
export async function parseBody(req, limit = 65536) {
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') fail(415, 'json_required');
  if (Number(req.headers.get('content-length')) > limit) fail(413, 'too_large');
  const reader = req.body?.getReader();
  if (!reader) fail(400, 'invalid_json');
  const decoder = new TextDecoder('utf-8', {fatal:true});
  let size = 0, raw = '';
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); fail(413, 'too_large'); }
      raw += decoder.decode(value, {stream:true});
    }
    const parsed = JSON.parse(raw + decoder.decode());
    if (!isRecord(parsed)) fail(400, 'invalid_json');
    return parsed;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    fail(400, 'invalid_json');
  } finally { reader.releaseLock(); }
}
export function assertOrigin(req) {
  if (req.headers.get('origin') !== new URL(req.url).origin || req.headers.get('sec-fetch-site') === 'cross-site') fail(403, 'origin_denied');
}
export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {status, headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers}});
}
export function tokens() { return Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2,'0')).join(''); }
export async function hash(input) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(input));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
}
async function salt(env) {
  const stored = await env.DB.prepare("SELECT value FROM app_settings WHERE name='salt'").first('value');
  if (stored) return stored;
  await env.DB.prepare("INSERT OR IGNORE INTO app_settings(name,value) VALUES('salt',?)").bind(tokens()).run();
  return env.DB.prepare("SELECT value FROM app_settings WHERE name='salt'").first('value');
}
export async function rate(req, env, scope, limit, seconds, global = false) {
  const expires = (Math.floor(now() / seconds) + 1) * seconds;
  const identity = global ? 'all' : req.headers.get('cf-connecting-ip') || 'local';
  const key = await hash([await salt(env),scope,identity,expires].join('|'));
  const row = await env.DB.prepare('INSERT INTO rate_buckets(id,hits,resets_at) VALUES(?,1,?) ON CONFLICT(id) DO UPDATE SET hits=hits+1 WHERE hits < ? RETURNING hits').bind(key,expires,limit).first();
  if (!row) throw new ApiError(429,'rate_limited',{'Retry-After':String(Math.max(1,expires-now()))});
  if (row.hits === 1) await env.DB.prepare('DELETE FROM rate_buckets WHERE resets_at<=?').bind(now()).run();
}
export function members(env) {
  const map = new Map();
  if (env.TEAM_CREDENTIALS) {
    try {
      const val = JSON.parse(env.TEAM_CREDENTIALS);
      if (isRecord(val)) for (const [id,password] of Object.entries(val)) {
        if (/^[a-zA-Z0-9_.-]{2,32}$/.test(id) && typeof password === 'string' && password.length >= 12 && password.length <= 256) map.set(id,password);
      }
    } catch { return map; }
  } else if (typeof env.TEAM_PASSWORD === 'string' && env.TEAM_PASSWORD.length >= 12 && env.TEAM_PASSWORD.length <= 256) map.set('team', env.TEAM_PASSWORD);
  return map;
}
const COOKIE = '__Host-uct_session';
export const cookie = (token, seconds) => COOKIE+'='+token+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+seconds;
const cookieValue = req => req.headers.get('cookie')?.split(';').map(v=>v.trim()).find(v=>v.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
async function tag(env, member, password) { return hash([await salt(env),member,password].join('\u001f')); }
export async function login(req, env) {
  const users = members(env);
  if (!users.size) fail(503,'team_unconfigured');
  await rate(req,env,'login',8,900);
  const data = await parseBody(req,2048);
  const id = cleanText(data.member,2,32), password = data.password;
  if (typeof password !== 'string' || password.length > 256) fail(401,'login_failed');
  const [known, provided] = await Promise.all([tag(env,id,users.get(id) || tokens()),tag(env,id,password)]);
  let equal = 0;
  for (let i=0;i<known.length;i++) equal |= known.charCodeAt(i) ^ provided.charCodeAt(i);
  if (equal || !users.has(id)) fail(401,'login_failed');
  const token = tokens(), seconds = 8*3600;
  await env.DB.batch([env.DB.prepare('DELETE FROM sessions WHERE expires_at<=?').bind(now()),env.DB.prepare('INSERT INTO sessions VALUES(?,?,?,?)').bind(await hash(token),id,known,now()+seconds)]);
  return json({member:id},200,{'Set-Cookie':cookie(token,seconds)});
}
export async function requireMember(req,env) {
  const token = cookieValue(req);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) fail(401,'login_required');
  const tokenHash = await hash(token);
  const row = await env.DB.prepare('SELECT member,credential_tag FROM sessions WHERE token_hash=? AND expires_at>?').bind(tokenHash,now()).first();
  const password = row && members(env).get(row.member);
  if (!password || row.credential_tag !== await tag(env,row.member,password)) fail(401,'login_required');
  return {id:row.member,tokenHash};
}
export function withHeaders(response, path) {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options','nosniff');
  headers.set('Referrer-Policy','strict-origin-when-cross-origin');
  headers.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  const privateView = path.startsWith('/team') || path.startsWith('/website-settings') || path.startsWith('/api/');
  const csp = "default-src 'self'; base-uri 'none'; object-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; form-action 'self'";
  headers.set('Content-Security-Policy', csp+(privateView ? "; frame-ancestors 'self'" : ''));
  if (privateView) headers.set('Cache-Control','no-store');
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
