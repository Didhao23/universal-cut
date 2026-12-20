// Candidate geometry is computed from the same catalogue envelopes used by the
// final, independent validatePlan check. All searches are deterministic.
import {placementCatalog as CATALOG, catalogById, bounds, validatePlan, estimate, MAX_ITEMS} from './model.js';
import {absentFrom, linkedKitRule, planVariants} from './layout-variants.js';
import {buildLayoutPaths, choosePathEntrance as chooseGate} from './layout-paths.js';

const fraction = (n, d) => d ? n / d : 0;
const unit = n => Math.max(0, Math.min(1,n));
const round = n => Math.round(n * 1e6) / 1e6;
const rotations = [0, 90, 180, 270];
export function seatsForActivityZones(children,sport) {
  return Number(children>0)+Number(sport>0);
}
// Only implicit recommendations use these limits. A prescribed list can
// contain any number of suitably spaced units up to the overall project limit.
export function canRecommendModel(product,skuCount,groupCount,siteArea) {
  const group=product.activityGroup;
  if(group==='seating')return groupCount<(siteArea>=1000?4:2);
  if(group==='sandbox'||group==='swing')return groupCount<2;
  return skuCount<1 && groupCount<2;
}
const priorityWeights = {
  balanced:{variety:14, quantity:9, mix:8, rectangle:0, free:2, connected:9, zoning:24, spacing:9, grouping:15, approach:10},
  variety:{variety:33, quantity:12, mix:6, rectangle:0, free:1, connected:7, zoning:16, spacing:7, grouping:10, approach:8},
  open:{variety:5, quantity:3, mix:5, rectangle:38, free:13, connected:7, zoning:9, spacing:3, grouping:9, approach:8}
};

function layoutOptions(plan, user) {
  const mode=user.mode==='rearrange'?'rearrange':'add';
  const priority=Object.hasOwn(priorityWeights,user.priority)?user.priority:'balanced';
  const side=user.entrance??plan.entrance;
  const entrance=['top','right','bottom','left'].includes(side)?side:'top';
  const category=['play','sport'].includes(user.category)?user.category:'all';
  const budget=user.budget==null?Infinity:user.budget;
  const requested=Array.isArray(user.ids)?user.ids.filter(id=>catalogById(id)).slice(0,MAX_ITEMS):null;
  const limit=Math.max(0,Math.min(MAX_ITEMS-plan.items.length,Number.isInteger(user.limit)?user.limit:requested?.length??MAX_ITEMS));
  const zoning={},provided=user.zoning??{};
  for(const group of ['quiet','active','sport']){
    zoning[group]=['center','edge','corner'].includes(provided[group])?provided[group]:'auto';
  }
  zoning.seating=['nearQuiet','nearSport','both'].includes(provided.seating)?provided.seating:'auto';
  const variant=Number.isSafeInteger(user.variant)&&user.variant>0?user.variant:0;
  const excluded=Array.isArray(user.excludedLayouts)?user.excludedLayouts.filter(s=>typeof s==='string'&&s.length<=3000).slice(-40):[];
  const originalRequested=Array.isArray(user.originalRequestedIds)?user.originalRequestedIds.filter(id=>catalogById(id)).slice(0,MAX_ITEMS):null;
  const variantPolicy=user.variantPolicy;
  return {mode,priority,entrance,category,budget,limit,requested,originalRequested,variantPolicy,zoning,variant,excluded};

}

function rect(zone) {
  const right=round(zone.x+zone.w), bottom=round(zone.y+zone.d);
  return {x:zone.x,y:zone.y,right,bottom,x0:Math.floor(zone.x),y0:Math.floor(zone.y),x1:Math.ceil(right),y1:Math.ceil(bottom)};
}
function fixture(item) {
  const shape=rect(bounds(item).zone);
  return {...shape,cx:(shape.x+shape.right)/2,cy:(shape.y+shape.bottom)/2,item,product:catalogById(item.productId)};
}
export function layoutSignature(plan) {
  return plan.items.map(p=>[p.productId,p.x,p.y,p.r].join('/')).sort().join('|');
}
function role(product) {
  if(product.category==='sport')return 'sport';
  if(product.category==='rest')return 'seating';
  return product.activityGroup==='sandbox'||product.activityGroup==='sensoryPlay'?'quiet':'active';
}
function overlaps(a,b) {return a.x<b.right && b.x<a.right && a.y<b.bottom && b.y<a.bottom;}
function gap(a,b) {
  const x=Math.max(0,a.x-b.right,b.x-a.right),y=Math.max(0,a.y-b.bottom,b.y-a.bottom);
  return x&&y?Math.hypot(x,y):x+y;
}
function blockedMask(w,base,placed) {
  const mask=base.slice();
  for (const p of placed) for(let y=p.y0;y<p.y1;y++) mask.fill(1,y*w+p.x0,y*w+p.x1);
  return mask;
}
const dx=[0,1,0,-1],dy=[-1,0,1,0];
function flood(w,h,mask,start,parents=null) {
  const seen=new Uint8Array(w*h), queue=new Int32Array(w*h);
  if(start<0||mask[start])return {seen,count:0};
  let head=0,count=1;queue[0]=start;seen[start]=1;
  while(head<count) {
    const i=queue[head++],x=i%w,y=Math.floor(i/w);
    for(let k=0;k<4;k++) {
      const nx=x+dx[k],ny=y+dy[k],n=ny*w+nx;
      if(nx<0||ny<0||nx>=w||ny>=h||seen[n]||mask[n])continue;
      seen[n]=1;queue[count++]=n;if(parents)parents[n]=i;
    }
  }
  return {seen,count};
}

function prefix(w,h,mask) {
  const stride=w+1, sums=new Uint16Array(stride*(h+1));
  for(let y=0;y<h;y++){
    let row=0;
    for(let x=0;x<w;x++){
      row+=mask[y*w+x];sums[(y+1)*stride+x+1]=sums[y*stride+x+1]+row;
    }
  }
  return b=>sums[b.y1*stride+b.x1]-sums[b.y1*stride+b.x0]-sums[b.y0*stride+b.x1]+sums[b.y0*stride+b.x0];
}

function largestRectangle(w,h,seen) {
  // Monotone histogram stack finds a largest axis-aligned open grid rectangle.
  const heights=new Int16Array(w+1),stack=new Int16Array(w+1);
  let best={x:0,y:0,w:0,d:0,area:0};
  for(let y=0;y<h;y++){
    let size=0;
    for(let x=0;x<w;x++) heights[x]=seen[y*w+x]?heights[x]+1:0;
    for(let x=0;x<=w;x++){
      while(size && heights[stack[size-1]]>heights[x]){
        const depth=heights[stack[--size]],left=size?stack[size-1]+1:0,width=x-left,area=width*depth;
        if(area>best.area || area===best.area&&Math.min(width,depth)>Math.min(best.w,best.d)) best={x:left,y:y-depth+1,w:width,d:depth,area};
      }
      stack[size++]=x;
    }
  }
  return best;
}

function reaches(w,h,seen,b) {
  for(let x=b.x0;x<b.x1;x++) if(b.y0>0&&seen[(b.y0-1)*w+x]||b.y1<h&&seen[b.y1*w+x]) return true;
  for(let y=b.y0;y<b.y1;y++) if(b.x0>0&&seen[y*w+b.x0-1]||b.x1<w&&seen[y*w+b.x1]) return true;
  return false;
}
function cell(i,w){return i<0?null:{x:i%w,y:Math.floor(i/w)};}
function pathToCore(w,h,gate,mask,rectangle) {
  if(!rectangle.area || gate<0)return [];
  const parent=new Int32Array(w*h); parent.fill(-1);flood(w,h,mask,gate,parent);
  let i=(rectangle.y+Math.floor((rectangle.d-1)/2))*w+rectangle.x+Math.floor((rectangle.w-1)/2);
  const path=[];
  while(i!==-1){path.push(cell(i,w));if(i===gate)break;i=parent[i];}
  return path.reverse();
}

function prepareField(plan,opt,lockedItems=opt.mode==='add'?plan.items:[]) {
  const {w,d:h}=plan, base=new Uint8Array(w*h);
  for(const hole of plan.holes)base[hole]=1;
  const fixed=lockedItems.map(fixture),fixedIds=new Set(lockedItems.map(item=>item.id));
  const initial=blockedMask(w,base,fixed);
  // A pin chosen on a previous proposal must preserve the entrance from
  // that proposal even if it changes which boundary segment is widest.
  const canonicalMask=lockedItems.length===(opt.mode==='add'?plan.items.length:0)?initial:
    blockedMask(w,base,opt.mode==='add'?plan.items.map(fixture):[]);
  const preferred=chooseGate(w,h,base,opt.entrance,canonicalMask);
  const gate=preferred>=0&&!initial[preferred]?preferred:chooseGate(w,h,base,opt.entrance,initial);
  const connected=flood(w,h,initial,gate);
  const core=largestRectangle(w,h,connected.seen);
  const routeMask=new Uint8Array(w*h);
  for(const p of pathToCore(w,h,gate,initial,core))routeMask[p.y*w+p.x]=1;
  return {w,h,holes:plan.holes,base,gate,availableArea:connected.count,targets:zoneTargets(opt.zoning),gatePoint:cell(gate,w), area:w*h-plan.holes.length, fixed,fixedIds, initialReachable:connected.seen,containsHole:prefix(w,h,base),routeCost:prefix(w,h,routeMask),positions:new Map(),feasible:new Map()};
}

