import {buildLayoutPaths} from '../public/layout-paths.js';
import {pathOutline} from '../public/path-outline.js';
import { bounds, catalogById } from '../public/model.js';

// AutoCAD 2007 ASCII DXF uses UTF-8 for strings. Coordinates are model-space metres.
// Fixed handles name the tables, model/paper spaces and their owning dictionaries.
const model = { name: '*Model_Space', layout: 'Model', record: '17', start: '18', end: '19', layoutId: '1A' };
const paper = { name: '*Paper_Space', layout: 'Layout1', record: '1B', start: '1C', end: '1D', layoutId: '1E' };
const layers = [
  ['0', 7, 25], ['GRID_1M', 8, 9], ['SITE_BOUNDARY', 7, 50],
  ['EQUIPMENT', 140, 40], ['CLEARANCE', 30, 18, 'DASHED'],
  ['LABELS', 7, 18], ['DIMENSIONS', 132, 18], ['SCHEDULE', 7, 18],
  ['WALKWAYS', 32, 30], ['ENTRANCE', 92, 35]
];
const languages = {
  ru: { title: 'План площадки', id: 'Проект', area: 'Площадь участка', size: 'Габариты',
    equipment: 'Оборудование', number: '№', product: 'Модель', body: 'Габариты, м', unit: 'Цена, ₸',
    total: 'Ориентир на оборудование', grid: 'Сетка 1 × 1 м', zones: 'Пунктир — предварительная зона безопасности',
    paths:'Дорожки', entrance:'Вход выделен кружком', reached:'С маршрутом от входа',
    unknown: 'Нет данных', unknownNote: 'Стоимость отдельных позиций в архиве не сохранилась.' },
  kk: { title: 'Алаң жоспары', id: 'Жоба', area: 'Аумақ ауданы', size: 'Өлшемдері',
    equipment: 'Жабдықтар', number: '№', product: 'Үлгі', body: 'Өлшемдері, м', unit: 'Бағасы, ₸',
    total: 'Жабдықтың болжамды құны', grid: 'Тор 1 × 1 м', zones: 'Үзік сызық — алдын ала қауіпсіздік аймағы',
    paths:'Жаяу жолдар', entrance:'Кіреберіс шеңбермен белгіленген', reached:'Кіреберістен жол бар',
    unknown: 'Дерек жоқ', unknownNote: 'Мұрағатта жекелеген жабдықтардың бағасы сақталмаған.' }
};
const decimal = n => Number.isInteger(n) ? n : Number(n.toFixed(5));
const dimensionText = n => String(decimal(n)).replace('.', ',');
const money = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₸';

class Drawing {
  constructor() {
    this.tags = [];
    this.nextHandle = 0x100;
    this.xmin = this.ymin = Infinity;
    this.xmax = this.ymax = -Infinity;
  }
  // Every entity lives directly in model space and inherits its layer's CAD properties.
  entity(type, subclass, layer, ...geometry) {
    this.tags.push(0, type, 5, (this.nextHandle++).toString(16).toUpperCase(), 330, model.record,
      100, 'AcDbEntity', 8, layer, 100, subclass, ...geometry);
  }
  extent(x, y) {
    this.xmin = Math.min(this.xmin, x); this.xmax = Math.max(this.xmax, x);
    this.ymin = Math.min(this.ymin, y); this.ymax = Math.max(this.ymax, y);
  }
  line(layer, x, y, x2, y2) {
    this.entity('LINE', 'AcDbLine', layer, 10, x, 20, y, 30, 0, 11, x2, 21, y2, 31, 0);
    this.extent(x,y); this.extent(x2,y2);
  }
  rectangle(layer, x, y, w, h) {
    this.closedPolyline(layer,[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]);
  }
  closedPolyline(layer,points){
    const vertices=[];
    for(const [x,y] of points){
      vertices.push(10,x,20,y);
      this.extent(x,y);
    }
    this.entity('LWPOLYLINE','AcDbPolyline',layer,90,points.length,70,1,...vertices);
  }
  circle(layer,x,y,r) {
    this.entity('CIRCLE','AcDbCircle',layer,10,x,20,y,30,0,40,r);
    this.extent(x-r,y-r); this.extent(x+r,y+r);
  }
  text(layer, x, y, size, value, rotation=0, centered=false) {
    // Never allow a newline to introduce another DXF group code.
    const safe=String(value).replace(/[\x00-\x1f\x7f]/g,' ').slice(0,240);
    const attrs=[10,x,20,y,30,0,40,size,1,safe,50,rotation,7,'Standard',72,centered?1:0];
    if(centered) attrs.push(11,x,21,y,31,0);
    this.entity('TEXT','AcDbText',layer,...attrs,100,'AcDbText',73,0);
    const w=size*safe.length*.91, left=centered?-w/2:0, right=centered?w/2:w;
    if(rotation===90){this.extent(x-size,y+left);this.extent(x,y+right)}
    else{this.extent(x+left,y);this.extent(x+right,y+size)}
  }
}

