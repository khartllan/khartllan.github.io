// Planet-fixed orthographic projection. All distances in the renderer are
// normalized by the 8,107 km reference radius, including the occluding discs.
const RAD = Math.PI / 180, TAU = Math.PI * 2, R = 8107000;
const BODIES = ['Hagan', 'Arshalrik', 'Nussalente'];
const BODY_COLORS = ['#ffd184', '#9fe3d3', '#b4c4ff'];
const RADII = [778400000 / R, 552000 / R, 1303000 / R];
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const wrap = lon => lon - 360 * Math.floor((lon + 180) / 360);
const norm = v => Math.hypot(...v);
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const locationText = (lat,lon,n=1) =>
  Math.abs(lat).toFixed(n) + '°' + (lat<0?'S':'N') + '  ' + Math.abs(lon).toFixed(n) + '°' + (lon<0?'W':'E');
const unit = (lat,lon) => [
  Math.cos(lon*RAD)*Math.cos(lat*RAD), Math.sin(lon*RAD)*Math.cos(lat*RAD), Math.sin(lat*RAD)
];
const geodetic = v => ({lat:Math.atan2(v[2],Math.hypot(v[0],v[1]))/RAD, lon:wrap(Math.atan2(v[1],v[0])/RAD)});
const basis = (lat,lon) => [unit(0,lon+90),unit(lat+90,lon),unit(lat,lon)];
function fixedBodies(frame, period) {
  if (!frame) return [];
  const a = -(frame.t_s % period)*TAU/period, c=Math.cos(a), s=Math.sin(a);
  return BODIES.map((name,i)=>{
    const [x,y,z] = i ? frame.moons[name] : frame.positions.Khartlan.map(v=>-v);
    const v=[(x*c-y*s)/R,(x*s+y*c)/R,z/R];
    return {v,...geodetic(v),name,color:BODY_COLORS[i]};
  });
}

const FRAGMENT = `#version 300 es
precision highp float;
out vec4 color;
uniform sampler2D tex;
uniform vec3 eye;
uniform mat3 axis;
uniform vec3 star, nearMoon, farMoon, radii;
uniform bool lighting, eclipses;
const float PI=3.14159265359;
float overlap(vec3 sun, vec3 occ, float sr, float mr) {
  // Disc intersection area, normalized to the apparent solar radius.
  float chord=length(normalize(sun)-normalize(occ));
  if (chord > .025) return 0.;
  float r=asin(sr/length(sun)), q=asin(mr/length(occ))/r;
  float d=2.*asin(.5*chord)/r;
  if(d>=1.+q)return 0.;
  if(d<=abs(q-1.))return min(1.,q*q);
  float a=clamp((d*d+1.-q*q)/(2.*d),-1.,1.);
  float b=clamp((d-a)/q,-1.,1.);
  return clamp((acos(a)+q*q*acos(b)-d*sqrt(max(0.,1.-a*a)))/PI,0.,1.);
}
void main(){
  vec2 p=(gl_FragCoord.xy-eye.xy)/eye.z;
  float f=dot(p,p), z=sqrt(max(0.,1.-f));
  vec3 n=axis*vec3(p,z);
  float u=.5+atan(n.y,n.x)/(2.*PI),v=.5-asin(clamp(n.z,-1.,1.))/PI;
  vec2 uv=vec2(u,v);
  vec2 dx=dFdx(uv),dy=dFdy(uv);
  dx.x-=round(dx.x);dy.x-=round(dy.x);
  if (f>1.) {color=vec4(0);return;}
  vec3 base=textureGrad(tex,uv,dx,dy).rgb;
  vec3 sun=star-n;
  float day=dot(n,normalize(sun));
  float light=lighting ? smoothstep(-.13,.20,day) : 1.;
  float shadow=0.;
  if(eclipses && day>0.) {
    shadow=max(overlap(sun,nearMoon-n,radii.x,radii.y),overlap(sun,farMoon-n,radii.x,radii.z));
  }
  float rim=pow(1.-z,3.);
  vec3 night=base*vec3(.25,.34,.45)+vec3(.006,.015,.038);
  vec3 lit=base*(lighting ? .80+.34*sqrt(max(0.,day)) : 1.);
  vec3 rgb=mix(night,lit,light)*(1.-.93*shadow);
  if(lighting)rgb+=vec3(.14,.079,.038)*exp(-abs(day)*24.);
  rgb+=vec3(.21,.51,.80)*rim*(.28+.70*light);
  color=vec4(rgb,1.);
}`;

