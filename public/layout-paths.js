// A metre-wide cell is usable only when its whole surface is outside every
// published or estimated safety envelope. The drawn surface and the routes
// used to choose sites for benches are built from the same grid.
import {bounds,catalogById} from './model.js';

const directions=['top','right','bottom','left'];
const point=(index,w)=>({x:index%w,y:Math.floor(index/w)});

export function choosePathEntrance(w,h,base,side='top',occupied=base){
  const horizontal=side==='top'||side==='bottom',edge=horizontal?w:h,depth=horizontal?h:w;
  const index=(u,v)=>horizontal?(side==='top'?v:h-1-v)*w+u:u*w+(side==='left'?v:w-1-v);
  for(let v=0;v<depth;v++){
    const land=[];
    for(let u=0;u<edge;){
      if(base[index(u,v)]){u++;continue}
      const first=u++;
      while(u<edge&&!base[index(u,v)])u++;
      land.push({first,last:u-1,mid:Math.floor((first+u-1)/2),length:u-first});
    }
    if(!land.length)continue;
    land.sort((a,b)=>b.length-a.length||Math.abs(2*a.mid-edge+1)-Math.abs(2*b.mid-edge+1)||a.first-b.first);
    const primary=land[0];
    let best=-1,bestDistance=Infinity;
    for(const run of land)for(let u=run.first;u<=run.last;u++){
      const cell=index(u,v);
      if(occupied[cell])continue;
      const distance=Math.abs(primary.mid-u)+(run===primary?0:edge);
      if(distance<bestDistance){best=cell;bestDistance=distance}
    }
    return best;
  }
  return -1;
}

function groupOf(product){
  if(product.category==='sport')return 'sport';
  if(product.category==='rest')return 'seating';
  return ['sandbox','sensoryPlay'].includes(product.activityGroup)?'quiet':'active';
}

function visitPerimeter(f,w,h,visit){
  function edge(x,y,side,offset,middle){
    if(x>=0&&x<w&&y>=0&&y<h)visit(y*w+x,side,offset,middle);
  }
  for(let x=f.x0;x<f.x1;x++){
    edge(x,f.y0-1,0,x+.5,f.cx);edge(x,f.y1,2,x+.5,f.cx);
  }
  for(let y=f.y0;y<f.y1;y++){
    edge(f.x0-1,y,3,y+.5,f.cy);edge(f.x1,y,1,y+.5,f.cy);
  }
}

function gridOf(plan){
  const {w,d:h}=plan,n=w*h,holes=new Uint8Array(n);
  for(const cell of plan.holes)holes[cell]=1;
  const blocked=holes.slice();
  const fixtures=plan.items.map((item,index)=>{
    const {zone}=bounds(item),round=n=>Math.round(n*1e6)/1e6;
    const x0=Math.max(0,Math.floor(zone.x)),y0=Math.max(0,Math.floor(zone.y));
    const x1=Math.min(w,Math.ceil(round(zone.x+zone.w))),y1=Math.min(h,Math.ceil(round(zone.y+zone.d)));
    for(let y=y0;y<y1;y++)blocked.fill(1,y*w+x0,y*w+x1);
    const product=catalogById(item.productId);
    return {item,index,group:groupOf(product),seatFront:product.kind==='parkBench'?item.r/90:null,
      x0,x1,y0,y1,cx:(x0+x1)/2,cy:(y0+y1)/2};
  });
  // The first walking strip in front of a seat is preferable as a landing
  // for the bench. Keep equipment through-traffic off it when space permits.
  const frontage=new Uint8Array(n);
  for(const f of fixtures)if(f.seatFront!==null){
    visitPerimeter(f,w,h,(cell,side)=>{
      if(side===f.seatFront&&!blocked[cell])frontage[cell]=1;
    });
  }
  // Four directed edges per cell. Missing and blocked neighbours stay at -1.
  const adj=new Int32Array(4*n).fill(-1);
  for(let cell=0;cell<n;cell++){
    if(blocked[cell])continue;
    const x=cell%w,y=Math.floor(cell/w),a=4*cell;
    if(y>0&&!blocked[cell-w])adj[a]=cell-w;
    if(x<w-1&&!blocked[cell+1])adj[a+1]=cell+1;
    if(y<h-1&&!blocked[cell+w])adj[a+2]=cell+w;
    if(x>0&&!blocked[cell-1])adj[a+3]=cell-1;
  }
  return {w,h,n,holes,blocked,fixtures,adj,frontage};
}

