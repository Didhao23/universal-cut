import {pathOutline} from '../public/path-outline.js';
import {buildLayoutPaths} from '../public/layout-paths.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { planCad } from '../src/plan-cad.js';
import { bounds } from '../public/model.js';

function inspect(bytes) {
  const lines = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trimEnd().split('\r\n');
  assert.equal(lines.length % 2, 0);
  const records=[];
  let record;
  for(let i=0;i<lines.length;i+=2){
    const code=Number(lines[i]), value=lines[i+1];
    if(code===0){record={type:value,tags:[]};records.push(record)}
    record.tags.push([code,value]);
  }
  const value=(record,code)=>record.tags.find(pair=>pair[0]===code)?.[1];
  const select=(type,layer)=>records.filter(r=>r.type===type&&value(r,8)===layer);
  return {records,select,value};
}
const row={id:'2d4a7ad0-42ee-445b-a490-befecf06dc86',lang:'ru',equipment_total:1000};
const plan={w:12,d:12,holes:[7*12+8,7*12+9,8*12+8,8*12+9],
  items:[{id:'e1',productId:'slide',x:3,y:4,r:90}]};

test('DXF keeps the four outer and four hole edges after merging adjacent cut cells',()=>{
  const {select,value}=inspect(planCad(row,{plan,quotePrices:{slide:1000}}));
  const edge=entity=>[10,20,11,21].map(code=>Number(value(entity,code)));
  const contour=select('LINE','SITE_BOUNDARY').map(edge);
  assert.equal(contour.length,8);
  // A 2×2 cutout at canvas x=8..10, y=7..9 appears at DXF x=8..10, y=3..5.
  for(const segment of [[8,5,10,5],[8,3,10,3],[8,5,8,3],[10,5,10,3]]){
    assert.ok(contour.some(candidate=>String(candidate)===String(segment)));
  }
  const grid=select('LINE','GRID_1M').map(edge);
  assert.deepEqual(grid.filter(([x,y,x2])=>x===9&&x2===9),[[9,12,9,5],[9,3,9,0]]);
});

test('footprints and safety envelopes are independent editable CAD polylines in metres',()=>{
  const {select,value}=inspect(planCad(row,{plan,quotePrices:{slide:1000}}));
  const {body,zone}=bounds(plan.items[0]);
  for(const [layer,b] of [['EQUIPMENT',body],['CLEARANCE',zone]]){
    const [poly]=select('LWPOLYLINE',layer);
    assert.equal(value(poly,70),'1');
    const coords=code=>poly.tags.filter(v=>v[0]===code).map(v=>Number(v[1]));
    const extrema=[Math.min(...coords(10)),Math.max(...coords(10)),Math.min(...coords(20)),Math.max(...coords(20))];
    const expected=[b.x,b.x+b.w,plan.d-b.y-b.d,plan.d-b.y];
    extrema.forEach((actual,i)=>assert.ok(Math.abs(expected[i]-actual)<1e-5));
  }
  assert.equal(select('TEXT','LABELS').length,1);
});

test('schedule uses frozen prices, retained historical total and the selected language',()=>{
  const texts=(document)=>document.select('TEXT','SCHEDULE').map(entity=>document.value(entity,1));
  const ru=texts(inspect(planCad(row,{plan,quotePrices:{slide:1000}})));
  assert.ok(ru.includes('1 000 ₸'));
  assert.ok(ru.some(t=>t.includes(row.id)));
  assert.ok(ru.some(t=>t.includes('140 м²')));
  const kk=texts(inspect(planCad({...row,lang:'kk'},{plan,quotePrices:null})));
  assert.ok(kk.includes('Дерек жоқ'));
  assert.ok(kk.includes('«Малыш» сырғанағы'));
  assert.ok(kk.some(t=>t.includes('1 000 ₸')));
  assert.ok(!kk.some(t=>t.includes('660 100')));
});

test('walkway outlines reconstruct the connected metre cells, including holes and diagonal corner contacts',()=>{
  const w=6, cells=[0,1,2,6,8,12,13,14,21,22,27,28];
  const rings=pathOutline({cells},w);
  assert.equal(rings.length,3);
  for(let cell=0;cell<w*6;cell++){
    assert.equal(isPaved(rings,cell%w+.5,Math.floor(cell/w)+.5),cells.includes(cell));
  }
});

// Even-odd fill works for both an outer contour and holes in a paving network.
function isPaved(rings,x,y){
  let inside=false;
  for(const ring of rings)for(let i=0;i<ring.length;i++){
    const [a,b]=ring[i],[c,d]=ring[(i+1)%ring.length];
    if((b>y)!==(d>y)&&x<a+(y-b)*(c-a)/(d-b))inside=!inside;
  }
  return inside;
}

test('DXF walkway layer matches the selected gate and every paved cell in planner coordinates',()=>{
  for(const entrance of ['top','right','bottom','left']){
    const example={...plan,entrance},paths=buildLayoutPaths(example,{entrance});
    const {select,value}=inspect(planCad(row,{plan:example,quotePrices:{slide:1000}}));
    const rings=select('LWPOLYLINE','WALKWAYS').map(poly=>{
      assert.equal(value(poly,70),'1');
      const xs=poly.tags.filter(t=>t[0]===10).map(t=>Number(t[1]));
      const ys=poly.tags.filter(t=>t[0]===20).map(t=>example.d-Number(t[1]));
      return xs.map((x,i)=>[x,ys[i]]);
    });
    assert.ok(paths.cells.length&&rings.length);
    assert.ok(rings.every(r=>r.length>=4));
    const cells=new Set(paths.cells);
    for(let i=0;i<example.w*example.d;i++){
      assert.equal(isPaved(rings,i%example.w+.5,Math.floor(i/example.w)+.5),cells.has(i));
    }
    const [marker]=select('CIRCLE','ENTRANCE');
    assert.equal(Number(value(marker,10)),paths.entranceCell.x+.5);
    assert.equal(Number(value(marker,20)),example.d-paths.entranceCell.y-.5);
  }
  const {select}=inspect(planCad(row,{plan:{...plan,items:[]},quotePrices:{}}));
  assert.equal(select('LWPOLYLINE','WALKWAYS').length,0);
  assert.equal(select('CIRCLE','ENTRANCE').length,0);
});
