import {canvasControls} from './celestial.js';

// Orthographic projection of the inertial vectors returned by the atlas.
// A purely radial display transform is optional for the full stellar system.
const TAU = 2 * Math.PI;
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const norm = v => Math.hypot(...v);
const scale = (v,s) => v.map(x=>x*s);
const sub = (a,b) => a.map((x,i)=>x-b[i]);
const fmt = (x,n=2) => x.toLocaleString('ko-KR',{maximumFractionDigits:n});
const kinds = {star:'항성', planet:'행성', moon:'위성', comet:'혜성'};
const zero = [0,0,0];

function ellipse(row, angle) {
  const x = row.a*(Math.cos(angle)-row.e);
  const y = row.a*Math.sqrt(1-row.e**2)*Math.sin(angle);
  return row.x.map((v,i)=>v*x + row.y[i]*y);
}

function backdrop(w,h) {
  const paper = document.createElement('canvas');
  paper.width = w;
  paper.height = h;
  const c = paper.getContext('2d');
  const g = c.createRadialGradient(w*.56,h*.4,0,w*.56,h*.4,w*.76);
  g.addColorStop(0,'#11223b');
  g.addColorStop(.45,'#0a1425');
  g.addColorStop(1,'#050a13');
  c.fillStyle = g;
  c.fillRect(0,0,w,h);
  let seed = 172;
  const rand = () => ((seed = Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for (let i=0; i<w*h/630; i++) {
    const x=rand()*w, y=rand()*h, size=rand()**5*1.1+.24;
    c.globalAlpha=.14+rand()*.52;
    c.fillStyle=rand()<.15?'#f5cf87':'#acc9eb';
    c.fillRect(x,y,size,size);
  }
  return paper;
}

function glow(c,x,y,r,color) {
  const g=c.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,color+'95');
  g.addColorStop(.25,color+'38');
  g.addColorStop(1,color+'00');
  c.fillStyle=g;
  c.fillRect(x-r,y-r,r*2,r*2);
}

function sphere(c,x,y,r,row,light,selected) {
  const star=row.kind==='star', color=star?'#ffb958':row.color;
  if (r < .2) return;
  glow(c,x,y,r*(star?5:selected?3.6:2),color);
  const len=Math.hypot(light[0],light[1])||1;
  const u=light[0]/len, v=light[1]/len;
  const g=c.createRadialGradient(x+r*.47*u,y+r*.47*v,r*.02,x,y,r);
  g.addColorStop(0,star?'#fffbe1':'#fffeeb');
  g.addColorStop(.45,star?'#ffe2a1':color);
  g.addColorStop(1,star?'#f1a43d':'#192332');
  c.fillStyle=g;
  c.beginPath();c.arc(x,y,r,0,TAU);c.fill();
  if (!star && r > 1) {
    c.save();
    c.clip();
    const shade=c.createLinearGradient(x+r*u,y+r*v,x-r*u,y-r*v);
    shade.addColorStop(0,'#09122100');
    shade.addColorStop(.45,'#08112215');
    shade.addColorStop(.9,'#060c19ca');
    c.fillStyle=shade;
    c.fillRect(x-r,y-r,r*2,r*2);
    c.restore();
  }
}

export function mount(root,app) {
  const {icon,label}=app;
  root.innerHTML=`<div class="orb-view">
    <section class="orb-stage">
      <canvas aria-label="하간 항성계의 궤도. 방향키로 시점을 바꾸고 더하기와 빼기로 확대하거나 축소합니다" tabindex="0"></canvas>
      <div class="orb-tools">
        <div class="orb-tabs">
          <button data-mode="all">항성계</button><button data-mode="inner">내행성</button><button data-mode="moons">두 달</button>
        </div>
        <div class="orb-tabs">
          <button data-pitch="flat">평면</button><button data-pitch="tilt">입체</button>
        </div>
      </div>
      <div class="orb-zoom">
        <button data-action="in" aria-label="확대">${icon('plus')}</button>
        <button data-action="out" aria-label="축소">${icon('minus')}</button>
        <button data-action="home" aria-label="시점 초기화" title="시점 초기화">${icon('reset')}</button>
      </div>
      <div class="orb-caption"><span data-scale></span><span data-camera></span></div>
      <p class="orb-msg" role="status">궤도를 계산하고 있습니다</p>
    </section>
    <aside class="orb-inspector">
      <div class="orb-head"><span class="eyebrow">관측 대상</span>
        <button data-action="lock">${icon('eye',15)} <span>추적</span></button>
      </div>
      <label><select aria-label="천체 선택" data-pick></select></label>
      <div data-stat class="orb-stat"></div>
      <button class="orb-globe" data-action="explore"></button>
      <div class="orb-options">
        <strong>표시 설정</strong>
        <label><input type="checkbox" name="compressed">거리 압축</label>
        <label><input type="checkbox" name="real">실제 크기</label>
        <label><input type="checkbox" name="labels">천체 이름</label>
        <label><input type="checkbox" name="trail">이동 흔적</label>
        <label><input type="checkbox" name="apsides">근일점 · 원일점 · 승교점</label>
        <label><input type="checkbox" name="zone">생명 가능 영역</label>
      </div>
      <p class="orb-note"></p>
    </aside>
  </div>`;
  const $ = sel => root.querySelector(sel);
  const canvas=$('canvas'), c=canvas.getContext('2d'), message=$('.orb-msg');
  const picker=$('[data-pick]'), btnTrack=$('[data-action="lock"]');
  const opts={compressed:true,real:false,labels:true,trail:true,apsides:false,zone:true};
  let active='Khartlan', focus='all', locked=false, zoom=1, pitch=52, turn=-20, planar=false;
  let w=0,h=0,bg=null,data=null,hit=[],destroyed=false,pending=false,again=false;
  let lastFocus='', hovering='', raf=0;
  const ac=new AbortController();
  const rows=()=>focus==='moons'?
    [{...data.bodies.find(b=>b.name==='Khartlan'),position:zero,center:true},...data.moons]:
    data.bodies;
  const km=d=>fmt(d/1000,0)+' km';
  const au=d=>fmt(d/data.au,4)+' AU';
  const name=b=>label(b.name);
  const controls = () => {
    for (const button of root.querySelectorAll('[data-mode]'))
      button.setAttribute('aria-pressed',button.dataset.mode===focus);
    for (const button of root.querySelectorAll('[data-pitch]'))
      button.setAttribute('aria-pressed',(button.dataset.pitch==='flat')===planar);
    for (const input of root.querySelectorAll('.orb-options input')){
      input.checked=opts[input.name];
      input.parentElement.hidden=focus==='moons' && ['zone','compressed','apsides'].includes(input.name);
    }
    btnTrack.setAttribute('aria-pressed',locked);
    btnTrack.lastElementChild.textContent=locked?'추적 해제':'추적';
    btnTrack.disabled=active===(focus==='moons'?'Khartlan':'Hagan');
    if (!data) return;
    if (focus!==lastFocus) {
      picker.replaceChildren(...[...data.bodies,...data.moons].map(row=>new Option(
        name(row)+' · '+kinds[row.kind],row.name)));
      lastFocus=focus;
    }
    picker.value=active;
    $('[data-action="explore"]').innerHTML=active==='Khartlan'?
      `${icon('globe',16)} 카르틀란 지표 보기 ${icon('arrow',15)}`:
      `${icon('sky',16)} 하늘에서 찾기 ${icon('arrow',15)}`;
    const moonMode=focus==='moons';
    $('.orb-note').textContent=(moonMode?'두 달의 원궤도에 승교점 세차를 반영했습니다.':
        '가는 선은 현재 위치와 속도에서 추정한 타원입니다.')+
      (opts.trail?' 짙은 궤적은 직전 공전의 최대 20%입니다.':'')+
      (opts.real?' 작은 천체는 이름으로 찾으세요.':' 천체는 확대 표시합니다.');
    updateStats();
  };
  function updateStats() {
    if(!data)return;
    const selected=rows().find(r=>r.name===active);
    if (!selected) return;
    const sat=selected.kind==='moon',star=selected.kind==='star';
    const items=star?[
      ['표면 온도','5,843 K'],
      ['생명 가능 영역',data.habitable.map(d=>fmt(d/data.au)).join('–')+' AU'],
    ]:[
      [sat?'카르틀란 거리':'하간 거리',sat?km(norm(selected.position)):au(norm(data.bodies.find(b=>b.name===active).position))],
      ['공전 속력',fmt(selected.speed/1000,3)+' km/s'],
      ['공전 주기',selected.period>app.config.year_s*2?
        fmt(selected.period/app.config.year_s,3)+'년':fmt(selected.period/app.config.day_s,4)+'일'],
      ['궤도 경사',fmt(selected.inclination,4)+'°'],
      ['이심률',fmt(selected.e,6)],
    ];
    if(!sat&&!star)items.push(['근일점 거리',au(selected.a*(1-selected.e))],['원일점 거리',au(selected.a*(1+selected.e))]);
    items.push(['반지름',km(selected.radius)],['질량',selected.mass.toExponential(3).replace('e+',' × 10<sup>')+'</sup> kg']);
    $('[data-stat]').innerHTML=items.map(([k,v])=>`<div><span>${k}</span><b>${v}</b></div>`).join('');
  }
  function viewport(mode) {
    focus=mode;
    zoom=1;pitch=mode==='moons'?38:52;turn=-20;locked=false;planar=false;
    if(mode==='moons' && !data?.moons.some(b=>b.name===active))active='Arshalrik';
    if(mode!=='moons' && ['Arshalrik','Nussalente'].includes(active))active='Khartlan';
    if(mode==='inner')active='Khartlan';
    opts.compressed=mode==='all';
    opts.real=false;
    controls(); schedule();
  }
  function choose(id) {
    if(!data)return;
    if (data.moons.some(s=>s.name===id) && focus!=='moons')viewport('moons');
    else if(focus==='moons' && !['Arshalrik','Nussalente','Khartlan'].includes(id))viewport('all');
    else if(focus==='inner' && data.bodies.some(b=>b.name===id && b.a>4.6*data.au))viewport('all');
    active=id;
    if(active===(focus==='moons'?'Khartlan':'Hagan'))locked=false;
    controls();schedule();
  }
  function magnify(factor) {
    zoom=clamp(zoom*factor,.3,opts.real?2e6:100);
    schedule();
  }
  function action(id) {
    if(id==='explore')return active==='Khartlan'?app.go('globe'):app.focus(active);
    if(id==='in'||id==='out')return magnify(id==='in'?1.55:1/1.55);
    if(id==='home')return viewport(focus);
    if(id==='lock'){locked=!locked;controls();schedule();}
  }
  root.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>action(b.dataset.action));
  root.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>viewport(b.dataset.mode));
  root.querySelectorAll('[data-pitch]').forEach(b=>b.onclick=()=>{
    planar=b.dataset.pitch==='flat';pitch=planar?90:52;controls();schedule();
  });
  root.querySelectorAll('.orb-options input').forEach(input=>input.onchange=()=>{
    opts[input.name]=input.checked;
    if(opts.real)opts.compressed=false;
    if(input.name==='compressed' && input.checked){opts.real=false;opts.compressed=true;}
    if(!opts.real)zoom=Math.min(zoom,100);
    controls(); schedule();
    if(input.name==='trail')fetchState();
  });
  picker.onchange=()=>choose(picker.value);
  const hitAt=(x,y)=>hit.find(b=>Math.hypot(x-b.x,y-b.y)<Math.max(b.r+6,15))?.id||'';
  canvasControls(canvas,(dx,dy)=>{
    turn+=dx*.45;
    if(!planar)pitch=clamp(pitch-dy*.35,-90,90);
    schedule();
  },factor=>magnify(1/factor),(x,y)=>{
    const id=hitAt(x,y);
    if(id)choose(id);
  });
  canvas.addEventListener('pointermove',e=>{
    if(e.buttons)return;
    const next=hitAt(e.offsetX,e.offsetY);
    if(next!==hovering){hovering=next;canvas.style.cursor=hovering?'pointer':'grab';schedule();}
  });
  canvas.ondblclick=e=>{
    const id=hitAt(e.offsetX,e.offsetY);
    if(id==='Khartlan') (focus==='moons'?app.go('globe'):viewport('moons'));
    else if(id){choose(id);locked=!btnTrack.disabled;controls();magnify(2);}
  };
  canvas.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp','+','=','-','0'].includes(e.key))return;
    e.preventDefault();
    if(e.key==='0')return viewport(focus);
    if(['+','=','-'].includes(e.key))return magnify(e.key==='-'?.7:1.4);
    if(e.key==='ArrowLeft'||e.key==='ArrowRight')turn+=e.key==='ArrowLeft'?-7:7;
    else if(!planar)pitch=clamp(pitch+(e.key==='ArrowUp'?7:-7),-90,90);
    schedule();
  };
  function schedule() {
    if(!raf && !destroyed)raf=requestAnimationFrame(()=>{raf=0; paint();});
  }
  function paint(){
    if(!data||!w||!h)return;
    const moonMode=focus==='moons';
    const objects=rows();
    const radius=moonMode?data.moons[1].a:focus==='inner'?4.72*data.au:
      Math.max(...data.bodies.slice(1).map(b=>b.a*(1+b.e)));
    const log=opts.compressed&&!moonMode;
    const radial=d=>log?Math.log1p(d/(.38*data.au)):d;
    const sn=Math.sin(turn*DEG), cs=Math.cos(turn*DEG);
    const sinPitch=Math.sin(pitch*DEG),cosPitch=Math.cos(pitch*DEG);
    const k=zoom*.413*Math.min(w,h/Math.max(.55,Math.abs(sinPitch)))/radial(radius);
    function transform(p) {
      const d=norm(p), ratio=log&&d?radial(d)/d:1;
      const x=(p[0]*cs-p[1]*sn)*ratio;
      const y=(p[0]*sn+p[1]*cs)*ratio;
      const z=p[2]*ratio;
      return [x,y*sinPitch+z*cosPitch,z*sinPitch-y*cosPitch];
    }
    const center=transform(locked?objects.find(b=>b.name===active).position:zero);
    const project=p=>{
      const v=sub(transform(p),center);
      return [w/2+k*v[0],h*.515-k*v[1],v[2]];
    };
    c.drawImage(bg,0,0,w,h);
    const drawCurve=(pts,color,width=1,pattern=[])=>{
      c.strokeStyle=color;
      c.lineWidth=width;
      c.setLineDash(pattern);
      c.beginPath();
      pts.forEach((p,i)=>{const q=project(p); i?c.lineTo(q[0],q[1]):c.moveTo(q[0],q[1]);});
      c.stroke();c.setLineDash([]);
    };
    const [cx,cy]=project(zero);
    if(!moonMode && opts.zone && Math.abs(sinPitch)>.001){
      c.beginPath();
      for(const d of data.habitable){
        const r=radial(d)*k;
        c.moveTo(cx+r,cy);
        c.ellipse(cx,cy,r,r*Math.abs(sinPitch),0,0,TAU);
      }
      c.fillStyle='#58c6ad21';c.fill('evenodd');
      c.strokeStyle='#75cabb4e';c.stroke();
    }
    const markers=[];
    for(const b of objects) {
      if(!b.a||b.center)continue;
      const selected=b.name===active;
      const color=selected?'#edcd8a':b.kind==='comet'?'#a3d8cf':'#8ba5ce';
      const n=Math.round(clamp(260*Math.sqrt(zoom),150,1400));
      const points=Array.from({length:n+1},(_,i)=>ellipse(b,i*TAU/n));
      drawCurve(points,color+(selected?'b2':b.kind==='comet'?'89':'70'),selected?1.25:1,b.kind==='comet'?[4,4]:[]);
      if(opts.trail && b.trail){
        const chunk=4;
        for(let i=0;i<b.trail.length-1;i+=chunk){
          c.globalAlpha=.08+.91*i/(b.trail.length-1);
          drawCurve(b.trail.slice(i,i+chunk+1),color,selected?2.8:2);
        }
        c.globalAlpha=1;
      }
      if(selected && !moonMode && opts.apsides){
        const p=ellipse(b,0), q=ellipse(b,Math.PI);
        drawCurve([p,q],'#ecc77864',1,[3,6]);
        markers.push([p,'근일점'],[q,'원일점']);
        if(b.inclination>1e-8){
          // z = 0 with dz/df > 0 in true anomaly.
          const f=Math.atan2(-b.x[2],b.y[2]);
          const r=b.a*(1-b.e**2)/(1+b.e*Math.cos(f));
          const node=b.x.map((v,i)=>r*(v*Math.cos(f)+b.y[i]*Math.sin(f)));
          drawCurve([zero,node],'#74d1c660',1,[4,5]);
          markers.push([node,'승교점']);
        }
      }
    }
    const positions=objects.map(row=>{
      const [x,y,z]=project(row.position);
      const base=row.center?21:row.kind==='star'?16:row.kind==='comet'?3.8:clamp(4+Math.log2(row.radius/1e6)*1.3,5,13);
      const r=opts.real?k*row.radius:base;
      return {row,x,y,z,r,id:row.name};
    }).filter(b=>b.x>-b.r-24&&b.y>-b.r-24&&b.x<w+b.r+24&&b.y<h+b.r+24);
    hit=positions.sort((a,b)=>a.z-b.z);
    const lightSource=moonMode?project(scale(data.bodies.find(b=>b.name==='Khartlan').position,-1)):[cx,cy];
    for(const b of hit){
      sphere(c,b.x,b.y,b.r,b.row,[lightSource[0]-b.x,lightSource[1]-b.y],b.id===active);
      if(b.id===active||b.id===hovering){
        c.beginPath();
        c.strokeStyle=b.id===active?'#ffdb94':'#c1d8eb';
        c.arc(b.x,b.y,Math.max(8,b.r+5),0,TAU);
        c.lineWidth=1.1;c.stroke();
      }
    }
    hit.reverse();
    const labels=[];
    function caption(x,y,r,text,color,bold){
      c.font=(bold?'600 13px':'12px')+' system-ui,sans-serif';
      const width=c.measureText(text).width;
      for(const [dx,dy] of [[r+9,3],[-width/2,-r-11],[-width/2,r+18],[-width-r-9,3],[r+4,r+14],[-width-r-4,-r-10]]){
        const left=x+dx, base=y+dy;
        if(left<8||left+width>w-8||base<55||base>h-24)continue;
        if(labels.some(box=>left+width+5>box[0] && left-5<box[1] && Math.abs(box[2]-base)<18))continue;
        if(hit.some(body=>body.x+body.r>left-4&&body.x-body.r<left+width+4&&Math.abs(body.y-base+5)<body.r+4))continue;
        labels.push([left,left+width,base]);
        c.lineWidth=3;c.strokeStyle='#081323ca';
        c.strokeText(text,left,base);c.fillStyle=color;c.fillText(text,left,base);
        break;
      }
    }
    for(const b of [...hit].sort((a,b)=>Number(b.id===active)-Number(a.id===active))){
      if(opts.labels||b.id===active||b.id===hovering)caption(b.x,b.y,b.r,name(b.row),b.id===active?'#f5d698':'#d4dfec',b.id===active);
    }
    for(const [pos,text] of markers) {
      const [x,y]=project(pos), col=text==='승교점'?'#74d1c6':'#ebc57d';
      c.fillStyle=col;c.fillRect(x-3,y-3,6,6);
      caption(x,y,3,text,col,false);
    }
    const factor=moonMode?1000:data.au;
    const unit=moonMode?'km':'AU';
    const px=100/(k*factor);
    const pow=10**Math.floor(Math.log10(px));
    const val=[5,2,1].find(x=>x*pow<=px)*pow;
    const scaleBar=$('[data-scale]');
    scaleBar.classList.toggle('orb-linear',!log);
    scaleBar.style.setProperty('--distance',Math.round(k*val*factor)+'px');
    scaleBar.textContent=log?'거리 압축 · 하간 기준':`${fmt(val,8)} ${unit}`;
    $('[data-camera]').textContent=`${locked?label(active)+' 추적 · ':''}${fmt(pitch,0)}° · ${fmt(zoom)}×`;
  }
  function resize(){
    const dpr=Math.min(2,devicePixelRatio||1);
    w=canvas.clientWidth;h=canvas.clientHeight;
    if(!w||!h)return;
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    c.setTransform(dpr,0,0,dpr,0,0);
    bg=backdrop(w,h);schedule();
  }
  const observer=new ResizeObserver(resize);
  observer.observe(canvas);
  async function fetchState(){
    if(pending){again=true;return;}
    pending=true;
    const t=app.state.t;
    try{
      const result=await app.api('orbits',{t,trail:opts.trail?'1':'0'},ac.signal);
      if(destroyed || (t!==app.state.t&&!app.state.playing))return;
      message.hidden=true;
      data=result;
      if(!lastFocus)controls();
      else updateStats();
      schedule();
    }catch(err){
      if(!destroyed){
        message.textContent='궤도 계산이 중단되었습니다. 다른 시각을 선택해 주세요.';
        message.hidden=false;
      }
    }finally{
      pending=false;
      if(again&&!destroyed){again=false;fetchState();}
    }
  }
  controls();
  return {
    update(reason){
      if(reason==='init'||reason==='time')fetchState();
    },
    destroy(){
      destroyed=true;ac.abort();observer.disconnect();cancelAnimationFrame(raf);
    }
  };
}