// Classify each edge of the 1 m lattice exactly once. Both cells occupied is a
// grid edge. Exactly one occupied is a perimeter edge, including cut-outs.
// A run ends when its side changes, so diagonal corner contacts are preserved.
function drawSite(drawing, plan) {
  const holes=new Set(plan.holes);
  const occupied=(x,y)=>x>=0&&y>=0&&x<plan.w&&y<plan.d&&!holes.has(y*plan.w+x);
  for(const vertical of [false,true]){
    const rows=vertical?plan.w:plan.d, columns=vertical?plan.d:plan.w;
    for(let row=0;row<=rows;row++){
      let start=0, run=0;
      for(let col=0;col<=columns;col++){
        const a=col<columns&&(vertical?occupied(row-1,col):occupied(col,row-1));
        const b=col<columns&&(vertical?occupied(row,col):occupied(col,row));
        const next=Number(a)+2*Number(b);
        if(next===run)continue;
        if(run){
          const layer=run===3?'GRID_1M':'SITE_BOUNDARY';
          if(vertical)drawing.line(layer,row,plan.d-start,row,plan.d-col);
          else drawing.line(layer,start,plan.d-row,col,plan.d-row);
        }
        run=next;start=col;
      }
    }
  }
}

function drawDimensions(drawing,plan,h) {
  const layer='DIMENSIONS', offset=4.2*h, tick=.55*h;
  drawing.line(layer,0,-offset,plan.w,-offset);
  for(const x of [0,plan.w]){
    drawing.line(layer,x,-.35*h,x,-offset-h);
    drawing.line(layer,x-tick,-offset-tick,x+tick,-offset+tick);
  }
  drawing.text(layer,plan.w/2,-offset+.65*h,h,plan.w+' м',0,true);
  drawing.line(layer,-offset,0,-offset,plan.d);
  for(const y of [0,plan.d]){
    drawing.line(layer,-.35*h,y,-offset-h,y);
    drawing.line(layer,-offset-tick,y-tick,-offset+tick,y+tick);
  }
  drawing.text(layer,-offset-.65*h,plan.d/2,h,plan.d+' м',90,true);
}

function drawEquipment(drawing,plan,language,quotePrices,h) {
  const rows=[];
  for(const [i,item] of plan.items.entries()){
    const {body,zone}=bounds(item),product=catalogById(item.productId);
    for(const [layer,r] of [['CLEARANCE',zone],['EQUIPMENT',body]]){
      drawing.rectangle(layer,r.x,plan.d-r.y-r.d,r.w,r.d);
    }
    const radius=Math.min(.32,Math.max(.16,h*.95)),markerX=body.x+body.w/2;
    const markerY=plan.d-body.y+radius*1.2;
    drawing.line('LABELS',markerX,plan.d-body.y,markerX,markerY-radius);
    drawing.circle('LABELS',markerX,markerY,radius);
    drawing.text('LABELS',markerX,markerY-radius*.45,radius*.9,String(i+1),0,true);
    const price=quotePrices?.[item.productId];
    rows.push({index:i+1,name:product.name[language],size:dimensionText(body.w)+' × '+dimensionText(body.d),
      amount:Number.isSafeInteger(price)&&price>=0?price:null});
  }
  return rows;
}