// Per-fixture circulation and shared open space are estimates for choosing a
// programme size. The actual placement separately validates exact clearances.
function capacityFor(field,plan,opt){
  const open=opt.priority==='open',margin=open?3.5:2.5;
  const models=CATALOG.filter(p=>opt.category==='all'||p.category===opt.category);
  const allocation=p=>{
    const b=bounds({productId:p.id,r:0,x:0,y:0}).zone;
    return Math.ceil(b.w+margin)*Math.ceil(b.d+margin);
  };
  // A catalogue can list a hundred sizes of one workout system. Base the
  // capacity estimate on typical activities that can actually fit the plot.
  const activities=new Map();
  for(const model of models){
    if(!fitsSomewhere(field,model.id))continue;
    if(!activities.has(model.activityGroup))activities.set(model.activityGroup,[]);
    activities.get(model.activityGroup).push(model);
  }
  const typical=[...activities.values()].map(group=>group.sort((a,b)=>allocation(a)-allocation(b))[Math.floor((group.length-1)/2)]);
  const meanEnvelope=typical.reduce((sum,p)=>sum+zoneArea(p),0)/Math.max(1,typical.length);
  const meanAllocation=typical.reduce((total,p)=>total+allocation(p),0)/Math.max(1,typical.length);
  const slots=MAX_ITEMS-plan.items.length;
  let space=field.availableArea;
  for(const fixed of field.fixed){
    if(reaches(field.w,field.h,field.initialReachable,fixed)){
      const occupied=(fixed.x1-fixed.x0)*(fixed.y1-fixed.y0);
      space-=Math.max(0,allocation(fixed.product)-occupied);
    }
  }
  const fraction=open?.42:opt.priority==='variety'?.95:.90;
  let target=Math.min(slots,Math.max(0,meanAllocation?Math.round(space*fraction/meanAllocation):0));
  if(!target&&!plan.items.length&&space>0&&typical.length)target=1;
  return {target,lower:target?Math.max(1,Math.floor(target*.85)):0,
    upper:target?Math.min(slots,Math.ceil(target*1.12)):0,
    availableArea:field.availableArea,meanEnvelope:round(meanEnvelope)};
}
export function suggestedLayoutSize(plan,user={}){
  if(!validatePlan(plan).ok)throw new RangeError('Invalid plan');
  const opt=layoutOptions(plan,{...user,mode:'add'});
  return capacityFor(prepareField(plan,opt),plan,opt);
}

function fitsSomewhere(field,id){
  if(!field.feasible.has(id))field.feasible.set(id,placements(field,id,true).length>0);
  return field.feasible.get(id);
}

function placements(field,id,firstOnly=false) {
  if(field.positions.has(id))return field.positions.get(id);
  const result=[],variants=new Set();
  const {w,h,gatePoint:gate}=field;
  for(const r of rotations){
    const origin=bounds({productId:id,r,x:0,y:0}).zone;
    const signature=[origin.x,origin.y,origin.w,origin.d].join('/');
    if(variants.has(signature))continue;variants.add(signature);
    for(let y=Math.ceil(-origin.y);round(y+origin.y+origin.d)<=h;y++) for(let x=Math.ceil(-origin.x);round(x+origin.x+origin.w)<=w;x++){
      const b=rect({...origin,x:round(x+origin.x),y:round(y+origin.y)});
      if(field.containsHole(b)||field.fixed.some(f=>overlaps(b,f))||!reaches(w,h,field.initialReachable,b))continue;
      if(gate && gate.x>=b.x0&&gate.x<b.x1&&gate.y>=b.y0&&gate.y<b.y1)continue;
      if(firstOnly)return [b];
      const cx=(b.x+b.right)/2, cy=(b.y+b.bottom)/2;
      result.push({...b,atX:x,atY:y,r,cx,cy, edge:Math.min(b.x,b.y,w-b.right,h-b.bottom),
        routeCost:field.routeCost(b), sector:Math.min(2,Math.floor(3*cx/w))+3*Math.min(2,Math.floor(3*cy/h)), product:catalogById(id)});
    }
  }
  if(!firstOnly)field.positions.set(id,result);return result;
}

// The design uses one orientation for the whole site. Flipping or turning a
// programme moves the sport corner, play zone and seating together.
function zoneTargets(zoning) {
  const quiet={auto:[.49,.49],center:[.5,.5],corner:[.80,.79],edge:[.50,.80]}[zoning.quiet];
  const active={auto:[Math.min(.82,quiet[0]+.16),quiet[1]>.65?quiet[1]-.21:quiet[1]+.15],center:[.64,.55],corner:[.80,.78],edge:[.72,.81]}[zoning.active];
  const sport={auto:[.19,.20],center:[.41,.46],corner:[.16,.18],edge:[.42,.18]}[zoning.sport];
  return Array.from({length:8},(_,index)=>{
    const transform=([x,y])=>{
      if(index&1)x=1-x;
      if(index&2)y=1-y;
      return index&4?[y,x]:[x,y];
    };
    return {quiet:transform(quiet),active:transform(active),sport:transform(sport)};
  });
}
// All stations share one orientation, including the two sides of the sports
// corner. A single explicitly central family area can thus have motion on its
// perimeter while its quiet fixtures remain clustered around the middle.
function programmeStations(field,opt,count,activeCount){
  if(count<13 || field.availableArea<850 || opt.priority==='open')return null;
  const banks={
    quiet:{auto:[[.43,.46],[.31,.74],[.54,.48]],center:[[.48,.42],[.55,.52],[.45,.57],[.52,.49]],
      corner:[[.80,.80],[.66,.85],[.85,.66]],edge:[[.50,.80],[.32,.80],[.67,.82]]},
    active:{auto:[[.74,.62],[.80,.30],[.73,.84]],center:[[.50,.15],[.84,.51],[.48,.85],[.16,.48]],
      corner:[[.81,.79],[.65,.84],[.86,.63]],edge:[[.73,.79],[.43,.83],[.80,.69],[.26,.83]]},
    sport:{auto:[[.18,.20],[.45,.18],[.16,.46]],center:[[.41,.39],[.53,.53],[.38,.58]],
      corner:[[.12,.13],[.37,.14],[.13,.40],[.24,.25]],edge:[[.42,.16],[.66,.17],[.22,.18]]}
  };
  if(opt.zoning.active==='center'&&activeCount>=3){
    // Leave the sports corner to its own users. Stagger the play stations
    // around the nursery so the other three corners have an activity, while
    // the centre of the family group stays near the centre of the site.
    banks.active.center=[[.50,.18],[.79,.25],[.75,.77],[.22,.74]];
    if(activeCount>4)banks.active.center.push([.81,.51],[.49,.82],[.22,.51],[.56,.30]);
  }
  return field.targets.map((_,index)=>Object.fromEntries(Object.entries(banks).map(([group,choices])=>{
    const points=choices[opt.zoning[group]];
    return [group,points.map(([x,y])=>{
      if(index&1)x=1-x;
      if(index&2)y=1-y;
      return index&4?[y,x]:[x,y];
    })];
  })));
}
function nextStation(field,placed,group,orientation){
  const points=field.stations?.[orientation]?.[group];
  if(!points||points.length<=1)return field.targets[orientation][group];
  const counts=points.map(()=>0);
  for(const q of placed){
    if(role(q.product)!==group)continue;
    let nearest=0,distance=Infinity;
    for(let i=0;i<points.length;i++){
      const [x,y]=points[i],d=(q.cx/field.w-x)**2+(q.cy/field.h-y)**2;
      if(d<distance){distance=d;nearest=i;}
    }
    counts[nearest]++;
  }
  return points[counts.indexOf(Math.min(...counts))];
}
function seatingStation(field,placed,group,defaultPoint,wholeFamily){
  if(!field.stations)return defaultPoint;
  const benches=placed.filter(p=>role(p.product)==='seating');
  if(!benches.length)return defaultPoint;
  let zone=placed.filter(p=>role(p.product)===group||wholeFamily&&group==='quiet'&&role(p.product)==='active');
  if(!zone.length&&group==='quiet')zone=placed.filter(p=>role(p.product)==='active');
  let best=null,largest=-1;
  for(const q of zone){
    const nearest=Math.min(...benches.map(bench=>gap(bench,q)));
    if(nearest>largest){largest=nearest;best=q;}
  }
  return best?[best.cx/field.w,best.cy/field.h]:defaultPoint;
}
function fitTarget(x,y,target) {
  return unit(1-Math.hypot(x-target[0],y-target[1])/0.66);
}
function activityStats(products) {
  const distinct=new Set(),groups=new Set();
  for(const p of products){
    if(p.category!=='rest')groups.add(p.category);
    if(p.category!=='rest')distinct.add(p.activityGroup);
  }
  return {activities:distinct.size,groups:groups.size};
}
function gapFit(distance,desired,scale) {
  return Number.isFinite(distance)?1/(1+Math.abs(distance-desired)/scale):1;
}
function neighbours(p,placed){
  const nearest={sport:Infinity,quiet:Infinity,active:Infinity,seating:Infinity,any:Infinity};
  for(const q of placed){
    if(q===p)continue;
    const distance=gap(p,q),other=role(q.product);
    nearest[other]=Math.min(nearest[other],distance);
    nearest.any=Math.min(nearest.any,distance);
  }
  return nearest;
}
// A bench serves one group. Use its closest protected envelope and the same
// four-metre presentation threshold used in the site summary.
function servedGroup(n){
  const children=Math.min(n.quiet,n.active);
  if(Math.min(children,n.sport)>4)return null;
  return children<=n.sport?'children':'sport';
}
function associations(group,n,opt,size) {
  const children=Math.min(n.quiet,n.active);
  if(group==='seating'){
    const goal=opt.zoning.seating==='nearSport'?n.sport:opt.zoning.seating==='nearQuiet'?children:Math.min(children,n.sport);
    return gapFit(goal,1.5,2.5);
  }
  if(group==='sport')return (gapFit(n.sport,1.5,3)+unit(children/Math.min(7,size*.24)))/2;
  if(group==='quiet')return (gapFit(n.quiet,1.5,3)+gapFit(n.active,2.8,3)+unit(n.sport/Math.min(7,size*.24)))/3;
  return (gapFit(n.quiet,2.8,3)+unit(n.sport/Math.min(7,size*.24)))/2;
}
function programmeStats(field,placed,opt) {
  if(!placed.length)return {zoning:1,spacing:1,grouping:1,minQuiet:Infinity,missingSeatGroups:0};
  let zoning=0,spacing=0,grouping=0,minQuiet=Infinity;
  const fits=new Float64Array(8),benches=[],served={children:0,sport:0};
  const seatingGaps={children:Infinity,sport:Infinity};
  const size=Math.min(field.w,field.h);
  let zoned=0;
  for(const p of placed){
    const group=role(p.product),n=neighbours(p,placed);
    spacing+=gapFit(n.any,Math.min(2.25,size*.08),3);
    grouping+=associations(group,n,opt,size);
    if(group==='active')minQuiet=Math.min(minQuiet,n.quiet);
    if(group==='seating'){
      benches.push(p);
      const nearest=servedGroup(n);
      if(nearest){
        served[nearest]++;
        const distance=nearest==='children'?Math.min(n.quiet,n.active):n.sport;
        seatingGaps[nearest]=Math.min(seatingGaps[nearest],distance);
      }
    }else{
      zoned++;
      for(let i=0;i<8;i++){
        if(!field.stations){fits[i]+=fitTarget(p.cx/field.w,p.cy/field.h,field.targets[i][group]);continue;}
        let nearest=0;
        for(const point of field.stations[i][group])nearest=Math.max(nearest,fitTarget(p.cx/field.w,p.cy/field.h,point));
        fits[i]+=nearest;
      }
    }
  }
  zoning=zoned?Math.max(...fits)/zoned:1;
  grouping/=placed.length;
  let missingSeatGroups=0;
  if(benches.length){
    const explicit=opt.zoning.seating;
    const hasChildren=placed.some(p=>p.product.category==='play'),hasSport=placed.some(p=>p.product.category==='sport');
    const twoZones=benches.length>1&&['auto','both'].includes(explicit);
    const wanted=[];
    if(hasChildren&&(twoZones||explicit==='nearQuiet'||!hasSport))wanted.push('children');
    if(hasSport&&(twoZones||explicit==='nearSport'||!hasChildren))wanted.push('sport');
    if(wanted.length){
      missingSeatGroups=wanted.length===1?benches.length-served[wanted[0]]:wanted.filter(g=>!served[g]).length;
      const proximity=wanted.reduce((sum,g)=>sum+(served[g]?gapFit(seatingGaps[g],1.5,2.5):0),0)/wanted.length;
      grouping=.65*grouping+.35*proximity;
    }
  }
  return {zoning,spacing:spacing/placed.length,grouping,minQuiet,missingSeatGroups};
}

