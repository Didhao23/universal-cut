import {buildLayoutPaths} from '../public/layout-paths.js';
import {pathOutline} from '../public/path-outline.js';
import {bounds,catalogById} from '../public/model.js';
import {ink,raster} from './plan-raster.js';

const copy={
 ru:{title:'План площадки',request:'Заявка',size:'Габариты участка',net:'Площадь участка',cut:'Вырезы',count:'Позиций',cost:'Ориентир на оборудование',
    legend:'Условные обозначения',foot:'Оборудование',zone:'Зона безопасности',void:'Исключённая область',grid:'Сетка 1 × 1 м',walk:'Дорожки',entry:'Вход',reached:'С маршрутом от входа',table:'Спецификация оборудования',
    item:'Оборудование / артикул',dimensions:'Д × Ш, м',xy:'X / Y, м',angle:'Поворот',price:'Цена, ₸',total:'Итого за оборудование',axis:'Координаты от верхнего левого угла. X вправо, Y вниз.',
    note:'Предварительный план. Зоны и монтаж уточняются по паспортам изделий.'},
 kk:{title:'Алаң жоспары',request:'Өтінім',size:'Учаске өлшемдері',net:'Учаске ауданы',cut:'Ойықтар',count:'Жабдық саны',cost:'Жабдықтың болжамды құны',
    legend:'Шартты белгілер',foot:'Жабдық',zone:'Қауіпсіздік аймағы',void:'Алынып тасталған аймақ',grid:'Тор 1 × 1 м',walk:'Жаяу жолдар',entry:'Кіреберіс',reached:'Кіреберістен жол бар',table:'Жабдықтар тізімі',
    item:'Жабдық / артикул',dimensions:'Ұ × Е, м',xy:'X / Y, м',angle:'Бұрылыс',price:'Бағасы, ₸',total:'Жабдықтың жалпы құны',axis:'Координаттар жоғарғы сол жақ бұрыштан беріледі. X оңға, Y төмен.',
    note:'Алдын ала жоспар. Аймақтар мен орнату шарттары бұйымдардың паспорттары бойынша нақтыланады.'}
};
const numeric=value=>String(value).replace('.',',');
const money=value=>new Intl.NumberFormat('ru-KZ').format(value).replace(/[\u00a0\u202f]/g,' ');
const dims=(w,d)=>numeric(w)+' × '+numeric(d);