function drawSchedule(drawing,row,plan,rows,h,copy,paths) {
  const layer='SCHEDULE',x=plan.w+6*h, top=plan.d;
  drawing.text(layer,0,top+2.5*h,1.65*h,'Universal Cut Taraz / '+copy.title);
  const rowHeight=2.7*h;
  drawing.text(layer,x,top,h*1.35,copy.equipment);
  drawing.text(layer,x,top-rowHeight,h,copy.id+' № '+row.id);
  drawing.text(layer,x,top-rowHeight*2,h,copy.size+' '+plan.w+' × '+plan.d+' м');
  drawing.text(layer,x,top-rowHeight*3,h,copy.area+' '+(plan.w*plan.d-plan.holes.length)+' м²');
  const columns=[x,x+4*h,x+34*h,x+56*h],right=x+79*h;
  const header=top-4.7*rowHeight;
  const rule=y=>drawing.line(layer,x,y,right,y);
  rule(header+h*1.55);
  [copy.number,copy.product,copy.body,copy.unit].forEach((label,i)=>drawing.text(layer,columns[i],header,h,label));
  rule(header-h*.65);
  let y=header;
  for(const entry of rows){
    y-=rowHeight;
    const values=[entry.index,entry.name,entry.size,entry.amount===null?copy.unknown:money(entry.amount)];
    values.forEach((value,i)=>drawing.text(layer,columns[i],y,h,value));
  }
  rule(y-.8*h);
  y-=1.5*rowHeight;
  drawing.text(layer,x,y,1.12*h,copy.total+'  '+money(row.equipment_total));
  if(rows.some(entry=>entry.amount===null)){y-=rowHeight;drawing.text(layer,x,y,h,copy.unknownNote)}
  drawing.text(layer,x,y-rowHeight*1.5,h,copy.grid);
  drawing.text(layer,x,y-rowHeight*2.5,h,copy.zones);
  if(paths?.cells.length)drawing.text(layer,x,y-rowHeight*3.5,h,'WALKWAYS · '+copy.paths+' · '+paths.lengthM+' м · '+paths.areaM2+' м²');
  if(paths?.entranceCell)drawing.text(layer,x,y-rowHeight*4.5,h,'ENTRANCE · '+copy.entrance);
  if(paths?.unreachableIds.length)drawing.text(layer,x,y-rowHeight*5.5,h,copy.reached+' '+paths.destinations.length+' / '+plan.items.length);
}