function measure(field,placed) {
  const {w,h,base,gate}=field, mask=blockedMask(w,base,placed);
  let freeArea=0;
  for(const v of mask)if(!v)freeArea++;
  const {seen,count}=flood(w,h,mask,gate);
  const openRectangle=largestRectangle(w,h,seen);
  const accessible=placed.map(p=>reaches(w,h,seen,p));
  return {freeArea,connectedOpenArea:count,openRectangle,accessible,
    accessibleItems:accessible.filter(Boolean).length,openPercent:Math.round(100*fraction(count,freeArea))};
}

// Count the actual protected square metres crossing each third of the site.
function areasByThird(field,placed){
  const filled=new Float64Array(9),width=field.w/3,height=field.h/3;
  for(const p of placed){
    const x0=Math.max(0,Math.floor(p.x/width)),x1=Math.min(2,Math.ceil(p.right/width)-1);
    const y0=Math.max(0,Math.floor(p.y/height)),y1=Math.min(2,Math.ceil(p.bottom/height)-1);
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const w=Math.min(p.right,(x+1)*width)-Math.max(p.x,x*width);
      const h=Math.min(p.bottom,(y+1)*height)-Math.max(p.y,y*height);
      filled[y*3+x]+=w*h;
    }
  }
  return filled;
}
function metricsScore(field,placed,m,context) {
  const {opt, maxVariety, goal, initialCount}=context;
  const weights=priorityWeights[opt.priority],group=programmeStats(field,placed,opt),stats=activityStats(placed.map(e=>e.product));
  const count=placed.length;
  const mix=opt.category==='all'?Math.min(2,stats.groups)/2:1;
  const rectangle=0.8*m.openRectangle.area/field.area+0.2*Math.min(m.openRectangle.w,m.openRectangle.d)/Math.min(field.w,field.h);
  let zoned=group.zoning;
  if(field.stations){
    const used=new Set(placed.map(p=>Math.floor(4*p.cx/field.w)+4*Math.floor(3*p.cy/field.h)));
    let occupied=0;
    for(const sector of field.usableSectors)if(used.has(sector))occupied++;
    const coverage=fraction(occupied,field.usableSectors.size);
    const largestPatch=m.openRectangle.area/Math.max(1,field.availableArea);
    const filled=areasByThird(field,placed);
    const minShare=Math.min(.15,filled.reduce((a,b)=>a+b,0)/Math.max(1,field.availableArea)*.55);
    let total=0,lowest=1,regions=0;
    for(let i=0;i<9;i++){
      if(field.thirdSizes[i]<12)continue;
      const relative=unit(fraction(filled[i],field.thirdSizes[i]*minShare));
      total+=relative;lowest=Math.min(lowest,relative);regions++;
    }
    const areaCoverage=.6*fraction(total,regions)+.4*lowest;
    const distribution=.28*coverage+.56*areaCoverage+.16*unit(1-(largestPatch-.07)/.28);
    zoned=.59*zoned+.41*distribution;
  }
  const values={variety:unit(stats.activities/maxVariety),quantity:unit((count-initialCount)/goal),mix,
    rectangle,free:m.freeArea/field.area,connected:fraction(m.connectedOpenArea,m.freeArea),
    grouping:group.grouping,zoning:zoned,spacing:group.spacing,approach:count?m.accessibleItems/count:1};
  let score=0;
  for(const key of Object.keys(weights))score+=weights[key]*values[key];
  return {score,group,activities:stats.activities};
}

function scaledBaskets(field,opt,eligible,available){
  const {target,lower,upper}=field.capacity,designs=[],seen=new Set();
  const shares={quiet:.22,active:.28,sport:.34,seating:.16};
  const groups=new Set(eligible.map(c=>role(c.product)));
  const totalShare=[...groups].reduce((sum,g)=>sum+shares[g],0);
  const sizes=opt.priority==='open'?[lower,Math.max(1,Math.ceil(lower/2)),target]:
    [target,lower,upper];
  for(let k=0;k<sizes.length;k++){
    const quantity=Math.min(opt.limit,sizes[k]),basket=[],counts=new Map(),groupCounts=new Map();
    const filled={quiet:0,active:0,sport:0,seating:0};
    const reachable={play:0,sport:0,rest:0};
    let cost=0,area=0,units=0;
    const addCount=(p,accessible=true)=>{
      counts.set(p.id,(counts.get(p.id)??0)+1);
      groupCounts.set(p.activityGroup,(groupCounts.get(p.activityGroup)??0)+1);
      if(groups.has(role(p))){filled[role(p)]++;units++;}
      if(accessible)reachable[p.category]++;
    };
    for(const p of field.fixed)addCount(p.product,reaches(field.w,field.h,field.initialReachable,p));
    const footprintBudget=field.availableArea*(opt.priority==='open'?.28:opt.priority==='variety'?.58:.50);
    for(let i=0;i<quantity;i++){
      let best=null,grade=-Infinity,providesNeededSeat=false;
      const remaining=quantity-i;
      const neededSeats=seatsForActivityZones(reachable.play,reachable.sport);
      // Select at least one affordable activity in each available zone
      // before spending a scarce slot or the remaining money on furniture.
      const missingActivity=eligible.some(({product:p})=>p.category!=='rest'&&!reachable[p.category]&&
        cost+p.price<=available&&area+zoneArea(p)<=footprintBudget);
      for(let j=0;j<eligible.length;j++){
        const c=eligible[j],p=c.product,g=role(p);
        const protectedArea=zoneArea(p);
        const skuCount=counts.get(p.id)??0,groupCount=groupCounts.get(p.activityGroup)??0;
        if(g==='seating'&&missingActivity || cost+p.price>available || area+protectedArea>footprintBudget ||
           !canRecommendModel(p,skuCount,groupCount,field.area))continue;
        // Meet activity-group shares while taking turns between catalogue
        // models, including provision for sitting as the number of users grows.
        const deficit=(units+1)*shares[g]/totalShare-filled[g];
        const affordability=Number.isFinite(available)?Math.max(0,p.price/((available-cost)/remaining)-1):0;
        const tie=(j+k*3)%eligible.length/eligible.length;
        // Keep room for ball games among the many individual training stations.
        const sharedGame=p.activityGroup==='ballPlay' && !groupCount ? .35 : 0;
        const neededSeat=g==='seating'&&reachable.rest<neededSeats;
        const rank=sharedGame+3*deficit-4*groupCount-2.4*skuCount-1.1*affordability-.15*tie;
        if(neededSeat&&!providesNeededSeat || neededSeat===providesNeededSeat&&rank>grade){
          best=c;grade=rank;providesNeededSeat=neededSeat;
        }
      }
      if(!best)break;
      basket.push(best);addCount(best.product);
      cost+=best.product.price;area+=zoneArea(best.product);
    }
    const key=basket.map(c=>c.product.id).sort().join('/');
    if(basket.length&&!seen.has(key)){seen.add(key);designs.push(basket);}
  }
  return designs;
}

