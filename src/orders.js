import {buildLayoutPaths} from '../public/layout-paths.js';
import {pathColors,pathOutline} from '../public/path-outline.js';
import { CATALOG, validatePlan, bounds, entranceSides } from '../public/model.js';
import { planImage } from './plan-image.js';
import { planCad } from './plan-cad.js';
import { cleanText, demo, fail, hash, json, now, parseBody, rate } from './security.js';

const catalog = new Map(CATALOG.map(p=>[p.id,p]));
export const stages = ['new','estimate','approved','production','finished'];
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export function cleanPlan(raw) {
  if (!validatePlan(raw).ok) fail(422,'invalid_plan');
  return {w:raw.w,d:raw.d,...(raw.entrance?{entrance:raw.entrance}:{}),holes:[...raw.holes].sort((a,b)=>a-b),items:raw.items.map(e=>({id:e.id,productId:e.productId,x:e.x,y:e.y,r:e.r}))};
}
// Before per-order prices were recorded, every quote used the BATR list of 1 July 2024.
const originalPrices = Object.freeze({slide:660100,swing:253800,balance:69000,sandbox:174400,play:1086000,climber:103200,bars:103200,workout:128400,bench:122700});
function quoteTotal(items,prices) {
  return items.reduce((total,e)=>total+prices[e.productId],0);
}
export function savedProject(row) {
  const saved=typeof row.plan==='string'?JSON.parse(row.plan):row.plan;
  const {w,d,holes,items,entrance}=saved, plan={w,d,holes,items};
  if(entranceSides.includes(entrance))plan.entrance=entrance;
  const amounts=saved.quotePrices??originalPrices;
  const consistent=items.every(e=>Number.isSafeInteger(amounts[e.productId]) && amounts[e.productId]>=0)
    && quoteTotal(items,amounts)===row.equipment_total;
  const quotePrices=consistent?Object.fromEntries(items.map(e=>[e.productId,amounts[e.productId]])):null;
  return {plan,quotePrices};
}
export const PLAN_ONLY_CONSENT = 'plan-only-v1';
export const planOnlyEnabled = env => demo(env) && String(env.AUTO_SEND_PLANS).toLowerCase()==='true';
export const botConfigured = env => Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID);
export const ordersReady = env => Boolean(env.DB && (demo(env) || env.TEAM_PASSWORD || env.TEAM_CREDENTIALS || botConfigured(env)));
const xml = v => String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
export function blueprint(row) {
  const {plan:p,quotePrices}=savedProject(row);
  const scale = Math.min(690/p.w,690/p.d), mapHeight = scale*p.d, left=44, top=105;
  const lng = row.lang==='kk' ? 'kk':'ru';
  const area = p.w*p.d-p.holes.length;
  const owner = (row.planOnly || row.consent_version===PLAN_ONLY_CONSENT) ? '' : row.name;
  const specifications=[owner,p.w+' × '+p.d+' м',area+' м²'].filter(Boolean).join('   ·   ');
  const title = lng==='kk'?'Алаң жоспары':'План площадки';
  const money = v=>new Intl.NumberFormat(lng==='kk'?'kk-KZ':'ru-KZ').format(v)+' ₸';
  const line = (x,y,s,size,weight=400) => '<text x="'+x+'" y="'+y+'" font-size="'+size+'" font-weight="'+weight+'">'+xml(s)+'</text>';
  const paths=p.items.length?buildLayoutPaths(p,{entrance:p.entrance??'top'}):null;
  const outlines=pathOutline(paths,p.w).map(ring=>
    'M'+ring.map(([x,y])=>(left+x*scale)+' '+(top+y*scale)).join('L')+'Z').join('');
  const paving=outlines?'<path id="walkways" fill-rule="evenodd" d="'+outlines+'" fill="'+pathColors.surface+'" stroke="'+pathColors.edge+'"/>':'';
  const gate=paths?.entranceCell;
  const entrance=gate?'<circle id="entrance" cx="'+(left+(gate.x+.5)*scale)+'" cy="'+(top+(gate.y+.5)*scale)+'" r="5" fill="'+pathColors.entrance+'" stroke="#fff"/>':'';
  const routeNote=[];
  if(paths?.cells.length)routeNote.push((lng==='kk'?'Жаяу жолдар':'Дорожки')+' · '+paths.lengthM+' м · '+paths.areaM2+' м²');
  if(gate)routeNote.push(lng==='kk'?'Шеңбер — кіреберіс':'Круг — вход');
  if(paths?.unreachableIds.length)routeNote.push((lng==='kk'?'Кіреберістен жол бар':'С маршрутом от входа')+' '+paths.destinations.length+' / '+p.items.length);
  const boxes = p.items.map((e,i)=>{
    const b = bounds(e);
    const rect = (a,css)=>'<rect x="'+(left+a.x*scale)+'" y="'+(top+a.y*scale)+'" width="'+a.w*scale+'" height="'+a.d*scale+'" '+css+'/>';
    return rect(b.zone,'fill="none" stroke="#858b60" stroke-dasharray="4 3"')+rect(b.body,'fill="#d9e950" stroke="#203025"')+line(left+(b.body.x+b.body.w/2)*scale-4,top+(b.body.y+b.body.d/2)*scale+3,i+1,12,700);
  }).join('');
  const holes = p.holes.map(h=>'M'+(left+(h%p.w)*scale)+' '+(top+Math.floor(h/p.w)*scale)+'h'+scale+'v'+scale+'h-'+scale+'z').join('');
  const list = p.items.map((e,i)=>line(left,top+mapHeight+74+i*23,(i+1)+'. '+catalog.get(e.productId).name[lng]+(quotePrices?'   ·   '+money(quotePrices[e.productId]):''),15)).join('');
  const height=top+mapHeight+130+p.items.length*23;
  return '<svg xmlns="http://www.w3.org/2000/svg" width="820" height="'+height+'" viewBox="0 0 820 '+height+'"><defs><pattern id="g" x="'+left+'" y="'+top+'" width="'+scale+'" height="'+scale+'" patternUnits="userSpaceOnUse"><rect width="100%" height="100%" fill="#f2f4e8"/><path d="M0 '+scale+'V0H'+scale+'" fill="none" stroke="#c6c9bc" stroke-width="1"/></pattern></defs><rect width="100%" height="100%" fill="white"/><g font-family="Arial,sans-serif" fill="#171916">'+line(left,32,'UNIVERSAL CUT TARAZ   /   '+title,16,700)+line(left,65,row.project,24,700)+line(left,89,specifications,15)+'<rect x="'+left+'" y="'+top+'" width="'+p.w*scale+'" height="'+mapHeight+'" fill="url(#g)" stroke="#343635"/><path d="'+holes+'" fill="#a4a6a0"/>'+paving+entrance+boxes+line(left,top+mapHeight+32,lng==='kk'?'Үзік сызық — алдын ала қауіпсіздік аймағы':'Пунктир — предварительная зона безопасности',14)+(routeNote.length?line(left,top+mapHeight+53,routeNote.join('   ·   '),14):'')+list+line(left,height-30,(lng==='kk'?'Жабдық бағдары':'Ориентир на оборудование')+'   '+money(row.equipment_total),18,700)+'</g></svg>';
}
function photoCaption(order,plan) {
  const labels=order.lang==='kk'
    ? ['Өтінім','Жоба','Клиент','Телефон','Алаң','Жабдық','Жабдық бағдары']
    : ['Заявка','Проект','Клиент','Телефон','Участок','Позиций','Ориентир на оборудование'];
  const caption=[labels[0]+' '+order.id,labels[1]+' — '+order.project];
  if(order.consent_version!==PLAN_ONLY_CONSENT){
    if(order.name)caption.push(labels[2]+' — '+order.name);
    if(order.phone)caption.push(labels[3]+' — '+order.phone);
  }
  caption.push(labels[4]+' — '+plan.w+' × '+plan.d+' м • '+(plan.w*plan.d-plan.holes.length)+' м²',labels[5]+' — '+plan.items.length,labels[6]+' — '+new Intl.NumberFormat('ru-KZ').format(order.equipment_total)+' ₸');
  return (order.demo?'[DEMO]  ':'')+caption.join('\n');
}
export async function completeReceipt(env,id) {
  return Boolean(await env.DB.prepare('SELECT 1 AS done FROM telegram_plan_receipts WHERE order_id=? AND dxf_message_id IS NOT NULL LIMIT 1').bind(id).first());
}
async function telegramUpload(env,order,method,data) {
  // Rendering happens before this lease check, so even a paused or timed-out
  // worker cannot start a new upload after another attempt has taken over.
  const lease=await env.DB.prepare("UPDATE orders SET retry_at=? WHERE id=? AND attempts=? AND telegram IN ('sending','demo_sending') RETURNING id").bind(now()+180,order.id,order.attempts).first();
  if(!lease)return null;
  data.set('chat_id',env.TELEGRAM_CHAT_ID);
  const response=await fetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/'+method,{
    method:'POST',body:data,redirect:'manual',signal:AbortSignal.timeout(12000)
  });
  if(!response.ok)return null;
  const result=await response.json(),id=result.result?.message_id;
  return result.ok===true && Number.isSafeInteger(id) && id>0 ? id : null;
}
async function sendPlanPair(env,order) {
  try {
    // A message ID is scoped to its chat. If a destination is changed between
    // attempts, send a complete pair there rather than pairing two different chats.
    const destination=await hash(String(env.TELEGRAM_CHAT_ID));
    const receipt=await env.DB.prepare(`
      SELECT photo_message_id,dxf_message_id FROM telegram_plan_receipts
      WHERE order_id=? AND (destination_hash=? OR dxf_message_id IS NOT NULL)
      ORDER BY (dxf_message_id IS NOT NULL) DESC LIMIT 1
    `).bind(order.id,destination).first();
    if(receipt?.dxf_message_id)return true;
    const saved=savedProject(order), file='Universal-Cut-'+order.id;
    let photoId=receipt?.photo_message_id;
    if(!photoId){
      const photo=new FormData();
      photo.set('caption',photoCaption(order,saved.plan));
      photo.set('photo',new Blob([await planImage(order,saved)],{type:'image/png'}),file+'.png');
      photoId=await telegramUpload(env,order,'sendPhoto',photo);
      if(!photoId)return false;
      const inserted=await env.DB.prepare('INSERT OR IGNORE INTO telegram_plan_receipts(order_id,destination_hash,photo_message_id) VALUES(?,?,?)').bind(order.id,destination,photoId).run();
      if(!inserted.meta.changes) {
        // Only the holder of the first checkpoint should start the DXF transfer.
        // The later attempt can resume from the persisted receipt on its next retry.
        return completeReceipt(env,order.id);
      }
    }
    const drawing=new FormData();
    drawing.set('caption','DXF · '+order.id);
    drawing.set('reply_parameters',JSON.stringify({message_id:photoId,allow_sending_without_reply:true}));
    drawing.set('disable_content_type_detection','true');
    drawing.set('document',new Blob([planCad(order,saved)],{type:'image/vnd.dxf'}),file+'.dxf');
    const documentId=await telegramUpload(env,order,'sendDocument',drawing);
    if(!documentId)return false;
    const recorded=await env.DB.prepare('UPDATE telegram_plan_receipts SET dxf_message_id=? WHERE order_id=? AND destination_hash=? AND photo_message_id=? AND dxf_message_id IS NULL').bind(documentId,order.id,destination,photoId).run();
    return recorded.meta.changes===1 || await completeReceipt(env,order.id);
  } catch { return false; }
}
// Both scanning and claiming use the same restricted SQL predicate. Historic
// contact-bearing rows must not be dispatched by a contact-free trial deployment.
function deliveryScope(env) {
  if (!demo(env)) return 'demo=0';
  if (planOnlyEnabled(env)) return `demo=0 AND consent_version='${PLAN_ONLY_CONSENT}' AND name='' AND phone=''`;
  return null;
}
export async function deliver(env,id,retryNow=false) {
  const scope=deliveryScope(env);
  if (!scope || !botConfigured(env)) return;
  const t=now();
  const order=await env.DB.prepare(`
    UPDATE orders SET telegram='sending',retry_at=?,attempts=attempts+1
    WHERE id=? AND ${scope} AND telegram IN ('pending','unconfigured','sending')
      AND (retry_at<=? OR (?=1 AND telegram IN ('pending','unconfigured')))
    RETURNING *
  `).bind(t+180,id,t,retryNow?1:0).first();
  if (!order) return;
  const status=await sendPlanPair(env,order) ? 'sent' : 'pending';
  await env.DB.prepare('UPDATE orders SET telegram=?,retry_at=? WHERE id=? AND attempts=?').bind(status,now()+Math.min(21600,60*2**Math.min(8,order.attempts)),id,order.attempts).run();
}
export async function testDelivery(req,env,row) {
  if (!row.demo || !botConfigured(env)) fail(422,'demo_test_unavailable');
  const data=await parseBody(req,512);
  if (data.confirm!==true) fail(422,'confirm_test');
  if (row.telegram==='demo_sent' && await completeReceipt(env,row.id)) return json({telegram:'demo_sent'});
  await rate(req,env,'team-demo-delivery',4,600);
  const t=now();
  const claim=await env.DB.prepare(`
    UPDATE orders SET telegram='demo_sending',retry_at=?,attempts=attempts+1 WHERE id=? AND demo=1
      AND (telegram IN ('demo','demo_failed') OR (telegram='demo_sending' AND retry_at<=?)
        OR (telegram='demo_sent' AND NOT EXISTS (
          SELECT 1 FROM telegram_plan_receipts WHERE order_id=orders.id AND dxf_message_id IS NOT NULL)))
    RETURNING *
  `).bind(t+180,row.id,t).first();
  if (!claim) return json({telegram:await env.DB.prepare('SELECT telegram FROM orders WHERE id=?').bind(row.id).first('telegram')});
  const state=await sendPlanPair(env,claim) ? 'demo_sent':'demo_failed';
  await env.DB.prepare('UPDATE orders SET telegram=?,retry_at=0 WHERE id=? AND attempts=? AND demo=1').bind(state,row.id,claim.attempts).run();
  return json({telegram:state});
}
export async function flush(env) {
  const scope=deliveryScope(env);
  if (!env.DB || !scope || !botConfigured(env)) return;
  const {results}=await env.DB.prepare(`SELECT id FROM orders WHERE ${scope} AND telegram IN ('pending','unconfigured','sending') AND retry_at<=? ORDER BY retry_at LIMIT 4`).bind(now()).all();
  for (const item of results) await deliver(env,item.id);
}
function submissionContact(data,planOnly,manualDemo) {
  const kk=data.lang==='kk';
  if(planOnly) return {name:'',phone:'',project:kk?'Алаң жоспары':'План площадки'};
  if(manualDemo) return {name:kk?'Демо клиент':'Демо-клиент',phone:'',project:kk?'Демо жоба':'Демо-проект'};
  const name=cleanText(data.name,2,64),project=cleanText(data.projectName,2,80);
  const rawPhone=cleanText(data.phone,7,32);
  if(!/^[+()\d\s-]+$/.test(rawPhone)) fail(422,'invalid_phone');
  const phone=rawPhone.replace(/[\s()-]/g,'');
  if(!/^\+?\d{7,15}$/.test(phone)) fail(422,'invalid_phone');
  return {name,phone,project};
}
export async function order(req,env) {
  if (!ordersReady(env)) fail(503,'orders_unavailable');
  await rate(req,env,'order-post',24,3600);
  const data = await parseBody(req);
  if (data.honey || data.consent !== true || !uuid.test(data.requestId??'') || !['ru','kk'].includes(data.lang)) fail(422,'invalid_order');
  if(data.planOnly!==undefined && typeof data.planOnly!=='boolean') fail(422,'invalid_order');
  const planOnly=data.planOnly===true;
  const prior=()=>env.DB.prepare('SELECT id,telegram,payload_hash,demo,consent_version FROM orders WHERE request_id=?').bind(data.requestId).first();
  const seen=await prior();
  if(seen && (seen.consent_version===PLAN_ONLY_CONSENT)!==planOnly) fail(409,'request_conflict');
  if(!seen && planOnly && !planOnlyEnabled(env)) fail(409,'plan_only_unavailable');
  const manualDemo=seen?Boolean(seen.demo):demo(env)&&!planOnly;
  const {name,phone,project}=submissionContact(data,planOnly,manualDemo);
  const plan = cleanPlan(data.plan);
  if (!plan.items.length) fail(422,'empty_plan');
  plan.items.forEach((e,i)=>{e.id='e'+(i+1);});
  const payloadHash = await hash(JSON.stringify([name,phone,project,data.lang,plan]));
  const result = row => {
    if ((row.consent_version===PLAN_ONLY_CONSENT)!==planOnly || row.payload_hash!==payloadHash) fail(409,'request_conflict');
    return json({id:row.id,telegram:row.telegram.startsWith('demo')?'demo':row.telegram==='sending'?'pending':row.telegram});
  };
  if (seen) return result(seen);
  await rate(req,env,'order-create',6,3600);
  const id = crypto.randomUUID(), t=now(), state=manualDemo?'demo':botConfigured(env)?'pending':'unconfigured';
  const quotePrices=Object.fromEntries(plan.items.map(e=>[e.productId,catalog.get(e.productId).price]));
  const insert = await env.DB.prepare('INSERT OR IGNORE INTO orders(id,request_id,payload_hash,name,phone,project,lang,plan,equipment_total,telegram,created_at,consent_at,consent_version,demo) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,data.requestId,payloadHash,name,phone,project,data.lang,JSON.stringify({...plan,quotePrices}),quoteTotal(plan.items,quotePrices),state,t,t,planOnly?PLAN_ONLY_CONSENT:'v1',manualDemo?1:0).run();
  if (insert.meta.changes && state==='pending') await deliver(env,id);
  return result(await prior());
}