function reachableCells(grid,gate){
  const {n,adj}=grid,seen=new Uint8Array(n),queue=new Int32Array(n);
  queue[0]=gate;seen[gate]=1;
  for(let i=0,length=1;i<length;i++){
    const cell=queue[i];
    for(let dir=0;dir<4;dir++){
      const next=adj[4*cell+dir];
      if(next!==-1&&!seen[next]){seen[next]=1;queue[length++]=next}
    }
  }
  return seen;
}

function approaches(f,grid,reachable){
  const list=[],product=catalogById(f.item.productId);
  const swing=product.activityGroup==='swing';
  // The single Malysh discharges to the right in its catalogue plan. The
  // double Malysh has two documented exits, to the right and down. Other
  // slides and play structures have no assumed discharge direction.
  const exits=product.kind==='slide'?[1]:product.kind==='slideDouble'?[1,2]:[];
  const turns=f.item.r/90;
  const swingAlongY=f.y1-f.y0>f.x1-f.x0;
  visitPerimeter(f,grid.w,grid.h,(cell,side,offset,middle)=>{
    if(!reachable[cell])return;
    if(f.seatFront!==null){
      const relative=(side-f.seatFront+4)%4;
      const approachSide=['front','side','back','side'][relative];
      const penalty=Math.round(2*Math.abs(offset-middle))+(approachSide==='side'?4:0);
      list.push({cell,penalty,approachSide});return;
    }
    // Only the approach point is biased for moving equipment.
    // Nine metres of ordinary walking cost at most this extra score.
    const endOfSwing=swing&&(swingAlongY?side%2===0:side%2===1);
    const slideExit=exits.includes((side-turns+4)%4);
    const offsetCost=swing&&!endOfSwing?Math.min(24,4*Math.abs(offset-middle)):Math.min(9,2*Math.abs(offset-middle));
    list.push({cell,penalty:Math.round(offsetCost)+(endOfSwing||slideExit?90:0)});
  });
  // Reaching the backrest is the fallback for already-installed benches
  // boxed in on other sides. Never prefer it over an actual seat approach.
  if(f.seatFront!==null && list.some(a=>a.approachSide!=='back'))return list.filter(a=>a.approachSide!=='back');
  return list;
}

class MinQueue{
  ids=[]; costs=[];
  add(id,cost){
    let pos=this.ids.length;
    while(pos){
      const parent=(pos-1)>>1;
      if(this.costs[parent]<=cost)break;
      this.ids[pos]=this.ids[parent];this.costs[pos]=this.costs[parent];pos=parent;
    }
    this.ids[pos]=id;this.costs[pos]=cost;
  }
  pop(){
    const id=this.ids[0],last=this.ids.pop(),cost=this.costs.pop(),n=this.ids.length;
    if(n){
      let pos=0;
      while(2*pos+1<n){
        let child=2*pos+1;
        if(child+1<n&&this.costs[child+1]<this.costs[child])child++;
        if(this.costs[child]>=cost)break;
        this.ids[pos]=this.ids[child];this.costs[pos]=this.costs[child];pos=child;
      }
      this.ids[pos]=last;this.costs[pos]=cost;
    }
    return id;
  }
}

// A change in direction, a squeeze between obstacles and walking right along
// the outer boundary all cost a little more than extending an existing aisle.
function edgeCosts(grid){
  const {w,h,n,adj}=grid,cost=new Uint8Array(n*4);
  for(let cell=0;cell<n;cell++)for(let d=0;d<4;d++){
    const next=adj[cell*4+d];
    if(next<0)continue;
    const l=(d+3)%4,r=(d+1)%4;
    const wide=adj[4*cell+l]>=0&&adj[4*next+l]>=0 || adj[4*cell+r]>=0&&adj[4*next+r]>=0;
    const x=next%w,y=Math.floor(next/w);
    cost[4*cell+d]=10+(wide?0:11)+(x===0||y===0||x===w-1||y===h-1?4:0);
  }
  return cost;
}