function prepareBaskets(plan,field,opt) {
  if(opt.mode==='rearrange')return [plan.items.filter(item=>!field.fixedIds.has(item.id)).map(item=>({product:catalogById(item.productId),id:item.id}))];
  const space=field.area-field.fixed.reduce((n,b)=>n+(b.right-b.x)*(b.bottom-b.y),0);
  const available=opt.budget-estimate(plan);
  if(opt.limit<1||available<0||typeof opt.budget!=='number'||Number.isNaN(opt.budget))return [];
  const ids=opt.requested??CATALOG.map(p=>p.id);
  const eligible=ids.map((id,index)=>({product:catalogById(id),index})).filter(c=>
    (opt.category==='all'||c.product.category===opt.category||opt.requested&&c.product.category==='rest')&&c.product.price<=available&&fitsSomewhere(field,c.product.id));
  if(opt.requested){
    // A list may contain forty physical units. Enumerating every subset would
    // be exponential in the requested quantities. Keep full/reduced baskets
    // that prioritise request order, affordability, and block size.
    const choices=[eligible,[...eligible].sort((a,b)=>a.product.price-b.product.price),
      [...eligible].sort((a,b)=>zoneArea(a.product)-zoneArea(b.product))];
    const baskets=[],seen=new Set();
    for(const sequence of choices){
      const basket=[];let sum=0,used=0;
      for(const c of sequence){
        const a=zoneArea(c.product);
        if(basket.length>=opt.limit)break;
        if(sum+c.product.price>available || used+a>space+1e-6)continue;
        basket.push(c);sum+=c.product.price;used+=a;
      }
      const key=basket.map(c=>c.product.id).sort().join('/');
      if(basket.length&&!seen.has(key)){baskets.push(basket);seen.add(key);}
    }
    return baskets;
  }
  if(opt.limit>6 && field.capacity.target>=5 || eligible.length>14 && opt.limit>3 || eligible.length>24){
    const scaled=scaledBaskets(field,opt,eligible,available);
    if(scaled.length)return scaled;
    // Tiny sites and one-item limits must not enumerate a large catalogue.
    if(eligible.length>24)return [...eligible].sort((a,b)=>zoneArea(a.product)-zoneArea(b.product)).slice(0,12).map(item=>[item]);
  }
  const existing=field.fixed.map(f=>f.product), portfolio=[];
  function enumerate(index,basket,cost,area){
    if(basket.length){
      const combined=activityStats([...existing,...basket.map(v=>v.product)]);
      const spaceUsed=area/field.area;
      const activitiesScore=combined.activities*(opt.priority==='variety'?7:4);
      const rank=activitiesScore+(opt.category==='all'?7*combined.groups:0)
        +basket.length*3-spaceUsed*(opt.priority==='open'?55:10)
        +(basket.some(v=>v.product.category==='rest')&&combined.groups===2?3:0);
      portfolio.push({basket:[...basket],rank});
    }
    if(basket.length>=opt.limit)return;
    for(let i=index;i<eligible.length;i++){
      const c=eligible[i],zone=bounds({productId:c.product.id,x:0,y:0,r:0}).zone;
      const a=area+zone.w*zone.d,total=cost+c.product.price;
      if(total>available || a>space+1e-6)continue;
      const selected=existing.concat(basket.map(item=>item.product));
      if(!canRecommendModel(c.product,selected.filter(p=>p.id===c.product.id).length,
        selected.filter(p=>p.activityGroup===c.product.activityGroup).length,field.area))continue;
      basket.push(c);enumerate(i+1,basket,total,a);basket.pop();
    }
  }
  enumerate(0,[],0,0);
  portfolio.sort((a,b)=>b.rank-a.rank);
  if(!portfolio.length)return [];
  // Include the strongest option at each quantity, then alternatives with a
  // different mix. This keeps an expensive or awkward item from blocking the search.
  const selected=[],sizes=new Set();
  for(const record of portfolio)if(!sizes.has(record.basket.length)){sizes.add(record.basket.length);selected.push(record);}
  for(const record of portfolio){
    if(selected.length>=12)break;
    if(!selected.includes(record))selected.push(record);
  }
  return selected.map(s=>s.basket);
}

function zoneArea(p){const z=bounds({productId:p.id,x:0,y:0,r:0}).zone;return z.w*z.d;}
function ordered(list,variant) {
  const choices=[...list];
  choices.sort((a,b)=>{
    // Place seating after both activity groups so actual, usable positions can
    // be chosen near each, even when the ground has a central cut-out.
    const seated=Number(role(a.product)==='seating')-Number(role(b.product)==='seating');
    if(seated)return seated;
    if(variant%3===1){
      const quietFirst=Number(role(b.product)==='quiet')-Number(role(a.product)==='quiet');
      if(quietFirst)return quietFirst;
    }else if(variant%3===2){
      const sportFirst=Number(role(b.product)==='sport')-Number(role(a.product)==='sport');
      if(sportFirst)return sportFirst;
    }
    return zoneArea(b.product)-zoneArea(a.product);
  });
  return choices;
}
function seatDestination(placed,opt,field,scene){
  const wish=opt.zoning.seating;
  const sport=placed.filter(q=>role(q.product)==='sport');
  const young=placed.filter(q=>role(q.product)==='quiet');
  const children=young.length?young:placed.filter(q=>role(q.product)==='active');
  if(!children.length)return sport.length?'sport':'quiet';
  if(!sport.length||wish==='nearQuiet')return 'quiet';
  if(wish==='nearSport')return 'sport';
  const seats=placed.filter(q=>role(q.product)==='seating');
  if(!seats.length)return 'quiet';
  let byChildren=0,bySport=0;
  for(const seat of seats){
    const served=servedGroup(neighbours(seat,placed));
    if(served==='children')byChildren++;else if(served==='sport')bySport++;
  }
  if(scene&&byChildren&&bySport){
    // Once each population has a local seat, direct spare seats towards
    // equipment still out of sight. A lone trainer needs no second audience
    // while an entire play area around the corner is unattended.
    const covered=new Set(seats.flatMap(s=>visibleFromSeat(field,scene,s,s.item.r).map(t=>t.id)));
    const unsupervised=scene.obstacles.filter(t=>!covered.has(t.id));
    const child=unsupervised.some(t=>t.group==='children'), athlete=unsupervised.some(t=>t.group==='sport');
    if(child!==athlete)return child?'quiet':'sport';
  }
  return bySport<byChildren?'sport':'quiet';
}
// Identify the real fixture a person would look at, rather than the centre of
// a safety rectangle (which can extend further in one direction).
function viewingTargets(placed,group,wholeFamily){
  let targets=placed.filter(q=>role(q.product)===group||wholeFamily&&group==='quiet'&&role(q.product)==='active');
  if(!targets.length && group==='quiet')targets=placed.filter(q=>role(q.product)==='active');
  return targets.map(q=>{
    const b=bounds(q.item).body;
    return {item:q.item.id,x:b.x+b.w/2,y:b.y+b.d/2};
  });
}
function benchFacing(b,targets){
  const rotation=b.item?.r??b.r;
  let nearest=Infinity,along=0,subject=null;
  for(const target of targets){
    const x=target.x-b.cx,y=target.y-b.cy,distance=x*x+y*y;
    if(distance<nearest){
      nearest=distance;subject=target;
      const turn=rotation/90;
      along=x*dx[turn]+y*dy[turn];
    }
  }
  const clear=b.product.clear;
  // The catalogue park bench has a symmetric envelope, so reversing it
  // preserves its footprint, protected zone and access path.
  const flip=along<0&&clear[0]===clear[2]&&clear[1]===clear[3];
  return {subject,r:flip?(rotation+180)%360:rotation,alignment:nearest?(flip?-along:along)/Math.sqrt(nearest):0};
}
function updateBenchViews(placed,opt,field){
  // During rearrangement another fixture can move after a bench was placed.
  // Preserve the tested axis and update the view towards its new position.
  return placed.map(p=>{
    if(p.product.id!=='parkBench'||field.fixedIds.has(p.item.id))return p;
    const group=p.seat??seatDestination(placed.filter(q=>q!==p),opt);
    const {r}=benchFacing(p,viewingTargets(placed,group,field.stations&&opt.zoning.seating!=='nearQuiet'));
    return r===p.item.r?p:{...p,r,item:{...p.item,r}};
  });
}
// Place seating beside the paths people already use to reach the activities.
// Excluding the new bench here avoids a circular test where every bench is
// "beside a path" merely because it was assigned its own new dead-end spur.
function activityPaths(field,placed,opt) {
  const activities=placed.filter(p=>role(p.product)!=='seating');
  const pose=p=>[p.item.id,p.item.productId,p.item.x,p.item.y,p.item.r].join('/');
  const key=activities.map(pose).join('|'),benches=placed.filter(p=>role(p.product)==='seating');
  const benchKeys=new Set(benches.map(pose)),previous=field.activityPaths;
  // Keep the existing aisles while a new bench can sit beside them. Rebuild
  // when a fixed/manual bench already occupies part of that circulation.
  if(previous?.key===key && [...previous.benchKeys].every(k=>benchKeys.has(k)) &&
    benches.every(b=>previous.benchKeys.has(pose(b))||!previous.count(b)))return previous;
  const plan={w:field.w,d:field.h,holes:field.holes,items:placed.map(p=>p.item)};
  const network=buildLayoutPaths(plan,{entrance:opt.entrance,entranceCell:field.gatePoint,activitiesOnly:true});
  const mask=new Uint8Array(field.w*field.h);
  for(const i of network.cells)mask[i]=1;
  if(field.gate>=0)mask[field.gate]=1;
  const obstacles=activities.map(viewObstacle);
  field.activityPaths={key,benchKeys,cells:network.cells,count:prefix(field.w,field.h,mask),obstacles,views:new WeakMap()};
  return field.activityPaths;
}

// A positive score favours a seat immediately beside the path, with an
// approach from an end, so neither passing pedestrians nor the backrest
// stand between someone arriving and the usable side of the seat.
function benchPathFit(field,network,b,r,detail){
  const count=(x0,y0,x1,y1)=>network.count({x0:Math.max(0,x0),y0:Math.max(0,y0),x1:Math.min(field.w,x1),y1:Math.min(field.h,y1)});
  const {x0,y0,x1,y1}=b;
  const occupied=count(x0,y0,x1,y1);
  if(occupied)return detail?-2-.30*Math.min(4,occupied):-1-.15*Math.min(4,occupied);
  const side=[count(x0,y0-1,x1,y0),count(x1,y0,x1+1,y1),count(x0,y1,x1,y1+1),count(x0-1,y0,x0,y1)];
  const front=r/90;
  if(side[(front+1)%4]||side[(front+3)%4]||!detail&&side[(front+2)%4])return 1;
  if(side[front])return .55;
  if(side[(front+2)%4])return .15;
  if(count(x0-2,y0-2,x1+2,y1+2))return .35;
  if(count(x0-4,y0-4,x1+4,y1+4))return -.1;
  return -.65;
}

