import { ApiError, assertOrigin, cleanText, cookie, demo, fail, json, login, members, now, parseBody, rate, requireMember, withHeaders } from './security.js';
import { blueprint, completeReceipt, savedProject, PLAN_ONLY_CONSENT, planOnlyEnabled, botConfigured, deliver, testDelivery, flush, order, ordersReady, stages } from './orders.js';
import {planImage} from './plan-image.js';
import {planCad} from './plan-cad.js';
import {publicBusiness,teamBusiness} from './business.js';
import { runAI } from './ai.js';
import { rates, calculate, changeRate, snapshots, freezeEstimate } from './costing.js';

const cols=`id,name,phone,project,lang,equipment_total,stage,revision,telegram,created_at,demo,(consent_version='${PLAN_ONLY_CONSENT}') AS planOnly`;
const costKeys=['materials','labour','finish','delivery'];
function neededDB(env) { if (!env.DB) fail(503,'storage_unavailable'); }
async function api(req,env,path,url) {
  const method=req.method;
  if (method!=='GET') assertOrigin(req);
  if (path==='/api/config' && method==='GET') return json({ai:Boolean(env.OPENAI_API_KEY && env.DB),orders:ordersReady(env),demo:demo(env),planOnly:planOnlyEnabled(env)});
  neededDB(env);
  if(path==='/api/business' && method==='GET') return publicBusiness(env);
  if (path==='/api/order' && method==='POST') return order(req,env);
  if (path==='/api/ai' && method==='POST') return runAI(req,env);
  if (path==='/api/team/login' && method==='POST') return login(req,env);
  if (!path.startsWith('/api/team/')) fail(404,'not_found');
  if (!members(env).size) fail(503,'team_unconfigured');
  const member=await requireMember(req,env);
  if(path==='/api/team/business' && ['GET','POST'].includes(method)) {
    if(method==='POST') await rate(req,env,'team-write',120,600);
    return teamBusiness(req,env,member);
  }
  if (path==='/api/team/me' && method==='GET') return json({member:member.id});
  if (path==='/api/team/logout' && method==='POST') {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(member.tokenHash).run();
    return json({ok:true},200,{'Set-Cookie':cookie('',0)});
  }
  if (path==='/api/team/rates' && method==='GET') return json({rates:await rates(env)});
  const ratePath=path.match(/^\/api\/team\/rates\/([A-Za-z0-9_-]{1,32})$/);
  if (method==='POST' && ratePath) return changeRate(req,env,member.id,ratePath[1]);
  if (path==='/api/team/orders' && method==='GET') {
    const stage=url.searchParams.get('stage')||'', offset=Number(url.searchParams.get('offset')||0);
    if ((stage && !stages.includes(stage)) || !Number.isSafeInteger(offset) || offset<0 || offset>1000000) fail(422,'invalid_filter');
    const {results}=await env.DB.prepare('SELECT '+cols+' FROM orders WHERE (?=\'\' OR stage=?) ORDER BY created_at DESC,id DESC LIMIT 26 OFFSET ?').bind(stage,stage,offset).all();
    return json({orders:results.slice(0,25),more:results.length>25});
  }
  const match=path.match(/^\/api\/team\/orders\/([\da-f-]{36})(?:\/(stage|notes|telegram-test|telegram|plan\.(?:svg|png|dxf)|costs|catalog-costs))?$/);
  if (!match) fail(404,'not_found');
  const [,id,op]=match;
  const row=await env.DB.prepare('SELECT '+cols+',plan,retry_at FROM orders WHERE id=?').bind(id).first();
  if (!row) fail(404,'not_found');
  if (!op && method==='GET') {
    const [notes,costs,unitRates,versions]=await Promise.all([env.DB.prepare('SELECT member,body,created_at FROM notes WHERE order_id=? ORDER BY id DESC LIMIT 100').bind(id).all(),env.DB.prepare('SELECT id,member,materials,labour,finish,delivery,created_at FROM cost_versions WHERE order_id=? ORDER BY id DESC LIMIT 25').bind(id).all(),rates(env),snapshots(env,id)]);
    const {plan,quotePrices}=savedProject(row);
    return json({...row,plan,quotePrices,notes:notes.results,costs:costs.results,catalogCost:calculate(plan,unitRates),catalogVersions:versions,testAvailable:Boolean(row.demo && botConfigured(env) && (row.telegram!=='demo_sending' || row.retry_at<=now()) && (row.telegram!=='demo_sent' || !await completeReceipt(env,row.id)))});
  }
  if (method==='GET' && ['plan.svg','plan.png','plan.dxf'].includes(op)) {
    const ext=op.slice(5);
    const mime={svg:'image/svg+xml; charset=utf-8',png:'image/png',dxf:'image/vnd.dxf'}[ext];
    const saved=savedProject(row);
    const output=ext==='png' ? await planImage(row,saved) : ext==='dxf' ? planCad(row,saved) : blueprint(row);
    return new Response(output,{headers:{'Content-Type':mime,'Content-Disposition':'attachment; filename="Universal-Cut-'+id+'.'+ext+'"'}});
  }
  if (method!=='POST') fail(405,'method_not_allowed');
  await rate(req,env,'team-write',120,600);
  if(op==='telegram-test') return testDelivery(req,env,row);
  if (op==='stage') {
    const data=await parseBody(req,1024);
    if (!stages.includes(data.stage) || !Number.isSafeInteger(data.revision)) fail(422,'invalid_stage');
    const result=await env.DB.prepare('UPDATE orders SET stage=?,revision=revision+1 WHERE id=? AND revision=?').bind(data.stage,id,data.revision).run();
    if (!result.meta.changes) fail(409,'stale_revision');
  } else if (op==='notes') {
    const data=await parseBody(req,5000), body=cleanText(typeof data.body==='string'?data.body.replace(/\r?\n/g,' '):data.body,1,800);
    await env.DB.prepare('INSERT INTO notes(order_id,member,body,created_at) VALUES(?,?,?,?)').bind(id,member.id,body,now()).run();
  } else if (op==='catalog-costs') {
    await freezeEstimate(req,env,member.id,row);
  } else if (op==='costs') {
    const data=await parseBody(req,1024);
    if (!Number.isSafeInteger(data.previous) || data.previous<0 || costKeys.some(k=>!Number.isSafeInteger(data[k]) || data[k]<0 || data[k]>1000000000)) fail(422,'invalid_costs');
    const result=await env.DB.prepare('INSERT INTO cost_versions(order_id,member,materials,labour,finish,delivery,created_at) SELECT ?,?,?,?,?,?,? WHERE COALESCE((SELECT MAX(id) FROM cost_versions WHERE order_id=?),0)=?').bind(id,member.id,...costKeys.map(k=>data[k]),now(),id,data.previous).run();
    if (!result.meta.changes) fail(409,'stale_revision');
  } else if (op==='telegram') {
    if (row.demo || (demo(env) && !(planOnlyEnabled(env) && row.planOnly && !row.name && !row.phone))) fail(422,'demo_delivery');
    if (!botConfigured(env)) fail(503,'telegram_unconfigured');
    await deliver(env,id,true);
  } else fail(404,'not_found');
  return json({ok:true});
}
export default {
  async fetch(req,env) {
    const url=new URL(req.url), path=url.pathname;
    try {
      if (path.startsWith('/api/')) return withHeaders(await api(req,env,path,url),path);
      if (!['GET','HEAD'].includes(req.method)) fail(405,'method_not_allowed');
      if (path === '/') url.pathname = '/index.html';
      const assetRequest = path === '/' ? new Request(url,req) : req;
      return withHeaders(await env.ASSETS.fetch(assetRequest),path);
    } catch (err) {
      const known=err instanceof ApiError;
      if (!known) console.error('Request processing failed',path.startsWith('/api/')?'api':'asset');
      return withHeaders(json({error:known?err.message:'server_unavailable'},known?err.status:503,known?err.headers:{}),path);
    }
  },
  async scheduled(event,env,ctx) { ctx.waitUntil(flush(env)); }
};