function attach(grid,targets,network,gate,inward,edgeCost,scratch){
  const through=targets[0].group!=='seating';
  const {adj}=grid,{targetIndex,penalty,distance,parent}=scratch;
  targetIndex.fill(-1);
  for(const t of targets)for(const a of t.approaches){
    const existing=targetIndex[a.cell];
    if(existing===-1||a.penalty<penalty[a.cell]||a.penalty===penalty[a.cell]&&t.index<existing){
      targetIndex[a.cell]=t.index;penalty[a.cell]=a.penalty;
    }
  }
  // Four arrival directions and a fifth state for already-built cells. A
  // multi-source search only adds the missing branch, sharing the trunk.
  const heap=new MinQueue();
  distance.fill(0x7fffffff);
  for(const c of network){
    const state=5*c+4;
    distance[state]=0;parent[state]=-1;heap.add(state,0);
  }
  let bestState=-1,bestCost=Infinity,bestTarget=-1;
  while(heap.ids.length&&heap.costs[0]<=bestCost){
    const value=heap.costs[0],state=heap.pop();
    if(distance[state]!==value)continue;
    const cell=Math.floor(state/5),from=state%5,target=targetIndex[cell];
    if(target!==-1){
      const total=value+penalty[cell];
      if(total<bestCost||total===bestCost&&target<bestTarget){bestCost=total;bestState=state;bestTarget=target}
    }
    for(let d=0;d<4;d++){
      const next=adj[4*cell+d];
      if(next<0||distance[5*next+4]===0)continue;
      const frontageCost=through?11*(grid.frontage[cell]+grid.frontage[next]):0;
      const step=value+edgeCost[4*cell+d]+frontageCost+(from===4?(cell===gate&&d!==inward?7:0):from===d?0:7);
      const id=5*next+d;
      if(step<bestCost&&step<distance[id]){distance[id]=step;parent[id]=state;heap.add(id,step)}
    }
  }
  if(bestState===-1)return null;
  const path=[];
  for(let s=bestState;s!==-1;s=parent[s])path.push(Math.floor(s/5));
  return {target:grid.fixtures[bestTarget],path:path.reverse()};
}

function widen(grid,paths,activityCount){
  const {adj,w}=grid,paved=new Set();
  for(const path of paths)for(const c of path)paved.add(c);
  let narrowLengthM=0;
  for(const [index,path] of paths.entries()){
    const through=index<activityCount;
    for(let start=0;start+1<path.length;){
      const a=path[start],b=path[start+1],step=b-a;
      let end=start+1;
      while(end+1<path.length&&path[end+1]-path[end]===step)end++;
      const horizontal=Math.abs(step)===1;
      // Keep the second lane on the same side along a straight run. Change
      // sides at a blockage only. Every added square has a valid grid edge.
      const sides=horizontal?[2,0]:[1,3];
      const score=side=>{
        let sum=0;
        for(let j=start;j<=end;j++){
          const c=adj[path[j]*4+side];
          if(c>=0)sum+=(paved.has(c)?1.25:1)-(through?grid.frontage[c]:0);
        }
        return sum;
      };
      if(score(sides[1])>score(sides[0]))sides.reverse();
      for(let j=start;j<end;j++){
        const available=dir=>adj[path[j]*4+dir]>=0&&adj[path[j+1]*4+dir]>=0;
        const outsideLanding=dir=>available(dir)&&!grid.frontage[adj[path[j]*4+dir]]&&!grid.frontage[adj[path[j+1]*4+dir]];
        const side=(through?sides.find(outsideLanding):undefined)??sides.find(available);
        if(side===undefined){narrowLengthM++;continue}
        paved.add(adj[path[j]*4+side]);paved.add(adj[path[j+1]*4+side]);
      }
      start=end;
    }
  }
  const cells=[...paved].sort((a,b)=>a-b),runs=[];
  for(const c of cells){
    const y=Math.floor(c/w),x=c%w,last=runs.at(-1);
    if(last&&last.y===y&&last.x+last.w===x)last.w++;
    else runs.push({x,y,w:1,d:1});
  }
  return {cells,runs,narrow:narrowLengthM>0,narrowLengthM};
}