function viewObstacle(p){
  const {x,y,w,d}=bounds(p.item).body;
  const group=p.product.category==='sport'?'sport':'children';
  const nursery=role(p.product)==='quiet'||(p.product.age?.max!=null&&p.product.age.max<=3);
  return {id:p.item.id,x,y,w,d,cx:x+w/2,cy:y+d/2,zone:p,group,nursery,height:p.product.displayHeight??p.product.h};
}
function segmentCrosses(x,y,vx,vy,left,top,w,d){
  let near=0,far=1;
  if(vx===0){if(x<=left||x>=left+w)return false;}
  else{
    const a=(left-x)/vx,b=(left+w-x)/vx;
    near=Math.max(near,Math.min(a,b));far=Math.min(far,Math.max(a,b));
  }
  if(vy===0){if(y<=top||y>=top+d)return false;}
  else{
    const a=(top-y)/vy,b=(top+d-y)/vy;
    near=Math.max(near,Math.min(a,b));far=Math.min(far,Math.max(a,b));
  }
  return near<far;
}
function lineOfSight(field,network,b,target){
  if(!target)return true;
  const vx=target.x-b.cx,vy=target.y-b.cy;
  const box={x0:Math.floor(Math.min(b.cx,target.x)),y0:Math.floor(Math.min(b.cy,target.y)),
    x1:Math.min(field.w,Math.ceil(Math.max(b.cx,target.x))+1),y1:Math.min(field.h,Math.ceil(Math.max(b.cy,target.y))+1)};
  if(field.containsHole(box)){
    for(let y=box.y0;y<box.y1;y++)for(let x=box.x0;x<box.x1;x++){
      if(field.base[y*field.w+x] && segmentCrosses(b.cx,b.cy,vx,vy,x,y,1,1))return false;
    }
  }
  for(const o of network.obstacles){
    if(o.id!==target.item && o.height>=1 && segmentCrosses(b.cx,b.cy,vx,vy,o.x,o.y,o.w,o.d))return false;
  }
  return true;
}

// These are sketch visibility assumptions. Use the actual body centre, seat
// direction and an unobstructed local view, including for hand-edited plans.
function visibleFromSeat(field,scene,seat,r) {
  let poses=scene.views.get(seat);
  if(!poses){poses=[];scene.views.set(seat,poses);}
  const turn=r/90;
  if(poses[turn])return poses[turn];
  const visible=[];
  for(const target of scene.obstacles){
    const vx=target.cx-seat.cx,vy=target.cy-seat.cy,distance=Math.hypot(vx,vy);
    // Keep a finite observation distance. A large safety envelope alone
    // does not turn a bench at the opposite end of the site into a viewpoint.
    if(!distance||distance>12||gap(seat,target.zone)>6)continue;
    const alignment=(dx[turn]*vx+dy[turn]*vy)/distance;
    if(alignment<.65||!lineOfSight(field,scene,seat,{item:target.id,x:target.cx,y:target.cy}))continue;
    visible.push({id:target.id,group:target.group,nursery:target.nursery,distance});
  }
  visible.sort((a,b)=>Number(b.nursery)-Number(a.nursery)||a.distance-b.distance);
  poses[turn]=visible;
  return visible;
}

function overview(field,scene,benches,group){
  const observed=new Set();
  for(const seat of benches){
    for(const subject of visibleFromSeat(field,scene,seat,seat.item.r)){
      if(subject.group===group)observed.add(subject.id);
    }
  }
  return observed;
}

export function describeSeating(plan,{details=false,paths}={}){
  const result=[],placed=plan.items.map(fixture),seats=placed.filter(p=>p.product.category==='rest');
  if(!seats.length)return {};
  const base=new Uint8Array(plan.w*plan.d);
  for(const hole of plan.holes)base[hole]=1;
  const field={w:plan.w,h:plan.d,base,containsHole:prefix(plan.w,plan.d,base)};
  const scene={obstacles:placed.filter(q=>q.product.category!=='rest').map(viewObstacle),views:new WeakMap()};
  const routes=details?(paths??buildLayoutPaths(plan)):null;
  const destinations=new Map(routes?.destinations.map(d=>[d.itemId,d]));
  for(const seat of seats){
    const group=servedGroup(neighbours(seat,placed));
    const visible=visibleFromSeat(field,scene,seat,seat.item.r).filter(subject=>subject.group===group);
    const targetId=visible[0]?.id??null;
    const info={group,targetId,facesTarget:targetId!==null};
    if(details){
      const gate=routes.entranceCell,nearEntry=gate&&Math.hypot(seat.cx-gate.x-.5,seat.cy-gate.y-.5)<=6;
      const destination=destinations.get(seat.item.id);
      let purpose=null;
      if(visible.length)purpose=group==='sport'?'sport':visible.some(s=>s.nursery)?'supervision':'play';
      else if(nearEntry&&destination)purpose='entrance';
      Object.assign(info,{purpose,visibleIds:visible.map(s=>s.id),approach:destination?.approachSide??null,reachable:Boolean(destination)});
    }
    result.push([seat.item.id,info]);
  }
  return Object.fromEntries(result);
}
// Compare circulation on the few best complete programmes. Centre-line
// branches start on an earlier branch, so cumulative walks and exposure to the
// quieter area can be propagated once, without a search per destination.
function routeScore(plan,paths,placed,opt){
  if(!paths.hasEntrance||!paths.branches.length)return 0;
  const {w,d}=plan,gate=paths.entranceCell,gateIndex=gate.y*w+gate.x;
  const calm=new Uint8Array(w*d),distance=new Uint16Array(w*d),besideFamily=new Uint16Array(w*d);
  const family=placed.filter(q=>role(q.product)==='quiet');
  const play=family.length?family:placed.filter(q=>q.product.category==='play');
  for(const q of play){
    for(let y=Math.max(0,q.y0-1);y<Math.min(d,q.y1+1);y++)
      calm.fill(1,y*w+Math.max(0,q.x0-1),y*w+Math.min(w,q.x1+1));
  }
  let direct=0,sport=0,separate=0,sideAccess=0;
  for(const branch of paths.branches){
    const points=branch.points;
    let cell=points[0].y*w+points[0].x;
    for(let i=1;i<points.length;i++){
      const next=points[i].y*w+points[i].x;
      distance[next]=distance[cell]+1;besideFamily[next]=besideFamily[cell]+calm[next];
      cell=next;
    }
    const end=points.at(-1);
    const air=Math.abs(end.x-gate.x)+Math.abs(end.y-gate.y);
    direct+=cell===gateIndex?1:air/Math.max(1,distance[cell]);
    if(branch.group==='sport'){
      sport++;
      const horizontal=opt.entrance==='top'||opt.entrance==='bottom';
      const depth=horizontal?Math.abs(end.y-gate.y)/d:Math.abs(end.x-gate.x)/w;
      sideAccess+=1-depth;
      // A direct spur to sport avoids taking training traffic through
      // the apron of the nursery. A short shared entrance is acceptable.
      separate+=1/(1+Math.max(0,besideFamily[cell]-1)/3);
    }
  }
  const wide=1/(1+paths.narrowLengthM/3);
  // On a small mixed site it is practical to put the sports pocket on the
  // entrance side. Larger programmes have several sports stations and a
  // designated viewing area takes precedence when requested.
  const nearSide=placed.length<13 && opt.zoning.sport!=='center' && ['both','auto'].includes(opt.zoning.seating);
  return 2.5*wide+1.5*direct/paths.branches.length
    +(sport&&play.length?(2*separate+(nearSide?3.5*sideAccess:0))/sport:0);
}
function preferredCandidates(field,placed,p,opt,variant,benchDetail=false){
  const positions=placements(field,p.id);
  const bestBySector=Array(9).fill(null),bestScores=Array(9).fill(-Infinity);
  const roleName=role(p),orientation=variant%8,size=Math.min(field.w,field.h);
  const network=roleName==='seating'?activityPaths(field,placed,opt):null;
  const seat=network?seatDestination(placed,opt,field,benchDetail?network:null):null;
  const audience=seat==='sport'?'sport':'children';
  const observed=seat&&benchDetail?overview(field,network,placed.filter(q=>q.product.category==='rest'),audience):null;
  const nurseryServed=observed?.size && network.obstacles.every(q=>!q.nursery||observed.has(q.id));
  const wholeFamily=(Boolean(field.stations)||nurseryServed)&&opt.zoning.seating!=='nearQuiet';
  const station=nextStation(field,placed,seat??roleName,orientation);
  const target=seat?seatingStation(field,placed,seat,station,wholeFamily):station,loose=opt.priority!=='open';
  const views=p.id==='parkBench'?viewingTargets(placed,seat,wholeFamily):null;
  const standalone=views&&!views.length;
  if(views&&!views.length)views.push({x:field.w/2,y:field.h/2});
  const dynamic=placed.slice(field.fixed.length);
  const sector=(x,y)=>Math.floor(4*x/field.w)+4*Math.floor(3*y/field.h);
  const occupiedSectors=field.stations?new Set(placed.map(q=>sector(q.cx,q.cy))):null;
  const thirdAreas=field.stations?areasByThird(field,placed):null;
  const quietBalance=field.stations&&p.id==='sandbox'&&opt.zoning.quiet==='center'
    ?placed.filter(q=>q.product.id==='sandbox').reduce((c,q)=>[c[0]+q.cx-field.w/2,c[1]+q.cy-field.h/2,c[2]+1],[0,0,1]):null;
  const entry=field.gatePoint;
  const separateSport=opt.zoning.sport!=='center'&&roleName==='sport'&&entry;
  const quietFixtures=separateSport?placed.filter(q=>role(q.product)==='quiet'):[];
  for(const b of positions) {
    if(dynamic.some(q=>overlaps(b,q)))continue;
    const n=neighbours(b,placed);
    const targetScore=fitTarget(b.cx/field.w,b.cy/field.h,target);
    const spacing=gapFit(n.any,Math.min(2.25,size*.08),2.5);
    let relations=associations(roleName,n,opt,size);
    if(seat){
      const near=seat==='sport'?n.sport:wholeFamily||!Number.isFinite(n.quiet)?Math.min(n.quiet,n.active):n.quiet;
      relations=gapFit(near,1.5,1.6);
      const intended=seat==='quiet'?'children':'sport',actual=servedGroup(n);
      if(actual!==intended)relations-=2;
      else{
        // Prefer a clear nearest group over sitting on the narrow dividing
        // line between a long swing envelope and a sports station.
        const children=Math.min(n.quiet,n.active);
        relations+=.25*unit(Math.abs(children-n.sport)/1.5);
      }
    }
    // Edge packing is an explicit option. The other priorities reserve useful
    // paths between active zones and aim for the programme's spatial anchors.
    const facing=views?benchFacing(b,views):null;
    let reach=0;
    if(thirdAreas&&targetScore>.67){
      if(!occupiedSectors.has(sector(b.cx,b.cy)))reach+=1.5;
      const useful=field.thirdSizes[b.sector];
      if(useful>=12)reach+=2.8*unit(1-thirdAreas[b.sector]/(.12*useful));
    }
    // Pair offsets of neighbouring sandboxes so a large quiet group keeps its
    // requested centre, even when a swing claims a nearby reserve.
    const balancedCentre=quietBalance?unit(1-Math.hypot(quietBalance[0]+b.cx-field.w/2,
      quietBalance[1]+b.cy-field.h/2)/(quietBalance[2]*size*.21)):0;
    let walk=0;
    if(separateSport){
      const along=['top','bottom'].includes(opt.entrance)?Math.abs(b.cy-entry.y-.5)/field.h:Math.abs(b.cx-entry.x-.5)/field.w;
      const side=['top','bottom'].includes(opt.entrance)?Math.abs(b.cx-entry.x-.5)/field.w:Math.abs(b.cy-entry.y-.5)/field.h;
      // Favour a side approach for older users and keep the gate itself clear.
      walk=1.1*(1-along)+.55*unit(side/.25);
      if(quietFixtures.some(q=>segmentCrosses(entry.x+.5,entry.y+.5,b.cx-entry.x-.5,b.cy-entry.y-.5,
          q.x-1,q.y-1,q.right-q.x+2,q.bottom-q.y+2)))walk-=1.8;
    }
    if(facing){
      walk=2.6*benchPathFit(field,network,b,facing.r,benchDetail);
      if(n.any<=5 && facing.alignment>.4 && !lineOfSight(field,network,b,facing.subject))walk-=5;
      if(benchDetail&&!standalone && servedGroup(n)===audience){
        const subjects=visibleFromSeat(field,network,b,facing.r);
        let covered=0,fresh=0,seesNursery=false;
        for(const subject of subjects){
          if(subject.group!==audience)continue;
          covered++;
          if(!observed.has(subject.id))fresh++;
          if(subject.nursery)seesNursery=true;
        }
        walk+=Math.min(3,covered)*.85+Math.min(3,fresh)*1.8;
        if(!covered)walk-=6;
        if(!observed.size&&seesNursery)walk+=2.4;
        if(n.seating<2)walk-=2.3*(2-n.seating);
      }
      // A standalone rest area belongs beside the entrance, a few metres
      // inside the site, with a view into the plot.
      if(standalone&&field.gatePoint){
        const g=field.gatePoint;
        walk+=13*gapFit(Math.hypot(b.cx-g.x-.5,b.cy-g.y-.5),3.5,2);
      }
    }
    const score=walk+5*balancedCentre+reach+targetScore*(loose?(field.stations?17:9):2)+relations*(seat?9:4)+(facing?.alignment??0)*6
      +spacing*(loose?2:0.4)-b.routeCost*(loose?.10:.35)
      -(loose?0:b.edge*.55)+(!loose&&Number.isFinite(n.any)?2/(1+n.any):0);
    if(score>bestScores[b.sector]){
      bestScores[b.sector]=score;bestBySector[b.sector]=facing?{...b,r:facing.r,seat}:b;
    }
  }
  return bestBySector.map((b,i)=>({b,score:bestScores[i]})).filter(v=>v.b).sort((a,b)=>b.score-a.score);
}

