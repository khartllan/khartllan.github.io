import { request } from './bridge.js';
export const rad=Math.PI/180, turn=2*Math.PI;
export const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
export const wrap=x=>((x%360)+360)%360;
export const angle=x=>wrap(x+180)-180;
export const degrees=x=>Number.isFinite(x)?x.toFixed(1)+'°':'—';
export const axis=(lat,lon)=>[Math.cos(lat*rad)*Math.cos(lon*rad),Math.cos(lat*rad)*Math.sin(lon*rad),Math.sin(lat*rad)];
export const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export const coord=v=>[Math.asin(clamp(v[2],-1,1))/rad,wrap(Math.atan2(v[1],v[0])/rad)];
export const localVector=(alt,az)=>axis(alt,az);
export function orientation(state,config,t){
  const phi=state.lat*rad,theta=turn*(t%config.sidereal_s)/config.sidereal_s+state.lon*rad;
  const s=Math.sin(phi),c=Math.cos(phi),a=Math.sin(theta),b=Math.cos(theta);
  return [[-s*b,-s*a,c],[-a,b,0],[c*b,c*a,s]];
}
export function skyline(profile,az){
  if(!profile?.length)return 0;
  const i=wrap(az)/360*profile.length,j=Math.floor(i);
  const a=profile[j],b=profile[(j+1)%profile.length];
  return Array.isArray(a)?a[1]+(b[1]-a[1])*(i-j):a+(b-a)*(i-j);
}
export function fit(canvas){
  const {width:w,height:h}=canvas.getBoundingClientRect(),dpr=clamp(devicePixelRatio,1,2);
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
  }
  const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);
  return {w,h,ctx,dpr};
}
let loading;
export function starTable(){
  loading??=request('catalog').then(b=>{
    const table=new Float64Array(b),colors=[];
    for(let i=7;i<table.length;i+=8)colors.push('#'+table[i].toString(16).padStart(6,'0'));
    return {table,colors};
  }).catch(e=>{loading=null;throw e});
  return loading;
}
export function starVector(table,id,t) {
  const i=id*8,x=table[i]+table[i+3]*t,y=table[i+1]+table[i+4]*t,z=table[i+2]+table[i+5]*t,r=Math.hypot(x,y,z);
  return [x/r,y/r,z/r];
}
export function constellations(app){
  const records=app.load('constellations.v1',[]);
  return Array.isArray(records)?records.filter(r=>r&&typeof r.name==='string'&&typeof r.culture==='string'&&Array.isArray(r.ids)&&r.ids.length<=256&&r.ids.every(i=>Number.isInteger(i)&&i>=0&&i<24685)):[];
}
export function download(blob,filename){
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);link.download=filename;link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),3000);
}
export function paintStar(ctx,x,y,r,color,alpha){
  if(alpha<=.015)return;
  ctx.globalAlpha=clamp(alpha);
  if(r>1.9){
    const g=ctx.createRadialGradient(x,y,0,x,y,r*5);
    g.addColorStop(0,color+'a0');g.addColorStop(.23,color+'38');g.addColorStop(1,color+'00');
    ctx.fillStyle=g;ctx.fillRect(x-r*5,y-r*5,r*10,r*10);
  }
  ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,turn);ctx.fill();
  if(r>1.35){ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(x,y,r*.55,0,turn);ctx.fill()}
}
export function glow(ctx,x,y,r,color){
  const g=ctx.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,color+'88');g.addColorStop(.23,color+'24');g.addColorStop(1,color+'00');
  ctx.fillStyle=g;ctx.fillRect(x-r,y-r,r*2,r*2);
}
const textures=new Map();
function moonTexture(name){
  if(textures.has(name))return textures.get(name);
  const c=document.createElement('canvas');c.width=c.height=384;
  const ctx=c.getContext('2d');let seed=name==='Arshalrik'?178:962;
  const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296};
  ctx.fillStyle=name==='Arshalrik'?'#e7d8bd':'#b9d9e6';ctx.fillRect(0,0,384,384);
  for(let i=0;i<6000;i++){
    const x=rand()*384,y=rand()*384,r=.5+Math.pow(rand(),6)*(i<40?73:i<300?24:7);
    ctx.fillStyle=rand()<.7?'#1a23301d':'#fff3eb1f';ctx.beginPath();ctx.arc(x,y,r,0,turn);ctx.fill();
    if(i>=60){ctx.beginPath();ctx.strokeStyle='#fffce344';ctx.lineWidth=Math.max(.7,r*.15);ctx.arc(x,y,r,.1,2.9);ctx.stroke()}
  }
  textures.set(name,c);return c;
}
export function disc(ctx,x,y,r,b){
  if(!(r>0))return;
  ctx.save();ctx.translate(x,y);
  ctx.beginPath();ctx.arc(0,0,r,0,turn);ctx.clip();
  if(b.name==='Hagan'){ctx.fillStyle='#fff6d2';ctx.fillRect(-r,-r,2*r,2*r);ctx.restore();return}
  ctx.drawImage(moonTexture(b.name),-r,-r,2*r,2*r);
  const edge=ctx.createRadialGradient(0,0,r*.3,0,0,r);
  edge.addColorStop(0,'#ffffff1c');edge.addColorStop(.85,'#37303d18');edge.addColorStop(1,'#11172b59');
  ctx.fillStyle=edge;ctx.fillRect(-r,-r,2*r,2*r);
  ctx.rotate(((b.bright_limb_deg??90)-90)*rad);
  ctx.fillStyle=b.sun_overlap?'#040810':'#0c1528ed';ctx.beginPath();ctx.arc(0,0,r,Math.PI/2,Math.PI*1.5);
  const k=1-2*b.illuminated_fraction;
  for(let i=0;i<=80;i++){const a=(i/80-.5)*Math.PI;ctx.lineTo(Math.cos(a)*r*k,Math.sin(a)*r)}
  ctx.fill();
  if(b.in_shadow||b.center_in_penumbra){
    ctx.fillStyle=b.in_shadow?'#472221ce':'#45283375';ctx.fillRect(-r,-r,2*r,2*r);
  }
  ctx.restore();
}
export function visibilityLabel(body){
  return body.above_horizon?'지평선 위':'지평선 아래';
}
export function direction(az){
  return ['북','북동','동','남동','남','남서','서','북서'][Math.round(wrap(az)/45)%8];
}
export function canvasControls(canvas,drag,zoom,click){
  let last=null,moved=false,pointers=new Map(),pinch=0;
  const point=e=>{const box=canvas.getBoundingClientRect();return {x:e.clientX-box.x,y:e.clientY-box.y}};
  const spread=()=>{const [a,b]=pointers.values();return Math.hypot(a.x-b.x,a.y-b.y)};
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId);last=point(e);pointers.set(e.pointerId,last);moved=pointers.size>1;
    if(pointers.size===2)pinch=spread();
  };
  canvas.onpointermove=e=>{
    if(!pointers.has(e.pointerId))return;
    const p=point(e);pointers.set(e.pointerId,p);
    if(pointers.size===2){const size=spread();if(size>0&&pinch>0)zoom(pinch/size);pinch=size}
    else if(last&&(moved||Math.hypot(last.x-p.x,last.y-p.y)>3)){
      moved=true;drag(p.x-last.x,p.y-last.y);last=p;
    }
  };
  canvas.onpointerup=e=>{
    const p=point(e);if(!moved&&pointers.has(e.pointerId))click(p.x,p.y);
    pointers.delete(e.pointerId);last=pointers.values().next().value;
  };
  canvas.onpointercancel=()=>{pointers.clear();last=null};
  canvas.onwheel=e=>{e.preventDefault();zoom(Math.exp(clamp(e.deltaY*.0012,-.5,.5)))};
}