function gpu(canvas, gl, images) {
  const program=gl.createProgram();
  for (const [type,source] of [[gl.VERTEX_SHADER,`#version 300 es
    void main() {
      vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
      gl_Position=vec4(p*2.-1.,0.,1.);
    }`],[gl.FRAGMENT_SHADER,FRAGMENT]]) {
    const shader=gl.createShader(type);
    gl.shaderSource(shader,source);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const loc=name=>gl.getUniformLocation(program,name);
  const textures=images.map(image=>{
    const tex=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,tex);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
    gl.generateMipmap(gl.TEXTURE_2D);
    return tex;
  });
  gl.uniform3fv(loc('radii'),RADII);
  return {
    draw({w,h,r,axes,bodies,light,shadow,map}) {
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.bindTexture(gl.TEXTURE_2D,textures[map]);
      gl.uniform3f(loc('eye'),canvas.width/2,canvas.height/2,r*canvas.width/w);
      gl.uniformMatrix3fv(loc('axis'),false,axes.flat());
      ['star','nearMoon','farMoon'].forEach((name,i)=>{
        gl.uniform3fv(loc(name),bodies[i]?.v || [1e6,0,0]);
      });
      gl.uniform1i(loc('lighting'),light&&bodies.length!==0);
      gl.uniform1i(loc('eclipses'),shadow&&bodies.length!==0);
      gl.drawArrays(gl.TRIANGLES,0,3);
    },
    release(){
      textures.forEach(tex=>gl.deleteTexture(tex));
      gl.deleteProgram(program);
    }
  };
}

// Same normalized disc intersection as in the shader.
function shadowFraction(d, q){
  if(d>=1+q)return 0;
  if(d<=Math.abs(q-1))return Math.min(1,q*q);
  const a=clamp((d*d+1-q*q)/(2*d),-1,1);
  const b=clamp((d-a)/q,-1,1);
  return clamp((Math.acos(a)+q*q*Math.acos(b)-d*Math.sqrt(Math.max(0,1-a*a)))/Math.PI,0,1);
}

// A texture lookup and analytic lighting fallback for browsers with WebGL disabled.
function cpu(canvas,images) {
  const c=canvas.getContext('2d');
  const tile=document.createElement('canvas'), tc=tile.getContext('2d');
  let texture, current;
  return {
    draw({w,h,r,axes,bodies,light,shadow,map,fast}) {
      if(current!==map){
        const img=images[map];
        tile.width=img.width;tile.height=img.height;
        tc.drawImage(img,0,0);
        texture=tc.getImageData(0,0,tile.width,tile.height).data;
        current=map;
      }
      const scale=Math.min(1,(fast?470:1024)/Math.min(w,h));
      canvas.width=Math.round(w*scale); canvas.height=Math.round(h*scale);
      const width=canvas.width,height=canvas.height,radius=r*scale;
      const surface=c.createImageData(width,height),pixels=surface.data;
      const [east,north,center]=axes;
      const solar=bodies.length && bodies[0].v.map(v=>v/norm(bodies[0].v));
      const moons=bodies.slice(1).filter(body=>solar && dot(body.v,solar)>.99*norm(body.v));
      for(let j=0;j<height;j++){
        const y=(height*.5-j-.5)/radius;
        if (y*y>=1) continue;
        const dx=radius*Math.sqrt(1-y*y);
        for(let i=Math.max(0,Math.ceil(width/2-dx-.5));i<Math.min(width,width/2+dx-.5);i++){
          const x=(i+.5-width*.5)/radius,z=Math.sqrt(Math.max(0,1-x*x-y*y));
          const a=east[0]*x+north[0]*y+center[0]*z;
          const b=east[1]*x+north[1]*y+center[1]*z;
          const d=east[2]*x+north[2]*y+center[2]*z;
          const col=Math.floor((.5+Math.atan2(b,a)/TAU)*tile.width)%tile.width;
          const row=clamp(Math.floor((.5-Math.asin(clamp(d,-1,1))/Math.PI)*tile.height),0,tile.height-1);
          const t=4*(row*tile.width+col),offset=4*(i+j*width);
          const day=solar ? a*solar[0]+b*solar[1]+d*solar[2] : 1;
          const f=(light && solar) ? clamp((day+.13)/.33,0,1) : 1;
          let value=(light && solar) ? .33 + (.47+.34*Math.sqrt(Math.max(0,day)))*f : 1;
          if (shadow && day>0 && moons.length){
            const v=bodies[0].v,sx=v[0]-a,sy=v[1]-b,sz=v[2]-d;
            const ds=Math.sqrt(sx*sx+sy*sy+sz*sz),sr=Math.asin(RADII[0]/ds);
            let obscured=0;
            for(const moon of moons){
              const mx=moon.v[0]-a,my=moon.v[1]-b,mz=moon.v[2]-d;
              const length=Math.sqrt(mx*mx+my*my+mz*mz);
              const separation=Math.acos(clamp((mx*sx+my*sy+mz*sz)/(length*ds),-1,1));
              const mr=Math.asin(RADII[BODIES.indexOf(moon.name)]/length);
              obscured=Math.max(obscured,shadowFraction(separation/sr,mr/sr));
            }
            value*=1-.93*obscured;
          }
          const rim=(1-z)**3*(.28+.70*f);
          pixels[offset]=texture[t]*value+54*rim;
          pixels[offset+1]=texture[t+1]*value+130*rim;
          pixels[offset+2]=texture[t+2]*value+204*rim+12*(1-f);
          pixels[offset+3]=255;
        }
      }
      c.putImageData(surface,0,0);
    },
    release(){texture=null;}
  };
}