// Place large activities first. With their corridors fixed, compare the
// complete network for a few alternative bench positions. This prevents
// a marginally nicer seat from moving a whole sports or nursery cluster.
function finishSeating(placed,field,opt,threshold){
  const movable=placed.filter(p=>p.product.id==='parkBench'&&!field.fixedIds.has(p.item.id));
  if(!movable.length)return placed;
  const layout=list=>({w:field.w,d:field.h,holes:field.holes,entrance:opt.entrance,items:list.map(p=>p.item)});
  function assess(list){
    const plan=layout(list),paths=buildLayoutPaths(plan),details=describeSeating(plan,{details:true,paths});
    const seen=new Set();let score=0;
    for(const bench of Object.values(details)){
      for(const id of bench.visibleIds)seen.add(id);
      score+=Math.min(3,bench.visibleIds.length);
      if(bench.facesTarget)score+=3;
      if(bench.approach==='front'||bench.approach==='side')score+=3;
    }
    return {paths,details,score:score+seen.size*5};
  }
  const excluded=opt.excluded.map(parseSignature);
  const mainWalk=activityPaths(field,placed.filter(p=>p.product.category!=='rest'||field.fixedIds.has(p.item.id)),opt);
  function besideMainWalk(b){
    return !mainWalk.cells.length||mainWalk.cells.some(i=>{
      const x=i%field.w,y=Math.floor(i/field.w);
      return Math.hypot(Math.max(0,x-b.right,b.x-x-1),Math.max(0,y-b.bottom,b.y-y-1))<=2;
    });
  }
  let best=placed,quality=assess(best);
  for(const initial of movable){
    const index=best.indexOf(initial),others=best.filter(p=>p!==initial);
    if(index<0)continue;
    const group=quality.details[initial.item.id].group;
    const seating=group==='sport'?'nearSport':group==='children'?'nearQuiet':opt.zoning.seating;
    const options={...opt,zoning:{...opt.zoning,seating}};
    const routes=activityPaths(field,others,opt);
    for(const {b} of preferredCandidates(field,others,initial.product,options,opt.variant%8,true).slice(0,4)){
      const item={...initial.item,x:b.atX,y:b.atY,r:b.r};
      if(best[index].item.x===item.x&&best[index].item.y===item.y&&best[index].item.r===item.r)continue;
      // Keep the seat outside the tracer for the circulation it serves.
      if(routes.count(b)||mainWalk.count(b)||!besideMainWalk(b))continue;
      const candidate=best.slice();candidate[index]={...b,item};
      const next=assess(candidate),seat=next.details[item.id];
      if(group&&seat.group!==group || !seat.reachable || seat.approach==='back' ||
        next.paths.narrowLengthM>quality.paths.narrowLengthM ||
        next.paths.unreachableIds.some(id=>!quality.paths.unreachableIds.includes(id)) || next.score<=quality.score)continue;
      const signature=excluded.length?parseSignature(layoutSignature(layout(candidate))):[];
      if(excluded.some(previous=>!materiallyDifferent(signature,previous,threshold)))continue;
      best=candidate;quality=next;
    }
  }
  return best;
}

function newIdGenerator(plan){
  const used=new Set(plan.items.map(i=>i.id));let seq=1;
  return ()=>{while(used.has('m'+seq))seq++;return 'm'+seq++;};
}

function parseSignature(text){
  if(!text)return [];
  return text.split('|').map(row=>{
    const [id,x,y,r]=row.split('/');
    return {id,x:Number(x),y:Number(y),r:Number(r)};
  });
}
function materiallyDifferent(a,b,minimum){
  if(a.length!==b.length)return true;
  // Match equal products by coordinates, independent of per-order IDs or order.
  // A small nudge of one crowded object does not count as another design.
  function displacement(from,to){
    let max=0,sum=0;
    for(const p of from){
      let nearest=Infinity;
      for(const q of to){
        if(p.id!==q.id)continue;
        const turn=(p.r-q.r)%180!==0?1:0;
        nearest=Math.min(nearest,Math.hypot(p.x-q.x,p.y-q.y)+turn);
      }
      max=Math.max(max,nearest);sum+=nearest;
    }
    return max>=minimum*1.7 || sum>=minimum*from.length;
  }
  return displacement(a,b)||displacement(b,a);
}
const sameFixture=(a,b)=>a&&b&&a.id===b.id&&a.productId===b.productId&&a.x===b.x&&a.y===b.y&&a.r===b.r;

function pinnedLayout(plan,user,opt){
  const add=opt.mode==='add',pins=user.pinnedItems??[];
  const retained=add?user.retainedItems??[]:[];
  if(!pins.length&&!retained.length)return {locked:add?plan.items:[],reference:plan.items,extra:[],retained:[]};
  if(!Array.isArray(pins)||!validatePlan({...plan,items:pins}).ok)throw new RangeError('Invalid pinned items');
  const base=new Map(plan.items.map(item=>[item.id,item]));
  if(!Array.isArray(retained)||!validatePlan({...plan,items:retained}).ok||retained.some(i=>base.has(i.id))||
      retained.length&&(!opt.requested||absentFrom(retained.map(i=>i.productId),opt.requested).length)){
    throw new RangeError('Invalid released equipment');
  }
  const byId=new Map(pins.map(item=>[item.id,item]));
  const extra=pins.filter(item=>!base.has(item.id));
  if(add?pins.some(item=>base.has(item.id)&&!sameFixture(item,base.get(item.id))):
      pins.some(item=>base.get(item.id)?.productId!==item.productId))throw new RangeError('Invalid pinned identity');
  const locked=add?[...plan.items,...extra]:pins;
  const reference=user.referenceItems??(add?[...locked,...retained.filter(item=>!byId.has(item.id))]:
    plan.items.map(item=>byId.get(item.id)??item));
  if(!validatePlan({...plan,items:reference}).ok)throw new RangeError('Invalid reference positions');
  const shown=new Map(reference.map(item=>[item.id,item]));
  if(retained.some(item=>shown.get(item.id)?.productId!==item.productId)||
      pins.some(item=>!sameFixture(item,shown.get(item.id)))||
      plan.items.some(item=>add?!sameFixture(item,shown.get(item.id)):shown.get(item.id)?.productId!==item.productId)||
      !add&&reference.length!==plan.items.length)throw new RangeError('Pinned items disagree with the reference');
  if(add){
    opt.purchasedPins=extra.map(item=>item.productId);
    opt.referenceIds=user.referenceItems?reference.filter(item=>!base.has(item.id)).map(item=>item.productId):
      Array.isArray(user.referenceIds)?user.referenceIds.filter(id=>catalogById(id)):null;
  }
  if(user.referenceItems&&(opt.excluded.length||opt.variant>0||extra.length||retained.length)){
    const signature=layoutSignature({...plan,items:reference});
    if(opt.excluded.at(-1)!==signature)opt.excluded=[...opt.excluded.filter(key=>key!==signature),signature];
  }
  // Keep the fixed prefix first: moving a fixture only tests the other
  // dynamic objects explicitly; the field index already excludes every pin.
  const fixed=new Set(locked.map(item=>item.id));
  return {locked,reference:[...locked,...reference.filter(item=>!fixed.has(item.id))],extra,retained};
}