function drawField(c,p,paths){
  const s=Math.min(670/p.w,565/p.d);
  const x0=Math.round(119+(670-p.w*s)/2),y0=Math.round(245+(565-p.d*s)/2);
  const X=x=>x0+x*s,Y=y=>y0+y*s;
  const holes=new Set(p.holes);
  const present=(x,y)=>x>=0&&x<p.w&&y>=0&&y<p.d&&!holes.has(y*p.w+x);
  for(const run of paths?.runs??[])c.rect(X(run.x),Y(run.y),run.w*s,s,ink.path);
  for(let x=0;x<=p.w;x++)c.line(X(x),y0,X(x),Y(p.d),x%5?ink.grid:ink.major);
  for(let y=0;y<=p.d;y++)c.line(x0,Y(y),X(p.w),Y(y),y%5?ink.grid:ink.major);
  for(const ring of pathOutline(paths,p.w)){
    for(let i=0;i<ring.length;i++){
      const [x,y]=ring[i],[a,b]=ring[(i+1)%ring.length];
      c.line(X(x),Y(y),X(a),Y(b),ink.pathEdge);
    }
  }
  for(let y=0;y<p.d;y++){
    for(let x=0;x<p.w;){
      if(present(x,y)){x++;continue;}
      const start=x;while(x<p.w&&!present(x,y))x++;
      c.rect(X(start),Y(y),s*(x-start),s,ink.cut);
    }
  }
  // Trace the edges actually bounding usable land, including concave outlines and cutouts.
  for(let y=0;y<=p.d;y++){
    for(let x=0;x<p.w;){
      if(present(x,y)===present(x,y-1)){x++;continue;}
      const start=x;while(x<p.w&&present(x,y)!==present(x,y-1))x++;
      c.line(X(start),Y(y),X(x),Y(y),ink.dark,2);
    }
  }
  for(let x=0;x<=p.w;x++){
    for(let y=0;y<p.d;){
      if(present(x,y)===present(x-1,y)){y++;continue;}
      const start=y;while(y<p.d&&present(x,y)!==present(x-1,y))y++;
      c.line(X(x),Y(start),X(x),Y(y),ink.dark,2);
    }
  }
  // Label rectangular cutouts directly. Other shapes retain their full contour on the metre grid.
  const unexplored=new Set(holes);
  for(const first of unexplored){
    const pending=[first];unexplored.delete(first);
    let count=0,minX=p.w,minY=p.d,maxX=0,maxY=0;
    while(pending.length){
      const cell=pending.pop(),x=cell%p.w,y=Math.floor(cell/p.w);
      minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);count++;
      const adjacent=[];
      if(x>0)adjacent.push(cell-1);if(x+1<p.w)adjacent.push(cell+1);
      if(y>0)adjacent.push(cell-p.w);if(y+1<p.d)adjacent.push(cell+p.w);
      for(const next of adjacent)if(unexplored.delete(next))pending.push(next);
    }
    const w=maxX-minX+1,d=maxY-minY+1,label=dims(w,d)+' м';
    if(count===w*d && w*s>=c.measure(label,15)+8 && d*s>=25){
      c.text(X(minX+w/2),Y(minY+d/2)+5,label,15,ink.muted,{bg:ink.cut,align:'center'});
    }
  }
  // Overall dimensions refer to the editable field's full bounding rectangle.
  const top=y0-23,left=x0-23;
  c.line(x0,top,X(p.w),top,ink.muted);
  for(const x of [x0,X(p.w)]){c.line(x,top-5,x,y0-3,ink.muted);c.line(x-4,top+4,x+4,top-4,ink.muted);}
  c.text((x0+X(p.w))/2,top-8,p.w+' м',20,ink.dark,{align:'center'});
  c.line(left,y0,left,Y(p.d),ink.muted);
  for(const y of [y0,Y(p.d)]){c.line(left-5,y,x0-4,y,ink.muted);c.line(left-4,y+4,left+4,y-4,ink.muted);}
  c.text(left-8,(y0+Y(p.d))/2+6,p.d+' м',18,ink.dark,{align:'right'});
  for(let x=0;x<=p.w;x+=5)c.text(X(x),Y(p.d)+20,x,13,ink.muted,{align:'center'});
  for(let y=0;y<=p.d;y+=5)c.text(X(p.w)+7,Y(y)+4,y,13,ink.muted);
  if(paths?.entranceCell){
    const x=X(paths.entranceCell.x+.5),y=Y(paths.entranceCell.y+.5);
    const r=Math.max(4,Math.min(8,Math.floor(s*.32)));
    c.circle(x,y,r,ink.paper);c.circle(x,y,r-1,ink.entrance);
  }
  const markers=[];
  for(const [i,item] of p.items.entries()){
    const {body,zone}=bounds(item);
    c.dashed(X(zone.x),Y(zone.y),zone.w*s,zone.d*s,ink.green);
    c.rect(X(body.x),Y(body.y),Math.max(2,body.w*s),Math.max(2,body.d*s),ink.body);
    c.box(X(body.x),Y(body.y),Math.max(2,body.w*s),Math.max(2,body.d*s),ink.dark);
    const x=X(body.x+body.w/2),y=Y(body.y+body.d/2);
    markers.push({n:i+1,x,y});
  }
  const radius=p.items.length>22?9:12,occupied=[];
  for(const m of markers){
    const candidates=[[15,-17],[-15,-17],[16,17],[-16,17],[28,0],[-28,0],[0,-30],[0,30],[30,-25],[-30,25]];
    const choices=candidates.map(([dx,dy])=>({x:Math.max(x0+radius,Math.min(X(p.w)-radius,m.x+dx)),y:Math.max(y0+radius,Math.min(Y(p.d)-radius,m.y+dy))}));
    const pos=choices.find(a=>occupied.every(b=>Math.hypot(a.x-b.x,a.y-b.y)>2*radius+2))||choices[0];
    occupied.push(pos);c.line(m.x,m.y,pos.x,pos.y,ink.blue);c.circle(pos.x,pos.y,radius,ink.blue);
    c.text(pos.x,pos.y+(radius===9?4:5),m.n,radius===9?12:15,ink.paper,{bg:ink.blue,align:'center'});
  }
}

