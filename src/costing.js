import { CATALOG, catalogById } from '../public/model.js';
import {fail, json, now, parseBody, rate} from './security.js';
const amount=n=>Number.isSafeInteger(n) && n>=0 && n<=1000000000;
const revision=n=>Number.isSafeInteger(n) && n>=0;
export async function rates(env) {
  const {results}=await env.DB.prepare('SELECT product_id,unit_cost,revision FROM unit_rates').all();
  const saved=new Map(results.map(r=>[r.product_id,r]));
  return CATALOG.map(p=>saved.get(p.id) || {product_id:p.id,unit_cost:null,revision:0});
}
export async function changeRate(req,env,member,id) {
  if (!catalogById(id)) fail(404,'not_found');
  await rate(req,env,'team-write',120,600);
  const data=await parseBody(req,1024);
  if ((data.unit_cost!==null && !amount(data.unit_cost)) || !revision(data.revision)) fail(422,'invalid_rate');
  const result=data.revision===0
    ? await env.DB.prepare('INSERT OR IGNORE INTO unit_rates(product_id,unit_cost,changed_by,changed_at) VALUES(?,?,?,?)').bind(id,data.unit_cost,member,now()).run()
    : await env.DB.prepare('UPDATE unit_rates SET unit_cost=?, changed_by=?, changed_at=?, revision=revision+1 WHERE product_id=? AND revision=?').bind(data.unit_cost,member,now(),id,data.revision).run();
  if(!result.meta.changes) fail(409,'stale_revision');
  return json({ok:true,revision:data.revision+1});
}
export function calculate(plan,rates) {
  const qty=new Map();
  for(const item of plan.items) qty.set(item.productId,(qty.get(item.productId)||0)+1);
  const lines=rates.filter(rate=>qty.has(rate.product_id)).map(rate=>({...rate,quantity:qty.get(rate.product_id)}));
  return {lines,complete:lines.length>0 && lines.length===qty.size && lines.every(l=>l.unit_cost!==null),
    revision:lines.reduce((n,l)=>n+l.revision,0),subtotal:lines.reduce((n,l)=>n+(l.unit_cost??0)*l.quantity,0)};
}
export async function snapshots(env,id) {
  const {results}=await env.DB.prepare('SELECT id,lines,production,sitework,delivery,created_at,member FROM catalog_cost_versions WHERE order_id=? ORDER BY id DESC LIMIT 25').bind(id).all();
  return results.map(r=>({...r,lines:JSON.parse(r.lines)}));
}
export async function freezeEstimate(req,env,member,row) {
  const data=await parseBody(req,1024);
  if(!amount(data.delivery) || !amount(data.sitework) || !revision(data.previous) || !revision(data.revision)) fail(422,'invalid_rate');
  const current=calculate(JSON.parse(row.plan),await rates(env));
  if(!current.complete) fail(422,'missing_rates');
  if(data.revision!==current.revision) fail(409,'stale_revision');
  // Each unit's revision only increases. Recheck exactly the SKUs in this immutable plan in the insert itself.
  const change = await env.DB.prepare(`
    INSERT INTO catalog_cost_versions(order_id,lines,production,sitework,delivery,created_at,member)
    SELECT ?,?,?,?,?,?,?
    WHERE COALESCE((SELECT MAX(id) FROM catalog_cost_versions WHERE order_id=?),0)=?
    AND (SELECT SUM(revision) FROM unit_rates WHERE product_id IN
      (SELECT json_extract(value,'$.productId') FROM json_each(?, '$.items'))) = ?
  `).bind(row.id,JSON.stringify(current.lines),current.subtotal,data.sitework,data.delivery,now(),member,row.id,data.previous,row.plan,current.revision).run();
  if(!change.meta.changes) fail(409,'stale_revision');
}