export function buildLayoutPaths(plan,options={}){
  const grid=gridOf(plan);
  let side=options.entrance??plan.entrance??'top';
  const explicit=options.entranceCell;
  let gate=choosePathEntrance(grid.w,grid.h,grid.holes,side,grid.blocked);
  if(explicit&&Number.isInteger(explicit.x)&&explicit.x>=0&&explicit.x<grid.w&&
    Number.isInteger(explicit.y)&&explicit.y>=0&&explicit.y<grid.h){
    const i=explicit.y*grid.w+explicit.x;
    // An internal free cell is not an entrance. Check the exposed shore
    // even when the caller supplies a previously known entrance position.
    const sides=options.entrance||plan.entrance?[side]:[side,...directions.filter(d=>d!==side)];
    for(const candidate of sides){
      const canonical=candidate===side?gate:choosePathEntrance(grid.w,grid.h,grid.holes,candidate,grid.blocked);
      if(canonical<0||grid.blocked[i])continue;
      const onShore=candidate==='top'||candidate==='bottom'
        ? Math.floor(canonical/grid.w)===explicit.y : canonical%grid.w===explicit.x;
      if(onShore){gate=i;side=candidate;break}
    }
  }
  const result={entranceCell:gate<0?null:point(gate,grid.w),hasEntrance:gate>=0,
    cells:[],runs:[],branches:[],destinations:[],unreachableIds:[],areaM2:0,lengthM:0,narrow:false,narrowLengthM:0};
  if(gate<0){result.unreachableIds=grid.fixtures.filter(f=>!options.activitiesOnly||f.group!=='seating').map(f=>f.item.id);return result}
  if(!grid.fixtures.length)return result;
  const reachable=reachableCells(grid,gate),active=[],seating=[];
  for(const f of grid.fixtures){
    // Existing benches still block the grid while siting the next bench.
    // Omit only the branches specifically serving those benches.
    if(options.activitiesOnly&&f.group==='seating')continue;
    f.approaches=approaches(f,grid,reachable);
    if(!f.approaches.length)result.unreachableIds.push(f.item.id);
    else (f.group==='seating'?seating:active).push(f);
  }
  const pending=active.length?active:seating;
  if(!pending.length)return result;
  // Lay the first aisle towards the centre of the equipment programme, then
  // connect nearby activity entrances. Benches attach to this network last.
  const cx=pending.reduce((sum,f)=>sum+f.cx,0)/pending.length;
  const cy=pending.reduce((sum,f)=>sum+f.cy,0)/pending.length;
  const centreDist=f=>(f.cx-cx)**2+(f.cy-cy)**2;
  const first=pending.reduce((best,f)=>centreDist(f)<centreDist(best)?f:best);
  const edgeCost=edgeCosts(grid),network=new Set([gate]),paths=[];
  const scratch={targetIndex:new Int16Array(grid.n),penalty:new Uint8Array(grid.n),
    distance:new Int32Array(5*grid.n),parent:new Int32Array(5*grid.n)};
  const inward=(directions.indexOf(side)+2)%4,activityCount=active.length;
  while(active.length||seating.length){
    const group=active.length?active:seating;
    const branch=attach(grid,paths.length?group:[first],network,gate,inward,edgeCost,scratch);
    if(!branch)throw new Error('Reachable approach disconnected from route');
    const {target,path}=branch,points=path.map(c=>point(c,grid.w));
    for(const c of path)network.add(c);
    paths.push(path);
    const itemId=target.item.id;
    result.branches.push({itemId,group:target.group,points});
    const destination={itemId,group:target.group,cell:points.at(-1)};
    if(target.seatFront!==null){
      destination.approachSide=target.approaches.find(a=>a.cell===path.at(-1)).approachSide;
      destination.frontReachable=target.approaches.some(a=>a.approachSide==='front');
    }
    result.destinations.push(destination);
    // Only cells beyond this branch's first cell are new: no repeated edges.
    result.lengthM+=path.length-1;
    group.splice(group.indexOf(target),1);
  }
  Object.assign(result,widen(grid,paths,activityCount));result.areaM2=result.cells.length;
  return result;
}
