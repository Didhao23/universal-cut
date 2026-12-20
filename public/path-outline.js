export const pathColors={surface:'#e2cba5',edge:'#9f8660',entrance:'#2c6054'};

// Trace the outside of the union of paved metre cells. Rings around holes run
// in the opposite direction to the outer ring, including at diagonal contacts.
const cache=new WeakMap();

export function pathOutline(paths,width) {
  if(!paths?.cells.length)return [];
  const cached=cache.get(paths);
  if(cached?.width===width)return cached.rings;
  const cells=new Set(paths.cells),stride=width+1,edges=new Map();
  const steps=[1,stride,-1,-stride];
  function edge(vertex,direction){
    edges.set(vertex,(edges.get(vertex)??0)|(1<<direction));
  }
  for(const cell of cells){
    const x=cell%width,y=Math.floor(cell/width),nw=y*stride+x;
    if(!cells.has(cell-width))edge(nw,0);
    if(x===width-1||!cells.has(cell+1))edge(nw+1,1);
    if(!cells.has(cell+width))edge(nw+stride+1,2);
    if(x===0||!cells.has(cell-1))edge(nw+stride,3);
  }
  const rings=[];
  while(edges.size){
    const [start,bits]=edges.entries().next().value;
    const startDirection=[0,1,2,3].find(d=>bits&(1<<d));
    let corner=start,direction=startDirection;
    const corners=[];
    do{
      const remaining=edges.get(corner)&~(1<<direction);
      if(remaining)edges.set(corner,remaining);
      else edges.delete(corner);
      corner+=steps[direction];
      // Keep the filled cell on our right when two rings share a corner.
      const available=edges.get(corner)??0;
      const next=corner===start?startDirection:
        [(direction+1)%4,direction,(direction+3)%4].find(d=>available&(1<<d));
      if(next!==direction)corners.push([corner%stride,Math.floor(corner/stride)]);
      direction=next;
    }while(corner!==start);
    rings.push(corners);
  }
  cache.set(paths,{width,rings});
  return rings;
}