export async function planImage(row,{plan,quotePrices}){
  const lang=row.lang==='kk'?'kk':'ru',t=copy[lang],width=1280,tableY=946,rowH=55;
  const bottom=tableY+45+rowH*plan.items.length,height=bottom+127;
  const c=await raster(width,height);
  c.text(52,55,'UNIVERSAL CUT TARAZ',24,ink.blue);
  c.text(1228,55,t.request+'  '+row.id,19,ink.muted,{align:'right'});
  c.text(50,130,t.title,53);
  const owner=[row.project===t.title?'':row.project,row.name].filter(Boolean).join('  ·  ');
  if(owner)c.text(54,165,owner,22,ink.muted,{maxWidth:1170});
  c.line(52,184,1228,184,ink.dark,2);
  const paths=plan.items.length?buildLayoutPaths(plan,{entrance:plan.entrance??'top'}):null;
  drawField(c,plan,paths);
  c.line(854,216,854,829,ink.major);
  const brief=[
    [t.size,dims(plan.w,plan.d)+' м'],[t.net,money(plan.w*plan.d-plan.holes.length)+' м²'],
    [t.cut,money(plan.holes.length)+' м²'],[t.count,String(plan.items.length)],
    [t.cost,money(row.equipment_total)+' ₸']
  ];
  for(const [i,[label,value]] of brief.entries()){
    const y=238+i*76;
    c.text(884,y,label,18,ink.muted,{maxWidth:341});c.text(883,y+37,value,33,i===4?ink.blue:ink.dark,{maxWidth:341});
  }
  c.line(884,625,1228,625,ink.major);
  c.text(884,666,t.legend,23,ink.dark,{maxWidth:341});
  const legend=[t.foot,t.zone,t.void,t.grid];
  if(paths?.cells.length)legend.push(t.walk+' · '+paths.lengthM+' м · '+paths.areaM2+' м²');
  if(paths?.entranceCell)legend.push(t.entry);
  for(const [i,label] of legend.entries()){
    const y=696+i*26;
    if(i===0){c.rect(885,y-12,28,12,ink.body);c.box(885,y-12,28,12,ink.dark);}
    if(i===1)c.dashed(885,y-13,28,14,ink.green);
    if(i===2){c.rect(885,y-13,28,14,ink.cut);c.line(885,y-13,913,y-13,ink.dark);}
    if(i===3){c.box(885,y-13,28,15,ink.major);c.line(899,y-13,899,y+2,ink.major);c.line(885,y-5,913,y-5,ink.major);}
    if(label===t.entry)c.circle(899,y-6,6,ink.entrance);
    else if(i===4){c.rect(885,y-12,28,12,ink.path);c.box(885,y-12,28,12,ink.pathEdge);}
    c.text(925,y,label,17,ink.muted,{maxWidth:302});
  }
  c.text(52,875,t.axis,18,ink.muted,{maxWidth:767});
  if(paths?.unreachableIds.length)c.text(1228,875,t.reached+' '+paths.destinations.length+' / '+plan.items.length,18,ink.dark,{align:'right',maxWidth:389});
  c.line(52,897,1228,897,ink.dark,2);
  c.text(52,934,t.table,30);
  c.rect(52,tableY,1176,44,ink.light);
  const columns=[[69,'№'],[130,t.item],[588,t.dimensions],[800,t.xy],[945,t.angle]];
  for(const [x,caption] of columns)c.text(x,tableY+28,caption,17,ink.muted,{bg:ink.light});
  c.text(1208,tableY+28,t.price,17,ink.muted,{bg:ink.light,align:'right'});
  for(const [i,item] of plan.items.entries()){
    const product=catalogById(item.productId),y=tableY+45+i*rowH;
    c.text(69,y+34,i+1,19,ink.blue);
    const name=product.name[lang],nameWidth=c.measure(name,20);
    const nameSize=nameWidth>440?Math.floor(20*440/nameWidth):20;
    c.text(130,y+23,name,nameSize,ink.dark,{maxWidth:440});
    c.text(130,y+43,product.sku,14,ink.muted,{maxWidth:440});
    c.text(588,y+34,dims(product.w,product.d),19);
    c.text(800,y+34,numeric(item.x)+' / '+numeric(item.y),19);
    c.text(945,y+34,item.r+'°',19);
    const price=quotePrices?.[item.productId];
    c.text(1208,y+34,Number.isFinite(price)?money(price):'—',20,ink.dark,{align:'right'});
    c.line(52,y+rowH-1,1228,y+rowH-1,ink.grid);
  }
  c.text(52,bottom+46,t.total,25);c.text(1228,bottom+47,money(row.equipment_total)+' ₸',32,ink.blue,{align:'right'});
  c.line(52,bottom+68,1228,bottom+68,ink.major);
  c.text(52,bottom+101,t.note,17,ink.muted,{maxWidth:1176});
  return c.png();
}