function texture(src){
  return new Promise((resolve,reject)=>{
    const image=new Image();
    image.onload=()=>resolve(image);
    image.onerror=()=>reject(Error('지도 자료를 불러오지 못했습니다.'));
    image.src=new URL('./assets/'+src, import.meta.url).href;
  });
}

const CLIMATE = [["", "바다", "#28637a"], ["Af", "열대 우림", "#0000ff"], ["Am", "열대 몬순", "#00b6ff"], ["Aw", "열대 사바나", "#8ed6fd"], ["BWh", "고온 사막", "#ff0000"], ["BWk", "저온 사막", "#ffcaca"], ["BSh", "고온 스텝", "#fbd300"], ["BSk", "저온 스텝", "#ffeea7"], ["Csa", "지중해성 · 고온 여름", "#ffff00"], ["Csb", "지중해성 · 온난 여름", "#e5e500"], ["Csc", "지중해성 · 짧고 서늘한 여름", "#caca00"], ["Cwa", "온대 겨울 건조 · 고온 여름", "#caffca"], ["Cwb", "온대 겨울 건조 · 온난 여름", "#a7e5a7"], ["Cwc", "온대 겨울 건조 · 짧고 서늘한 여름", "#7cca7c"], ["Cfa", "온난 습윤", "#e5ff97"], ["Cfb", "서안 해양성", "#a7ff97"], ["Cfc", "아극 해양성", "#7ce500"], ["Dsa", "냉대 여름 건조 · 고온 여름", "#f3bbff"], ["Dsb", "냉대 여름 건조 · 온난 여름", "#da9fee"], ["Dsc", "아한대 · 여름 건조", "#bb7cd3"], ["Dsd", "아한대 · 극한 겨울·여름 건조", "#a059b3"], ["Dwa", "냉대 겨울 건조 · 고온 여름", "#d6d8ff"], ["Dwb", "냉대 겨울 건조 · 온난 여름", "#afb6e5"], ["Dwc", "아한대 · 겨울 건조", "#9397e5"], ["Dwd", "아한대 · 극한 겨울·겨울 건조", "#7c00c0"], ["Dfa", "냉대 습윤 · 고온 여름", "#00ffff"], ["Dfb", "냉대 습윤 · 온난 여름", "#81e5ff"], ["Dfc", "아한대 · 연중 습윤", "#00baba"], ["Dfd", "아한대 · 극한 겨울·연중 습윤", "#008ea4"], ["ET", "툰드라", "#dadada"], ["EF", "빙설", "#acacac"], ["", "호수", "#4c9fb0"]];

function stars(canvas,w,h) {
  const c=canvas.getContext('2d');
  canvas.width=Math.round(w);canvas.height=Math.round(h);
  let seed=41;
  const rand=() => ((seed=(1664525*seed+1013904223)>>>0)/4294967296);
  for (let i=0;i<w*h/680;i++) {
    c.beginPath();
    c.arc(rand()*w,rand()*h,.23+rand()**5*.75,0,TAU);
    c.fillStyle=rand()<.14?'#ffe2bb':'#bed7f7';
    c.globalAlpha=.17+.54*rand();
    c.fill();
  }
}

