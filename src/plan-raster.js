import {metrics,compressedGlyphs} from './plan-font.js';

import {pathColors} from '../public/path-outline.js';

const colors = ['ffffff','152a39','526675','174b97','dce9fa','deE5e8','bac9cf','e4e9ec','267d74','efae68','51728c','f2f6f7',pathColors.surface.slice(1),pathColors.edge.slice(1),pathColors.entrance.slice(1)];
export const ink={paper:0,dark:1,muted:2,blue:3,pale:4,grid:5,major:6,cut:7,green:8,body:9,outline:10,light:11,path:12,pathEdge:13,entrance:14};
const rgb=hex=>[0,2,4].map(start=>parseInt(hex.slice(start,start+2),16));
const palette=colors.map(rgb);
const ramps=new Map();
function ramp(foreground,background) {
  const key=foreground*256+background;
  if(ramps.has(key))return ramps.get(key);
  const shades=[background],fg=palette[foreground],bg=palette[background];
  for(let i=1;i<15;i++){
    const color=fg.map((v,c)=>Math.round(bg[c]+(v-bg[c])*i/15));
    if(palette.length>=256)throw Error('Drawing palette overflow');
    shades.push(palette.length);palette.push(color);
  }
  shades.push(foreground);ramps.set(key,shades);return shades;
}
// A fixed palette makes identical plans byte-for-byte stable in warm and cold workers.
for(const [fg,bg] of [[ink.dark,ink.paper],[ink.blue,ink.paper],[ink.muted,ink.paper],[ink.paper,ink.blue],[ink.muted,ink.light],[ink.muted,ink.cut]])ramp(fg,bg);
let fontBytes;
async function glyphs(){
  if(!fontBytes){
    const data=Uint8Array.from(atob(compressedGlyphs),c=>c.charCodeAt(0));
    fontBytes=new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer().then(buffer=>new Uint8Array(buffer));
  }
  return fontBytes;
}
const crcTable=Uint32Array.from({length:256},(_,value)=>{
  let c=value;for(let i=0;i<8;i++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;
});
const u32=n=>Uint8Array.of(n>>>24,n>>>16,n>>>8,n);
function chunk(name,body){
  const out=new Uint8Array(body.length+12);
  out.set(u32(body.length));out.set(new TextEncoder().encode(name),4);out.set(body,8);
  let crc=0xffffffff;for(let i=4;i<out.length-4;i++)crc=crcTable[(crc^out[i])&255]^(crc>>>8);
  out.set(u32(crc^0xffffffff),out.length-4);return out;
}
export async function raster(width,height) {
  const atlas=await glyphs(),stride=width+1;
  // Column zero is the PNG filter byte, followed by one palette index per pixel.
  const pixels=new Uint8Array(stride*height);
  function rect(x,y,w,h,color){
    const x0=Math.max(0,Math.round(x)),x1=Math.min(width,Math.round(x+w));
    const y0=Math.max(0,Math.round(y)),y1=Math.min(height,Math.round(y+h));
    if(x0>=x1)return;
    for(let row=y0;row<y1;row++)pixels.fill(color,row*stride+1+x0,row*stride+1+x1);
  }
  function dot(x,y,color){if(x>=0&&x<width&&y>=0&&y<height)pixels[y*stride+x+1]=color;}
  function line(x,y,endX,endY,color,weight=1) {
    x=Math.round(x);y=Math.round(y);endX=Math.round(endX);endY=Math.round(endY);
    if(y===endY){rect(Math.min(x,endX),y-Math.floor(weight/2),Math.abs(endX-x)+1,weight,color);return;}
    if(x===endX){rect(x-Math.floor(weight/2),Math.min(y,endY),weight,Math.abs(endY-y)+1,color);return;}
    const dx=Math.abs(endX-x),dy=-Math.abs(endY-y),sx=x<endX?1:-1,sy=y<endY?1:-1;
    let err=dx+dy;
    for(;;){
      if(weight===1)dot(x,y,color);else rect(x-1,y-1,weight,weight,color);
      if(x===endX&&y===endY)break;
      const two=2*err;if(two>=dy){err+=dy;x+=sx;}if(two<=dx){err+=dx;y+=sy;}
    }
  }
  function box(x,y,w,h,color,weight=1){line(x,y,x+w,y,color,weight);line(x+w,y,x+w,y+h,color,weight);line(x+w,y+h,x,y+h,color,weight);line(x,y+h,x,y,color,weight);}
  function dashed(x,y,w,h,color){
    for(let i=0;i<w;i+=10){line(x+i,y,x+Math.min(i+6,w),y,color);line(x+i,y+h,x+Math.min(i+6,w),y+h,color);}
    for(let j=0;j<h;j+=10){line(x,y+j,x,y+Math.min(j+6,h),color);line(x+w,y+j,x+w,y+Math.min(j+6,h),color);}
  }
  function circle(cx,cy,r,color){
    cx=Math.round(cx);cy=Math.round(cy);
    for(let y=-r;y<=r;y++){const half=Math.floor(Math.sqrt(r*r-y*y));rect(cx-half,cy+y,2*half+1,1,color);}
  }
  const glyph=c=>metrics[c]||metrics['?'];
  const measure=(s,size)=>Array.from(String(s)).reduce((n,c)=>n+glyph(c)[5]*size/40,0);
  function text(x,baseline,s,size,fg=ink.dark,opts={}){
    const bg=opts.bg??ink.paper;
    let content=String(s).normalize('NFC').replace(/[\u00a0\u202f]/g,' ');
    if(opts.maxWidth){
      const chars=Array.from(content);
      if(measure(content,size)>opts.maxWidth){
        while(chars.length && measure(chars.join('')+'…',size)>opts.maxWidth)chars.pop();
        content=chars.join('')+'…';
      }
    }
    if(opts.align==='right')x-=measure(content,size);
    if(opts.align==='center')x-=measure(content,size)/2;
    const shades=ramp(fg,bg),scale=size/40;
    for(const c of content){
      const [offset,left,top,w,h,advance]=glyph(c);
      const destX=Math.round(x+left*scale),destY=Math.round(baseline+top*scale);
      const dw=Math.round(w*scale),dh=Math.round(h*scale);
      for(let yy=0;yy<dh;yy++){
        const sy=Math.min(h-1,Math.max(0,(yy+.5)/scale-.5)),iy=Math.floor(sy),fy=sy-iy;
        const a=offset+iy*w,b=offset+Math.min(iy+1,h-1)*w;
        for(let xx=0;xx<dw;xx++){
          const sx=Math.min(w-1,Math.max(0,(xx+.5)/scale-.5)),ix=Math.floor(sx),fx=sx-ix,nx=Math.min(ix+1,w-1);
          const value=(atlas[a+ix]*(1-fx)+atlas[a+nx]*fx)*(1-fy)+(atlas[b+ix]*(1-fx)+atlas[b+nx]*fx)*fy;
          const level=Math.round(value/17);if(level)dot(destX+xx,destY+yy,shades[level]);
        }
      }
      x+=advance*scale;
    }
  }
  async function png(){
    const zipped=await new Response(new Blob([pixels]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer();
    const pieces=[Uint8Array.of(137,80,78,71,13,10,26,10),chunk('IHDR',Uint8Array.of(...u32(width),...u32(height),8,3,0,0,0)),chunk('PLTE',Uint8Array.from(palette.flat())),chunk('IDAT',new Uint8Array(zipped)),chunk('IEND',new Uint8Array())];
    const out=new Uint8Array(pieces.reduce((n,p)=>n+p.length,0));let pos=0;
    for(const p of pieces){out.set(p,pos);pos+=p.length;}return out;
  }
  return {rect,line,box,dashed,circle,measure,text,png};
}