export function optimizeLayout(plan,user={}){
  if(!validatePlan(plan).ok)throw new RangeError('Invalid plan');
  const opt=layoutOptions(plan,user),pins=pinnedLayout(plan,user,opt),field=prepareField(plan,opt,pins.locked);
  const original=pins.reference.map(fixture),baseCount=plan.items.length,extraPins=pins.extra.length;
  field.capacity=capacityFor(field,plan,opt);
  if(!opt.requested && opt.mode==='add')opt.limit=Math.min(opt.limit,field.capacity.upper);
  const expected=opt.mode==='rearrange'?plan.items.length:plan.items.length+Math.min(opt.limit,opt.requested?.length??field.capacity.target);
  const activeCount=plan.items.filter(i=>role(catalogById(i.productId))==='active').length+
    (opt.mode==='add'?opt.requested?.filter(id=>role(catalogById(id))==='active').length??0:0);
  field.stations=programmeStations(field,opt,expected,activeCount);
  if(field.stations){
    const counts=new Uint16Array(12);field.thirdSizes=new Uint16Array(9);
    for(let cell=0;cell<field.initialReachable.length;cell++)if(field.initialReachable[cell]){
      const x=cell%field.w,y=Math.floor(cell/field.w);
      const row=Math.floor(3*(y+.5)/field.h);
      counts[Math.floor(4*(x+.5)/field.w)+4*row]++;
      field.thirdSizes[Math.floor(3*(x+.5)/field.w)+3*row]++;
    }
    field.usableSectors=new Set(Array.from(counts.keys()).filter(i=>counts[i]>=12));
  }
  const initialCount=opt.mode==='rearrange'?0:plan.items.length;
  const goal=opt.mode==='rearrange'?Math.max(1,plan.items.length):Math.max(1,Math.min(opt.limit,field.capacity.target));
  const maxVariety=Math.max(1,Math.min(7,initialCount+Math.max(2,goal+1)));
  const ctx={opt,goal,maxVariety,initialCount};
  const baseline=measure(field,original),baseScore=metricsScore(field,original,baseline,ctx);
  const initial={placed:original,m:baseline,stats:baseScore,added:original.length-baseCount,rank:baseScore.score};
  let best=initial,variants=1;
  const archive=[];
  // Released fixtures from the first design can move, but remain installed
  // equipment for catalogue choices, group quotas, linked kits and budgeting.
  const retainedIds=new Set(pins.retained.map(item=>item.id));
  const retainedProducts=pins.retained.map(item=>item.productId);
  const movableRetained=pins.retained.filter(item=>!field.fixedIds.has(item.id));
  const retainedSlots=movableRetained.map(item=>({product:catalogById(item.productId),id:item.id,retained:true}));
  const programmePlan=retainedIds.size?{...plan,items:[...plan.items,...pins.retained]}:plan;
  const programme=retainedIds.size?{...opt,
    requested:absentFrom(opt.requested,retainedProducts),
    originalRequested:opt.originalRequested?absentFrom(opt.originalRequested,retainedProducts):null,
    referenceIds:opt.referenceIds?absentFrom(opt.referenceIds,retainedProducts):null,
    purchasedPins:pins.extra.filter(item=>!retainedIds.has(item.id)).map(item=>item.productId),
    limit:opt.limit-retainedIds.size}:opt;
  const linked=opt.mode==='add'&&programme.requested?linkedKitRule(opt.variantPolicy):null;
  const variantsPlan=planVariants(programmePlan,programme,opt.budget-estimate(programmePlan),
    field.area-programmePlan.items.reduce((sum,item)=>sum+zoneArea(catalogById(item.productId)),0),
    id=>fitsSomewhere(field,id),zoneArea,linked);
  const asBasket=ids=>[...retainedSlots,...absentFrom(ids,programme.purchasedPins??[]).map((id,index)=>({product:catalogById(id),index}))];
  const variantBaskets=new Map((variantsPlan?.shortlisted??[]).map(recipe=>[asBasket(recipe.ids),recipe]));
  const fallback=variantsPlan?.fallback??(extraPins||retainedIds.size?programme.referenceIds:null);
  let fallbackBaskets;
  if(fallback){
    const cost=estimate(programmePlan)+fallback.reduce((sum,id)=>sum+catalogById(id).price,0);
    fallbackBaskets=cost<=opt.budget?[asBasket(fallback)]:[];
  }else{
    fallbackBaskets=prepareBaskets(programmePlan,field,programme);
    if(extraPins||retainedIds.size)fallbackBaskets=fallbackBaskets.flatMap(basket=>{
      const order=basket.map(entry=>entry.product.id);
      return absentFrom(programme.purchasedPins,order).length?[]:[asBasket(order)];
    });
  }
  const otherKits=new Set();
  if(linked&&!opt.excluded.length){
    const independent=programme.requested.filter(id=>!linked.contains(id));
    const selected=programme.requested.filter(linked.contains).sort().join('/');
    for(const kit of linked.kits){
      if([...kit].sort().join('/')===selected)continue;
      for(const basket of prepareBaskets(programmePlan,field,{...programme,requested:[...independent,...kit]})){
        otherKits.add(retainedIds.size?asBasket(basket.map(entry=>entry.product.id)):basket);
      }
    }
  }
  const baskets=[...variantBaskets.keys(),...fallbackBaskets,...otherKits];
  // The baseline is always kept. A candidate may not sacrifice approach to any
  // previously reachable item. All proposed items must have an approach.
  const protectedIds=new Set(original.filter((_,i)=>baseline.accessible[i]).map(p=>p.item.id));
  const partialPerStep=field.area>1800||plan.items.length>16?2:4;
  const largestBasket=Math.max(0,...baskets.map(b=>b.length));
  const trials=largestBasket>20?(opt.excluded.length&&opt.requested?8:3):opt.requested||opt.mode==='rearrange'?8:field.area>1800?3:4;
  const signature=list=>list.map(p=>[p.item.productId,p.item.x,p.item.y,p.item.r].join('/')).sort().join('|');
  const seenLayouts=new Set([signature(original)]);
  let basketIndex=0,largestNovel=0,fullKitPlaced=false;
  for(const basket of baskets){
    const recipe=variantBaskets.get(basket);
    if(fullKitPlaced&&otherKits.has(basket))continue;
    if(largestNovel && (!recipe || basket.length+extraPins<largestNovel || recipe.secondary&&basket.length+extraPins===largestNovel))continue;
    const trialsForBasket=recipe?Math.min(basket.length>12?2:4,trials):trials;
    const phase=opt.requested?0:basketIndex++%3;
    // A furnished site can use its established paths immediately. Mixed
    // programmes refine every bench once their activity layout is selected.
    const seatingOnly=basket.every(({product})=>product.category==='rest');
    for(let variant=0;variant<trialsForBasket;variant++){
      const placed=[...field.fixed],nextId=newIdGenerator({items:[...pins.locked,...movableRetained]});
      const orientation=(variant+(opt.excluded.length?opt.variant%8:0)*3+phase)%24;
      const basketOrder=ordered(basket,orientation);
      let rejected=false;
      for(const entry of basketOrder){
        const p=entry.product,id=entry.id??nextId();
        if(p.category==='rest'&&!opt.requested&&opt.mode==='add'&&!placed.some(q=>q.product.category!=='rest'))continue;
        const options=preferredCandidates(field,placed,p,opt,orientation,seatingOnly);
        let chosen=null,chosenScore=-Infinity;
        for(let index=0;index<options.length;index++){
          if(index>=partialPerStep&&chosen)break;
          const {b,score:quick}=options[index];
          const item={id,productId:p.id,x:b.atX,y:b.atY,r:b.r},position={...b,item};
          const trial=[...placed,position],m=measure(field,trial);
          if(!m.accessible.at(-1) || trial.some((q,i)=>(protectedIds.has(q.item.id)||i>=field.fixed.length)&&!m.accessible[i]))continue;
          const grade=metricsScore(field,trial,m,ctx).score+quick*(variant===2?1.6:0.8);
          if(grade>chosenScore){chosen=position;chosenScore=grade;}
        }
        if(chosen)placed.push(chosen);
        else if(entry.retained||recipe||opt.mode==='rearrange'){rejected=true;break;}
      }
      if(rejected)continue;
      if(linked){
        const additions=placed.slice(field.fixed.length);
        const purchases=retainedIds.size?additions.filter(p=>!retainedIds.has(p.item.id)):additions;
        if(linked.matches([...(programme.purchasedPins??[]),...purchases.map(p=>p.product.id)])){
          fullKitPlaced=true;
        }else if(programme.purchasedPins?.some(linked.contains)){
          continue;
        }else if(purchases.some(p=>linked.contains(p.product.id))){
          // If one half does not physically fit, the explicitly linked pair
          // must both be omitted. Independent purchases can still be placed.
          if(recipe)continue;
          placed.splice(field.fixed.length,additions.length,...additions.filter(p=>retainedIds.has(p.item.id)||!linked.contains(p.product.id)));
        }
      }
      if(opt.mode==='add'&&placed.length===baseCount)continue;
      const key=signature(placed);
      if(seenLayouts.has(key))continue;seenLayouts.add(key);variants++;
      const m=measure(field,placed),stats=metricsScore(field,placed,m,ctx);
      const added=placed.length-baseCount;
      // For an explicit shopping list, first serve as many requested units as fit.
      // For a request to augment a site, a feasible nonempty addition beats none.
      const scaledGoal=opt.priority==='open'?0:20*unit(added/goal);
      const rank=stats.score+(opt.mode==='add'?(opt.requested?added*110:added?110+scaledGoal:0):0);
      const candidate={placed,m,stats,added,rank,key,recipe};archive.push(candidate);
      if(recipe)largestNovel=Math.max(largestNovel,added);
      if(rank>best.rank+1e-9)best=candidate;
    }
  }
  // When rearranging a furnished site, a complete rebuild may get stuck.
  // Improve the valid incumbent one item at a time; the other units keep their
  // positions during each move, and every alternative is measured as a whole.
  if(opt.mode==='rearrange'&&original.length){
    const passes=original.length>16?1:2;
    for(let pass=0;pass<passes;pass++){
      let changed=false;
      const ids=best.placed.filter(p=>!field.fixedIds.has(p.item.id)).sort((a,b)=>zoneArea(b.product)-zoneArea(a.product)).map(p=>p.item.id);
      for(const id of ids){
        const from=best.placed.find(p=>p.item.id===id),others=best.placed.filter(p=>p.item.id!==id);
        const candidates=preferredCandidates(field,others,from.product,opt,pass);
        for(const {b} of candidates.slice(0,partialPerStep+1)){
          const item={...from.item,x:b.atX,y:b.atY,r:b.r};
          const list=updateBenchViews([...others,{...b,item}],opt,field),key=signature(list);
          if(seenLayouts.has(key))continue;seenLayouts.add(key);
          const m=measure(field,list);
          if(list.some((p,i)=>protectedIds.has(p.item.id)&&!m.accessible[i]))continue;
          variants++;
          const stats=metricsScore(field,list,m,ctx);
          const candidate={placed:list,m,stats,added:0,rank:stats.score,key};
          archive.push(candidate);
          if(stats.score>best.rank+1e-9 && m.accessibleItems>=best.m.accessibleItems){
            best=candidate;changed=true;
          }
        }
      }
      if(!changed)break;
    }
  }
  const threshold=Math.max(1,Math.min(3,Math.min(field.w,field.h)*.10));
  const excluded=opt.excluded.map(parseSignature);
  const acceptedMix=opt.requested&&excluded.length?excluded.at(-1).map(p=>p.id).sort().join('/'):null;
  const topRank=largestNovel?Math.max(...archive.filter(c=>c.recipe&&c.added===largestNovel).map(c=>c.rank)):best.rank;
  const candidates=archive.filter(c=>c.rank>=topRank-5.5 &&
    (largestNovel ? c.recipe && c.added===largestNovel : !acceptedMix||c.placed.map(p=>p.product.id).sort().join('/')===acceptedMix) &&
    (opt.mode!=='rearrange'||c.rank>=baseScore.score-1e-9&&c.m.accessibleItems>=baseline.accessibleItems));
  // Equally complete alternatives must keep both groups served whenever an
  // explored layout can do so. Protection, approach and budget were checked
  // before a candidate entered this shortlist.
  const minMissing=candidates.reduce((best,c)=>Math.min(best,c.stats.group.missingSeatGroups),Infinity);
  const compare=(a,b)=>(b.recipe?.groups??0)-(a.recipe?.groups??0)||(b.recipe?.changes??0)-(a.recipe?.changes??0);
  candidates.sort((a,b)=>compare(a,b)||b.rank-a.rank);
  const isNewBench=p=>opt.mode==='add'&&p.product.id==='parkBench'&&!field.fixedIds.has(p.item.id)&&!retainedIds.has(p.item.id);
  function checkRoutes(candidate){
    const proposal={w:plan.w,d:plan.d,holes:plan.holes,items:candidate.placed.map(p=>p.item)};
    const paths=buildLayoutPaths(proposal,{entrance:opt.entrance});
    candidate.seatsReachable=!candidate.placed.some(p=>isNewBench(p)&&paths.unreachableIds.includes(p.item.id));
    return {proposal,paths};
  }
  const finalists=candidates.filter(c=>c.stats.group.missingSeatGroups===minMissing).slice(0,8);
  for(const c of finalists){
    const {proposal,paths}=checkRoutes(c);
    c.flow=routeScore(proposal,paths,c.placed,opt);
  }
  candidates.sort((a,b)=>compare(a,b)||(b.rank+(b.flow??0))-(a.rank+(a.flow??0)));
  let replacement=null;
  const skip=opt.excluded.length?0:Math.min(opt.variant,40);
  const previousGeometries=[...excluded];
  let index=0;
  for(const candidate of candidates){
    if(candidate.stats.group.missingSeatGroups>minMissing)continue;
    const geometry=parseSignature(candidate.key);
    if(!previousGeometries.every(previous=>materiallyDifferent(geometry,previous,threshold)))continue;
    if(candidate.seatsReachable===undefined&&candidate.placed.some(isNewBench))checkRoutes(candidate);
    if(candidate.seatsReachable===false)continue;
    if(index++===skip){replacement=candidate;break;}
    previousGeometries.push(geometry);
  }
  if(opt.excluded.length || opt.variant>0 || best!==initial)best=replacement??initial;
  if(best!==initial){
    const refined=finishSeating(best.placed,field,opt,threshold);
    if(refined!==best.placed){
      const m=measure(field,refined),stats=metricsScore(field,refined,m,ctx);
      if(opt.mode!=='rearrange'||stats.score>=baseScore.score-1e-9)
        best={...best,placed:refined,m,stats};
    }
  }
  let items=best.placed.map(p=>({...p.item}));
  if(opt.mode==='rearrange'){
    const byId=new Map(items.map(i=>[i.id,i]));items=plan.items.map(i=>byId.get(i.id));
  }
  const result={w:plan.w,d:plan.d,holes:[...plan.holes],items};
  if(plan.entrance!==undefined || user.entrance!==undefined)result.entrance=opt.entrance;
  if(!validatePlan(result).ok)throw new Error('Layout verification failed');
  let paths=buildLayoutPaths(result,{entrance:opt.entrance});
  if(best!==initial&&opt.mode==='add'){
    // If the back is the only reachable edge, reverse the new symmetric
    // park bench in its verified envelope. The same landing then serves
    // the front, and every other footprint and reachable cell stays put.
    const backOnly=new Set(paths.destinations.filter(d=>d.approachSide==='back').map(d=>d.itemId));
    const turn=new Set(best.placed.filter(p=>isNewBench(p)&&backOnly.has(p.item.id)).map(p=>p.item.id));
    if(turn.size){
      result.items=items=items.map(item=>turn.has(item.id)?{...item,r:(item.r+180)%360}:item);
      paths=buildLayoutPaths(result,{entrance:opt.entrance});
    }
  }
  const gate=paths.entranceCell?paths.entranceCell.y*field.w+paths.entranceCell.x:-1;
  const m=gate===field.gate?best.m:measure({...field,gate},best.placed),stats=best.stats,minQuiet=stats.group.minQuiet;
  const oldById=new Map(plan.items.map(i=>[i.id,i]));
  const moved=items.filter(i=>{const old=oldById.get(i.id);return old&&(old.x!==i.x||old.y!==i.y||old.r!==i.r);}).length;
  const reserved=blockedMask(field.w,field.base,best.placed);
  const bodyArea=best.placed.reduce((sum,p)=>sum+p.product.w*p.product.d,0);
  const zoneFootprint=best.placed.reduce((sum,p)=>sum+zoneArea(p.product),0);
  const benchUse=describeSeating(result,{details:true,paths});
  const seatingDetails=Object.fromEntries(Object.entries(benchUse).map(([id,{group,targetId,facesTarget}])=>[id,{group,targetId,facesTarget}]));
  const seatingAssignments=Object.fromEntries(Object.entries(seatingDetails).map(([id,details])=>[id,details.group]));
  return {plan:result,report:{mode:opt.mode,priority:opt.priority,entrance:opt.entrance,
    alternativeAvailable:best!==initial,compositionChanged:Boolean(best.recipe),zoning:opt.zoning,seatingAssignments,seatingDetails,benchUse,added:best.added,moved,cost:estimate(result),variants,score:Math.round(stats.score*10)/10,baselineScore:Math.round(baseScore.score*10)/10,
    siteArea:field.area,bodyArea:round(bodyArea),zoneArea:round(zoneFootprint),zonePercent:round(100*zoneFootprint/field.area),
    freeArea:m.freeArea,connectedOpenArea:m.connectedOpenArea,openPercent:m.openPercent,openRectangle:m.openRectangle,activities:stats.activities,
    accessClear:paths.entranceCell!==null && paths.unreachableIds.length===0,accessibleItems:items.length-paths.unreachableIds.length,totalItems:items.length,paths,
    entranceCell:paths.entranceCell,route:pathToCore(field.w,field.h,gate,reserved,m.openRectangle),
    groupsSeparated:minQuiet<Infinity?minQuiet>=2:null,minQuietGap:minQuiet<Infinity?round(minQuiet):null,
    requested:opt.requested?.length??null,selectedIds:items.map(i=>i.productId),
    clearanceLimited:opt.mode==='add'&&best.added<(opt.requested?.length??Math.min(opt.limit,field.capacity.target)),
    previousOpenArea:baseline.openRectangle.area,previousAccessibleItems:baseline.accessibleItems
  }};
}

export function autoPlace(plan,options={}){return optimizeLayout(plan,options).plan;}