export function mount(root,app) {
  const {icon}=app;
  const S=app.state, config=app.config;
  const tool=(id,symbol,label)=>`<button class="icon-btn" data-action="${id}" title="${label}" aria-label="${label}">${icon(symbol)}</button>`;
  const flag=(id,label,checked=true)=>`<label><input type="checkbox" data-flag="${id}" ${checked?'checked':''}>${label}</label>`;
  root.innerHTML=`<div class="glb-view">
    <section class="glb-stage" aria-label="카르틀란 구면 지도">
      <canvas class="glb-stars" aria-hidden="true"></canvas>
      <canvas class="glb-surface" aria-hidden="true"></canvas>
      <canvas class="glb-ink" tabindex="0" aria-label="방향키로 회전, 더하기와 빼기로 확대와 축소, Enter로 중앙의 관측지 선택"></canvas>
      <div class="glb-camera">
        <div class="glb-switch">
          <button data-action="relief" aria-pressed="true">지형</button><button data-action="climate" aria-pressed="false">쾨펜 기후</button>
        </div>
        <span class="glb-coords"></span>
      </div>
      <div class="glb-zoom">
        ${tool('in','plus','확대')}${tool('out','minus','축소')}
        ${tool('locate','pin','관측지로 이동')}${tool('reset','reset','전체 보기')}
      </div>
      <div class="glb-guide"><span>드래그로 회전 · 휠로 확대 · 클릭으로 관측지 지정</span><output></output></div>
      <div class="glb-loading" role="status">지형을 불러오는 중…</div>
    </section>
    <aside class="glb-panel">
      <section>
        <h3>${icon('pin',16)}관측지</h3>
        <div class="glb-site">
          <select class="glb-sites" aria-label="관측지 선택"></select>
          ${tool('save','plus','현재 위치에 도시나 관측지 저장')}
          ${tool('remove','close','저장한 관측지 지우기')}
        </div>
        <form class="glb-form" hidden>
          <input maxlength="36" required placeholder="도시 또는 관측지 이름" aria-label="저장할 이름">
          <button type="submit">저장</button>
        </form>
        <div class="glb-position"></div>
        <div class="glb-zone"></div>
        <button class="primary glb-launch" data-action="sky">${icon('sky',17)} 이곳에서 하늘 보기</button>
      </section>
      <section>
        <h3>${icon('globe',16)}지도 표시</h3>
        <div class="glb-flags">
          ${flag('light','낮과 밤')}${flag('grid','경위선')}
          ${flag('markers','생활권·도시')}${flag('points','천체 직하점')}
        </div>
        <div class="glb-legend" hidden></div>
        <div class="glb-bodies">${BODIES.map((name,i)=>`<button data-center="${i}" title="직하점으로 이동"><span style="color:${BODY_COLORS[i]}">${icon(i?'moon':'sun',14)} ${app.label(name)}</span><span>—</span></button>`).join('')}</div>
        <p>생활권 표시는 몰로볼그의 다섯 권역을 비교한 호안 표본입니다.</p>
      </section>
      <section>
        <h3>${icon('events',16)}일식의 중심 경로</h3>
        <div class="glb-choices">
          <select aria-label="일식을 일으키는 달" class="glb-moon">
            ${BODIES.slice(1).map(m=>`<option value="${m}">${app.label(m)}</option>`).join('')}
          </select>
          ${flag('path','경로',false)}
          ${flag('shadow','그림자')}
        </div>
        <div class="glb-jump">${tool('back','prev','이전 중심식')}
          <button data-action="jump" disabled>경로 계산 중…</button>
          ${tool('forward','next','다음 중심식')}
        </div>
        <p class="glb-period"></p>
        <div class="glb-passage" hidden>
          <input type="range" min="0" max="1000" value="500" aria-label="일식 그림자의 경로 시각">
          <button data-action="observe">${icon('sky',16)} 중심 경로에서 하늘 보기</button>
        </div>
        <p>선은 하간과 달의 중심을 잇는 축이 지나는 곳입니다. 시각을 이동해도 선택한 경로는 유지됩니다.</p>
      </section>
    </aside>
  </div>`;
  const $=selector=>root.querySelector(selector);
  const action=id=>$('[data-action="'+id+'"]');
  const flagEl=id=>$('[data-flag="'+id+'"]');
  const on=id=>flagEl(id).checked;
  const stage=$('.glb-stage'),ink=$('.glb-ink'), c=ink.getContext('2d');
  const sky=$('.glb-stars'), loading=$('.glb-loading'), sites=$('.glb-sites'), moon=$('.glb-moon');
  const form=$('.glb-form'), saveName=form.querySelector('input');
  const zoomLabel=$('.glb-guide output'), coords=$('.glb-coords'), zone=$('.glb-zone');
  let canvas=$('.glb-surface');
  let w=0,h=0,r=1,lat=S.lat*.61,lon=S.lon,zoom=1,axes,bodies=[],path=null;
  let refresh,drawer,layer=0,dead=false,scheduled=0,request,climateRequest,marks=[],loader;
  let siteKey='',images,ptr=null,animation=0,projection,initial=true;
  const touches=new Map();
  const buttons=Array.from(root.querySelectorAll('[data-center]'));
  const legend=$('.glb-legend');
  const passage=$('.glb-passage'), scrub=passage.querySelector('input');
  legend.innerHTML=CLIMATE.map(([code,name,color])=>`<span title="${name}"><i style="background:${color}"></i>${code||name}</span>`).join('');
  function invalidate() {
    if(!dead&&!scheduled) scheduled=requestAnimationFrame(draw);
  }
  function paintLocation(site,color,label,shape,blocks) {
    const [x,y,z]=project(unit(site.lat,site.lon));
    if(z<0 || x<0||y<0||x>w||y>h) return;
    const main=shape==='target', body=shape==='body';
    if(!body&&marks.some(m=>Math.hypot(m.x-x,m.y-y)<10))return;
    if(!body) marks.push({x,y,site});
    c.save();
    c.shadowColor='#07111c'; c.shadowBlur=3;
    c.fillStyle=main?'#ffda91':color;
    c.strokeStyle=body?color:'#13212f'; c.lineWidth=1.4;
    c.beginPath();c.arc(x,y,main?4.2:body?3.8:3.5,0,TAU);
    c.fill();c.stroke();
    if(body||main){
      c.strokeStyle=color;
      c.beginPath(); c.arc(x,y,main?8:7,0,TAU);c.stroke();
      if(body){
        for(let i=0;i<4;i++){
          const d=Math.cos(i*Math.PI/2),e=Math.sin(i*Math.PI/2);
          c.beginPath();c.moveTo(x+d*7,y+e*7);c.lineTo(x+d*11,y+e*11);c.stroke();
        }
      }
    }
    c.font=(main?'600 ':'500 ')+'12px sans-serif';
    c.textBaseline='middle';
    const text=label.length>17?label.slice(0,16)+'…':label;
    const tw=c.measureText(text).width, width=tw+14;
    const dx=x+width+22<w?13:-width-13;
    for(const dy of [0,-24,24]){
      const left=x+dx, top=y+dy-11;
      if (left<0 || top<0 || top+23>h || blocks.some(b=>left<b.x+b.w&&left+width>b.x&&top<b.y+b.h&&top+22>b.y)) continue;
      blocks.push({x:left-4,y:top-1,w:width+8,h:24});
      c.shadowBlur=0;
      c.fillStyle=main?'rgba(25,28,37,.88)':'rgba(4,13,25,.68)';
      c.beginPath();c.roundRect(left,top,width,22,5);c.fill();
      c.fillStyle=color;c.fillText(text,left+7,top+11.5);
      break;
    }
    c.restore();
  }
  function project(v) {
    return [w/2+r*dot(v,axes[0]),h/2-r*dot(v,axes[1]),dot(v,axes[2])];
  }
  function unproject(px,py) {
    const x=(px-w/2)/r, y=(h/2-py)/r;
    const d=1-x*x-y*y;
    if(d<0) return null;
    const z=Math.sqrt(d);
    return geodetic(axes[0].map((v,i)=>v*x+axes[1][i]*y+axes[2][i]*z));
  }
  function curve(points,color,width=1,dashes=[]) {
    let visible=false;
    c.beginPath();
    for(const v of points){
      const [x,y,z]=project(v);
      if(z<0){visible=false;continue;}
      if(visible)c.lineTo(x,y);
      else c.moveTo(x,y);
      visible=true;
    }
    c.strokeStyle=color;c.lineWidth=width;c.setLineDash(dashes);c.stroke();c.setLineDash([]);
  }
  function draw() {
    scheduled=0;
    if(dead||!w||!h)return;
    axes=basis(lat,lon);
    r=.435*Math.min(w,h)*zoom;
    const center=w/2, mid=h/2;
    c.clearRect(0,0,w,h);
    const light=on('light'),shadow=on('shadow'),fast=!!(ptr||S.playing||animation);
    drawer?.draw({w,h,r,axes,bodies,light,shadow,map:layer,fast});
    if (!drawer) return;
    c.save();
    c.beginPath();c.arc(center,mid,r,0,TAU);
    c.shadowColor='rgba(76,156,234,.90)';c.shadowBlur=13;
    c.strokeStyle='rgba(155,212,255,.66)';c.lineWidth=1.5;c.stroke();
    c.shadowBlur=32;c.strokeStyle='rgba(76,157,225,.3)';c.lineWidth=4;c.stroke();
    c.restore();
    if(on('grid')){
      const step=zoom<2.5?30:zoom<6?10:zoom<14?5:2;
      const spread=120/zoom;
      for(let l=Math.ceil(Math.max(lat-spread,-89)/step)*step;l<=Math.min(89,lat+spread);l+=step){
        const points=[];
        for(let j=-180;j<=180;j+=1)points.push(unit(l,j));
        curve(points,l===0?'#ffffff6c':'#d9edff40',l===0?1.1:.8,l===0?[6,4]:[]);
      }
      for(let l=-180;l<180;l+=step){
        const points=[];
        for(let j=Math.max(-90,Math.floor(lat-spread));j<=Math.min(90,Math.ceil(lat+spread));j++)points.push(unit(j,l));
        curve(points,'#d9edff40',.8);
      }
    }
    passage.hidden=!path||!on('path');
    if(!passage.hidden){
      curve(path.vectors,'#0a1019bb',4);
      curve(path.vectors,'#f7d180',1.9,[6,3]);
      for(const row of [path.line[0],path.line[path.line.length-1]]){
        const [x,y,z]=project(unit(row[1],row[2]));
        if(z>=0){c.fillStyle='#ffe8a5';c.beginPath();c.arc(x,y,3,0,TAU);c.fill();}
      }
      const t=S.frame?.t_s;
      scrub.value=clamp((S.t-path.start_s)/(path.end_s-path.start_s)*1000,0,1000);
      action('observe').disabled=S.t<path.start_s||S.t>path.end_s;
      scrub.setAttribute('aria-valuetext',app.formatDate(clamp(S.t,path.start_s,path.end_s)));
      if(t>=path.start_s && t<=path.end_s){
        const i=Math.max(1,path.line.findIndex(q=>q[0]>=t));
        const a=path.vectors[i-1],b=path.vectors[i],f=(t-path.line[i-1][0])/(path.line[i][0]-path.line[i-1][0]);
        const [x,y,z]=project(a.map((x,i)=>x+(b[i]-x)*f));
        if(z>=0){
          c.strokeStyle='#f7d180';c.lineWidth=1.4;c.beginPath();c.arc(x,y,10,0,TAU);c.stroke();
        }
      }
    }
    const blocks=[{x:0,y:0,w:196,h:76},{x:w-57,y:h-180,w:57,h:179}];
    marks=[];
    paintLocation(S,'#ffda91',S.siteName||'관측지','target',blocks);
    if(on('points'))for(const body of bodies)paintLocation(body,body.color,app.label(body.name),'body',blocks);
    if(on('markers'))for(const site of config.sites){
      if(Math.abs(site.lon-S.lon)<.00001&&Math.abs(site.lat-S.lat)<.00001)continue;
      paintLocation(site,site.custom?'#d6c4ff':'#b1ecdf',site.name,'point',blocks);
    }
    zoomLabel.textContent=zoom.toFixed(1)+'×';
    projection=locationText(lat,lon);
    if(!ink.matches(':hover')||ptr)coords.textContent=projection;
  }
  function resize() {
    w=stage.clientWidth;h=stage.clientHeight;
    const ratio=Math.min(window.devicePixelRatio||1,2);
    if(!w||!h)return;
    for(const cn of [canvas,ink]){
      cn.width=Math.round(w*ratio);cn.height=Math.round(h*ratio);
    }
    c.setTransform(ratio,0,0,ratio,0,0);
    stars(sky,w,h);invalidate();
  }
  function createDrawer(){
    if(dead||!images)return;
    try{
      const gl=canvas.getContext('webgl2',{alpha:true,antialias:false});
      if(!gl||gl.getParameter(gl.MAX_TEXTURE_SIZE)<images[0].width)throw Error('WebGL2 unavailable');
      drawer=gpu(canvas,gl,images);
      canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();fallback();});
    }catch{
      fallback();
    }
    loading.hidden=true;
    invalidate();
  }
  function fallback(){
    if(dead)return;
    const old=canvas;
    canvas=old.cloneNode();
    old.replaceWith(canvas);
    drawer=cpu(canvas,images);
    invalidate();
  }
  function lookAt(target,reset=false){
    initial=false;
    cancelAnimationFrame(animation);
    const start=performance.now(),a=lat,b=lon,z=zoom;
    const dl=wrap(target.lon-lon);
    const move=now=>{
      const k=clamp((now-start)/450,0,1);
      const f=k*k*(3-2*k);
      lat=a+(target.lat-a)*f;lon=wrap(b+dl*f);
      if(reset)zoom=z+(1-z)*f;
      animation=k<1?requestAnimationFrame(move):0;
      invalidate();
    };
    animation=requestAnimationFrame(move);
  }
  function stopMotion(){
    initial=false;
    cancelAnimationFrame(animation);animation=0;
  }
  function scaleBy(amount,anchor){
    stopMotion();
    const old=zoom;
    zoom=clamp(zoom*amount,.8,24);
    if(anchor&&zoom>1&&zoom>old){
      lat=clamp(lat+(anchor.lat-lat)*(1-old/zoom),-90,90);
      lon=wrap(lon+wrap(anchor.lon-lon)*(1-old/zoom));
    }
    invalidate();
  }
  function selectAt(px,py){
    const marker=marks.find(m=>Math.hypot(m.x-px,m.y-py)<9);
    if(marker?.site===S){lookAt(S);return;}
    const point=marker?.site||unproject(px,py);
    if(point)app.setSite(point);
  }
  function local(evt){
    const rect=ink.getBoundingClientRect();
    return [evt.clientX-rect.left,evt.clientY-rect.top];
  }
  const distance=()=>{
    const [a,b]=Array.from(touches.values());
    return Math.max(1,Math.hypot(a[0]-b[0],a[1]-b[1]));
  };
  ink.onpointerdown=e=>{
    if(e.button!==0)return;
    stopMotion();
    const [x,y]=local(e);
    ink.setPointerCapture(e.pointerId);
    touches.set(e.pointerId,[x,y]);
    ptr={x,y,lat,lon,zoom,moved:touches.size>1};
    if(touches.size>1)ptr.span=distance();
  };
  ink.onpointermove=e=>{
    const [x,y]=local(e);
    if(ptr&&touches.has(e.pointerId)){
      touches.set(e.pointerId,[x,y]);
      if(touches.size>1){
        zoom=clamp(ptr.zoom*distance()/ptr.span,.8,24);
      }else{
        const dx=x-ptr.x,dy=y-ptr.y;
        if(Math.hypot(dx,dy)>4)ptr.moved=true;
        if(ptr.moved){
          lat=clamp(ptr.lat+dy/(r*RAD),-90,90);
          lon=wrap(ptr.lon-dx/(r*RAD*Math.max(.3,Math.cos(ptr.lat*RAD))));
        }
      }
      invalidate();
    }else if(axes){
      const p=unproject(x,y);
      coords.textContent=p?locationText(p.lat,p.lon,2):projection;
    }
  };
  ink.onpointerleave=()=>{coords.textContent=projection||'';};
  ink.onpointerup=ink.onpointercancel=e=>{
    if(!touches.delete(e.pointerId)||!ptr)return;
    if(touches.size===1){
      const [x,y]=touches.values().next().value;
      ptr={x,y,lat,lon,zoom,moved:true};
    }else if(!touches.size){
      if(!ptr.moved&&e.type==='pointerup'&&axes)selectAt(...local(e));
      ptr=null;invalidate();
    }
  };
  ink.onwheel=e=>{
    e.preventDefault();
    scaleBy(Math.exp(clamp(-e.deltaY*.0018,-.55,.55)),axes?unproject(...local(e)):null);
  };
  ink.onkeydown=e=>{
    const k=e.key;
    if(['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','+','=','-','Enter','Home'].includes(k)){
      e.preventDefault();stopMotion();
      if(k==='Enter')app.setSite({lat,lon});
      if(k==='Home')lookAt(S,true);
      if(k==='+'||k==='='||k==='-')scaleBy(k==='-'?1/1.45:1.45);
      lat=clamp(lat+((k==='ArrowUp')-(k==='ArrowDown'))*10/zoom,-90,90);
      lon=wrap(lon+((k==='ArrowRight')-(k==='ArrowLeft'))*10/zoom);
      invalidate();
    }
  };
  action('in').onclick=()=>scaleBy(1.55);
  action('out').onclick=()=>scaleBy(1/1.55);
  action('reset').onclick=()=>lookAt({lat:0,lon:S.lon},true);
  action('locate').onclick=()=>lookAt(S);
  action('sky').onclick=()=>app.go('sky');

  function listSites(){
    const choices=config.sites.map((site,i)=>new Option(site.name,String(i)));
    sites.replaceChildren(new Option('직접 고른 위치',''),...choices);
    sites.options[0].disabled=true;
    const index=config.sites.findIndex(s=>Math.abs(s.lat-S.lat)<1e-6&&Math.abs(s.lon-S.lon)<1e-6&&(!S.siteName||s.name===S.siteName));
    sites.value=index<0?'':String(index);
    action('remove').hidden=!config.sites[index]?.custom;
    action('save').hidden=!action('remove').hidden;
  }
  sites.onchange=()=>{
    if(!sites.value)return;
    const place=config.sites[Number(sites.value)];
    app.setSite(place);
    lookAt(place);
  };
  action('save').onclick=()=>{
    form.hidden=!form.hidden;
    if(!form.hidden)saveName.focus();
  };
  form.onsubmit=e=>{
    e.preventDefault();
    const name=saveName.value.trim();
    if(!name){saveName.focus();return;}
    if(config.sites.some(site=>site.name===name)){app.notify('같은 이름의 관측지가 있습니다.');return;}
    const site={name,lat:S.lat,lon:S.lon,height_m:S.height_m};
    if(app.saveSite(site)===false)return;
    app.setSite(site);
    form.hidden=true;saveName.value='';
    listSites();invalidate();
  };
  action('remove').onclick=()=>{
    const place=config.sites[Number(sites.value)];
    if(!place?.custom)return;
    if(app.removeSite(place.name)){
      app.setSite({lat:S.lat,lon:S.lon,height_m:S.height_m});
      listSites();invalidate();
    }
  };
  function switchLayer(i){
    layer=i;
    action('relief').setAttribute('aria-pressed',String(!layer));
    action('climate').setAttribute('aria-pressed',String(!!layer));
    legend.hidden=!layer;
    invalidate();
  }
  action('relief').onclick=()=>switchLayer(0);
  action('climate').onclick=()=>switchLayer(1);
  for(const input of root.querySelectorAll('[data-flag]'))input.onchange=()=>{
    if(input===flagEl('path')&&on('path'))search(0,false);
    invalidate();
  };
  buttons.forEach((button,i)=>{button.onclick=()=>{
    if(bodies[i]){flagEl('points').checked=true;lookAt(bodies[i]);}
  };});
  function climateFallback(){
    if(!images)return;
    const tile=document.createElement('canvas');tile.width=tile.height=1;
    const context=tile.getContext('2d');
    const img=images[1];
    const x=clamp(Math.floor((S.lon/360+.5)*img.width),0,img.width-1);
    const y=clamp(Math.floor((.5-S.lat/180)*img.height),0,img.height-1);
    context.drawImage(img,x,y,1,1,0,0,1,1);
    const rgb=context.getImageData(0,0,1,1).data;
    const code=CLIMATE.findIndex(row=>parseInt(row[2].slice(1),16)===(rgb[0]<<16|rgb[1]<<8|rgb[2]));
    if(code>=0)setClimate(code,'개관도');
  }
  function setClimate(code,source){
    const [key,desc,color]=CLIMATE[code];
    const dot=document.createElement('i');dot.style.backgroundColor=color;
    zone.replaceChildren(dot,(key?key+' · ':'')+desc+'  ('+source+')');
  }
  function inspect(){
    listSites();
    $('.glb-position').textContent=locationText(S.lat,S.lon,3)+'  ·  '+Math.round(S.height_m).toLocaleString('ko-KR')+' m';
    const key=S.lat+','+S.lon;
    if(siteKey===key)return;
    if(siteKey)lookAt(S);
    siteKey=key;
    form.hidden=true;zone.textContent='지표 확인 중…';
    climateRequest?.abort();
    climateRequest=new AbortController();
    app.api('globe',{lat:S.lat,lon:S.lon},climateRequest.signal).then(({code})=>{
      if(dead||siteKey!==key)return;
      if(code!=null)setClimate(code,'500m');
      else loader.then(()=>{if(siteKey===key&&!dead)climateFallback();});
    }).catch(e=>{if(e.name!=='AbortError'&&!dead&&siteKey===key)zone.textContent='기후 정보 없음';});
  }
  function jump(){
    if(!path)return;
    flagEl('path').checked=true;
    flagEl('shadow').checked=true;
    app.setTime(path.peak_s);
    lookAt({lat:path.peak_lat,lon:path.peak_lon},true);
  }
  async function search(direction,jumpToEvent){
    request?.abort();
    const controller=request=new AbortController();
    const btn=action('jump'),detail=$('.glb-period');
    const t=(direction&&path)?path.peak_s:S.t;
    btn.disabled=true;btn.textContent='경로 계산 중…';
    try{
      const data=await app.api('globe',{t,moon:moon.value,next:direction},controller.signal);
      if(dead||controller.signal.aborted)return;
      if(!data.path){
        if(direction&&path){
          app.notify('그 방향의 한 기준년 안에 중심식이 없습니다.');
          btn.disabled=false;btn.textContent=path.title;
        }else{
          path=null;
          btn.textContent='중심식 없음';
          detail.textContent='선택한 시각 전후 한 기준년을 검색했습니다.';
        }
        return;
      }
      path=data.path;
      path.vectors=path.line.map(q=>unit(q[1],q[2]));
      btn.disabled=false;
      path.title=path.classification==='total'?'개기일식으로 이동':'금환일식으로 이동';
      btn.textContent=path.title;
      detail.textContent=app.formatDate(path.peak_s)+' · 지구 시간 '+Math.round((path.end_s-path.start_s)/60)+'분';
      if(jumpToEvent)jump();
    }catch(e){
      if(dead||e.name==='AbortError')return;
      path=null;btn.textContent='경로를 찾지 못했습니다';
      detail.textContent='달이나 시각을 바꾸고 다시 시도해 주세요.';
    }finally{
      invalidate();
    }
  }
  moon.onchange=()=>{path=null;search(0,false);invalidate();};
  action('jump').onclick=jump;
  scrub.oninput=()=>{
    if(!path)return;
    app.setTime(path.start_s+(path.end_s-path.start_s)*(+scrub.value/1000));
  };
  action('observe').onclick=async ()=>{
    if(!path)return;
    app.setPlaying(false);
    const i=Math.max(1,path.line.findIndex(q=>q[0]>=S.t));
    const a=path.vectors[i-1],b=path.vectors[i];
    const f=clamp((S.t-path.line[i-1][0])/(path.line[i][0]-path.line[i-1][0]),0,1);
    const point=geodetic(a.map((x,j)=>x+(b[j]-x)*f));
    await app.setSite({...point,name:'일식 중심 경로'});
    if(!dead)app.focus('Hagan');
  };
  action('back').onclick=()=>search(-1,true);
  action('forward').onclick=()=>search(1,true);
  const observer=new ResizeObserver(resize);
  observer.observe(stage);
  resize();
  loader=Promise.all([texture('globe-terrain.webp'),texture('globe-climate.png')]).then(assets=>{
    if(dead)return;
    images=assets;createDrawer();
  }).catch(e=>{if(!dead)loading.textContent=e.message;});
  search(0,false);
  return {
    update(reason){
      if(reason==='init'||reason==='site'||reason==='sites')inspect();
      if(reason==='init'||reason==='frame'){
        bodies=fixedBodies(S.frame,config.sidereal_s);
        if(initial&&bodies.length){
          initial=false;
          // Keep the observing site in view and include a slice of the lit hemisphere.
          lon=wrap(lon+clamp(wrap(bodies[0].lon-lon)*.32,-43,43));
        }
        bodies.forEach(({lat,lon},i)=>{buttons[i].lastElementChild.textContent=locationText(lat,lon);});
      }
      if(reason==='time'&&!S.playing&&!on('path')&&path&&Math.abs(S.t-path.peak_s)>config.day_s*2){
        clearTimeout(refresh);
        refresh=setTimeout(()=>{if(!dead&&!on('path'))search(0,false);},260);
      }
      if(reason!=='time')invalidate();
    },
    destroy(){
      dead=true;stopMotion();observer.disconnect();
      request?.abort();climateRequest?.abort();
      clearTimeout(refresh);cancelAnimationFrame(scheduled);drawer?.release();
      images=null;
    }
  };
}