function documentTags(drawing) {
  const out=[],add=(...tags)=>out.push(...tags);
  const section=(name,body)=>{add(0,'SECTION',2,name);body();add(0,'ENDSEC')};
  const table=(name,handle,count,body)=>{
    add(0,'TABLE',2,name,5,handle,330,'0',100,'AcDbSymbolTable',70,count);
    if(name==='DIMSTYLE')add(100,'AcDbDimStyleTable');
    body();add(0,'ENDTAB');
  };
  const record=(type,handle,owner,kind,...tags)=>add(0,type,5,handle,330,owner,100,'AcDbSymbolTableRecord',100,kind,...tags);
  const {xmin,ymin,xmax,ymax}=drawing;
  section('HEADER',()=>{
    add(9,'$ACADVER',1,'AC1021',9,'$HANDSEED',5,drawing.nextHandle.toString(16).toUpperCase(),
      9,'$INSBASE',10,0,20,0,30,0,9,'$EXTMIN',10,xmin,20,ymin,30,0,9,'$EXTMAX',10,xmax,20,ymax,30,0,
      9,'$LIMMIN',10,xmin,20,ymin,9,'$LIMMAX',10,xmax,20,ymax,9,'$INSUNITS',70,6,
      9,'$MEASUREMENT',70,1,9,'$LUNITS',70,2,9,'$LUPREC',70,3,9,'$TILEMODE',70,1);
  });
  section('TABLES',()=>{
    table('VPORT','8',1,()=>record('VPORT','23','8','AcDbViewportTableRecord',2,'*Active',70,0,
      10,0,20,0,11,1,21,1,12,(xmin+xmax)/2,22,(ymin+ymax)/2,13,0,23,0,14,1,24,1,15,1,25,1,
      16,0,26,0,36,1,17,0,27,0,37,0,40,Math.max(ymax-ymin,(xmax-xmin)/1.4)*1.15,41,1.4,
      42,50,43,0,44,0,50,0,51,0,71,0,72,100,73,1,74,0,75,0,76,0,77,0,78,0));
    table('LTYPE','2',4,()=>{
      for(const [i,name] of ['ByBlock','ByLayer','Continuous','DASHED'].entries()){
        const dashed=name==='DASHED';
        record('LTYPE',(0x30+i).toString(16),'2','AcDbLinetypeTableRecord',2,name,70,0,3,'',72,65,
          73,dashed?2:0,40,dashed?.48:0);
        if(dashed)add(49,.32,74,0,49,-.16,74,0);
      }
    });
    table('LAYER','1',layers.length,()=>{
      for(const [i,[name,color,weight,linetype]] of layers.entries()){
        record('LAYER',(0x40+i).toString(16),'1','AcDbLayerTableRecord',2,name,70,0,62,color,6,linetype||'Continuous',370,weight);
      }
    });
    table('STYLE','5',1,()=>record('STYLE','29','5','AcDbTextStyleTableRecord',2,'Standard',70,0,40,0,41,1,50,0,71,0,42,.25,3,'arial.ttf',4,''));
    table('VIEW','7',0,()=>{});
    table('UCS','6',0,()=>{});
    table('APPID','3',1,()=>record('APPID','2A','3','AcDbRegAppTableRecord',2,'ACAD',70,0));
    table('DIMSTYLE','4',1,()=>add(0,'DIMSTYLE',105,'2B',330,'4',100,'AcDbSymbolTableRecord',100,'AcDbDimStyleTableRecord',2,'Standard',70,0,340,'29'));
    table('BLOCK_RECORD','9',2,()=>{
      for(const space of [model,paper])record('BLOCK_RECORD',space.record,'9','AcDbBlockTableRecord',2,space.name,340,space.layoutId,70,0,280,1,281,0);
    });
  });
  section('BLOCKS',()=>{
    for(const space of [model,paper]){
      add(0,'BLOCK',5,space.start,330,space.record,100,'AcDbEntity',8,'0',100,'AcDbBlockBegin',
        2,space.name,70,0,10,0,20,0,30,0,3,space.name,1,'');
      add(0,'ENDBLK',5,space.end,330,space.record,100,'AcDbEntity',8,'0',100,'AcDbBlockEnd');
    }
  });
  // Push tags one by one: spreading a large irregular site's edges can exceed the JS call stack.
  section('ENTITIES',()=>{for(const tag of drawing.tags)out.push(tag)});
  section('OBJECTS',()=>{
    add(0,'DICTIONARY',5,'A',330,'0',100,'AcDbDictionary',281,1,3,'ACAD_GROUP',350,'C',3,'ACAD_LAYOUT',350,'D');
    add(0,'DICTIONARY',5,'C',330,'A',100,'AcDbDictionary',281,1);
    add(0,'DICTIONARY',5,'D',330,'A',100,'AcDbDictionary',281,1,3,'Model',350,model.layoutId,3,'Layout1',350,paper.layoutId);
    for(const [index,space] of [model,paper].entries()){
      add(0,'LAYOUT',5,space.layoutId,330,'D',100,'AcDbPlotSettings',1,'',4,'A3',6,'',
        40,0,41,0,42,0,43,0,44,420,45,297,46,0,47,0,48,0,49,0,140,0,141,0,142,1,143,1,
        70,index===0?1024:0,72,1,73,0,74,5,7,'',75,16,76,0,77,2,78,300,147,1,
        100,'AcDbLayout',1,space.layout,70,1,71,index,10,xmin,20,ymin,11,xmax,21,ymax,
        12,0,22,0,32,0,14,xmin,24,ymin,34,0,15,xmax,25,ymax,35,0,
        146,0,13,0,23,0,33,0,16,1,26,0,36,0,17,0,27,1,37,0,76,0,330,space.record);
    }
  });
  add(0,'EOF');
  return out;
}

export function planCad(row,{plan,quotePrices}) {
  const drawing=new Drawing(), language=row.lang==='kk'?'kk':'ru';
  const height=Math.max(.16,Math.min(.47,Math.max(plan.w,plan.d)*.014));
  drawSite(drawing,plan);
  const paths=plan.items.length?buildLayoutPaths(plan,{entrance:plan.entrance??'top'}):null;
  for(const ring of pathOutline(paths,plan.w)){
    drawing.closedPolyline('WALKWAYS',ring.map(([x,y])=>[x,plan.d-y]));
  }
  if(paths?.entranceCell){
    const {x,y}=paths.entranceCell;
    drawing.circle('ENTRANCE',x+.5,plan.d-y-.5,.3);
  }
  drawDimensions(drawing,plan,height);
  const rows=drawEquipment(drawing,plan,language,quotePrices,height);
  drawSchedule(drawing,row,plan,rows,height,languages[language],paths);
  const ascii=documentTags(drawing).map(tag=>typeof tag==='number'?decimal(tag):tag).join('\r\n')+'\r\n';
  return new TextEncoder().encode(ascii);
}
