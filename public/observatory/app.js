import { request as api } from './bridge.js';
const $ = id => document.getElementById(id);
const pages = {sky:'하늘',orbits:'항성계',globe:'행성',events:'천문 사건',chart:'성도',calendar:'역법',trends:'장기 변화'};
const paths = {
  play:'M7 4l13 8-13 8Z',pause:'M8 5v14M16 5v14',prev:'M18 5L8 12l10 7zM5 5v14',next:'M6 5l10 7-10 7zM19 5v14',
  plus:'M5 12h14M12 5v14',minus:'M5 12h14',close:'M5 5l14 14M19 5L5 19',arrow:'M4 12h16m-6-6 6 6-6 6',
  expand:'M4 10V4h6M14 4h6v6m0 4v6h-6m-4 0H4v-6',reset:'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6M12 7h.1',
  settings:'M3 6h5m4 0h9M3 18h9m4 0h5M3 12h11m4 0h3M8 4v4m10 2v4m-6 2v4',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',upload:'M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5',
  star:'M12 2Q13 11 22 12Q13 13 12 22Q11 13 2 12Q11 11 12 2Z',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m8 8h2m-10 8v2M2 12h2m1-7 1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19',
  moon:'M21 14A9.5 9.5 0 0 1 10 3 9.5 9.5 0 1 0 21 14Z',
  globe:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2c-6 7-6 13 0 20 6-7 6-13 0-20Z',
  pin:'M19.5 10C19.5 15 12 22 12 22S4.5 15 4.5 10a7.5 7.5 0 0 1 15 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  sky:'M2 19h20M3 16a9 9 0 0 1 18 0M12 11v3m-1.5-1.5h3M18 2v5m-2.5-2.5h5',
  orbits:'M19 12A7 7 0 1 1 5 12a7 7 0 0 1 14 0ZM3 15C-5 26 27 9 21 7l-2 .1',
  events:'M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0M12 2v2m8 8h2m-10 8v2M2 12h2M12 5a7 7 0 0 0 0 14 7 7 0 0 0 0-14Zm0 0c7 2 7 12 0 14',
  chart:'M5 7l5 10 9-5-4-7-10 2ZM7 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0M12 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0M21 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  calendar:'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 14h2m4 0h2m-8 3h2',
  trends:'M3 4v16h18M5 15l5-6 4 4 7-9',
  eye:'M2 12Q12-3 22 12Q12 27 2 12ZM16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6',clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  check:'M4 12l5 5L20 6',menu:'M4 6h16M4 12h16M4 18h16',down:'M5 9l7 7 7-7',reverse:'M3 8h17l-4-4m5 12H4l4 4',
};
function icon(name,size=18) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" width="${size}" height="${size}" stroke="currentColor" stroke-width="${name==='pause'?3:1.65}" stroke-linecap="round" stroke-linejoin="round" fill="${name==='play'?'currentColor':'none'}"><path d="${paths[name]||paths.info}"/></svg>`;
}
let timer;
function notify(text) {
  $('toast').textContent=text; $('toast').classList.add('show');
  clearTimeout(timer); timer=setTimeout(()=>$('toast').classList.remove('show'),4000);
}
const pad=n=>String(Math.floor(n)).padStart(2,'0');
const stamp=d=>[d.hour,d.minute,d.second].map(pad).join(':');
const safe=text=>String(text).replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
function load(key,otherwise=null){try{return JSON.parse(localStorage.getItem('kh.'+key))??otherwise}catch{return otherwise}}
function save(key,val){try{localStorage.setItem('kh.'+key,JSON.stringify(val))}catch{notify('저장 공간을 확인해 주세요.')}}
const config=await api('config').catch(err=>{
  $('workspace').innerHTML='<div class="boot"><h1>천문대를 열 수 없습니다</h1><p>인터넷 연결과 브라우저의 WebAssembly 지원을 확인해 주세요.</p><button class="primary">다시 시도</button><a href="/astronomy/">천문·역법 읽기</a></div>';
  $('workspace').querySelector('button').onclick=()=>location.reload();
  throw err;
});
const {year_s:Y,day_s:D,epoch_year:E,start_s:lo,end_s:hi}=config;
function toSeconds(year,day=0,hour=0,minute=0,second=0){return (year-E)*Y+(day+(hour*3600+minute*60+second)/86400)*D}
function date(t=state.t){
  let n=Math.floor(t/Y);
  if(t>=(n+1)*Y)n++;else if(t<n*Y)n--;
  let u=(t-n*Y)*86400/D;
  if(Math.abs(u-Math.round(u))<.00025)u=Math.round(u);
  return {year:E+n,day:Math.floor(u/86400),hour:Math.floor(u/3600)%24,minute:Math.floor(u/60)%60,second:u%60};
}
function yearLabel(y){return y===0?'제국 원년':(y<0?'제전 ':'제후 ')+Math.abs(y).toLocaleString('ko-KR')+'년'}
function formatDate(t=state.t){const d=date(t);return yearLabel(d.year)+' · '+d.day+'일 '+stamp(d)}
function clock(t,lon=0){
  const u=((t/D+lon/360)%1+1)%1*86400;
  return [u/3600,(u/60)%60,u%60].map(pad).join(':');
}
const validSite=s=>s&&typeof s.name==='string'&&Number.isFinite(s.lat)&&Math.abs(s.lat)<=90&&Number.isFinite(s.lon)&&Math.abs(s.lon)<=180;
const extra=load('sites.v1',[]);
if(Array.isArray(extra))config.sites.push(...extra.filter(validSite).map(s=>({...s,custom:true})));
const initialTime=clamp(toSeconds(0,142,16,0),lo,hi);
const old=load('session.v1',{}), resource=config.model+'/'+E;
const link=new URLSearchParams(location.search);
function arg(name, min, max) {
  const raw=link.get(name)?.trim(), n=Number(raw);
  return raw && Number.isFinite(n) && n>=min && n<=max ? n : null;
}
const siteLat=arg('lat',-90,90), siteLon=arg('lon',-180,180);
const linkedSite=siteLat==null || siteLon==null ? null :
  config.sites.find(s=>!s.custom&&s.lat===siteLat&&s.lon===siteLon&&(!link.has('height')||Number(link.get('height'))===s.height_m)) ??
  {lat:siteLat,lon:siteLon,name:'지도 관측지',auto:!link.has('height'),height_m:arg('height',-1000,50000)??0};
const year=arg('year',E,Math.floor(hi/Y)+E);
const at=arg('t',lo,hi)??(Number.isInteger(year)?clamp(toSeconds(year,arg('day',0,400)??0,arg('hour',0,23)??0,arg('minute',0,59)??0,arg('second',0,59.999)??0),lo,hi):null);
const state={t:at??(old.key===resource&&Number.isFinite(old.t)?clamp(old.t,lo,hi):initialTime),
  lat:0,lon:0,height_m:0,horizon:null,siteName:'',vision:Object.hasOwn(config.limits,link.get('vision'))?link.get('vision'):Object.hasOwn(config.limits,old.vision)?old.vision:'몰로볼그',
  playing:false,speed:1800,frame:null,focus:null};
function persist(){
  save('session.v1',{t:state.t,key:resource,vision:state.vision,site:{lat:state.lat,lon:state.lon,height_m:state.height_m,name:state.siteName,auto:state.auto}});
}
let section, controller, siteToken=0, transitioning=0;
const update=reason=>controller?.update?.(reason);
function siteParams() {
  return {lat:state.lat,lon:state.lon,height_m:state.height_m,horizon:state.horizon};
}
let loading=false, queued=false;
async function refresh(){
  if(!['sky','chart','globe'].includes(section))return;
  if(loading){queued=true;return}
  loading=true;
  const token=siteToken,t=state.t;
  try{
    const frame=await api('frame',{t,...siteParams(),vision:state.vision});
    if(token===siteToken && (state.playing||t===state.t)){
      state.frame=frame;
      update('frame');
    }
  }catch(e){notify(e.message)}
  finally{loading=false;if(queued){queued=false;refresh()}}
}
async function setSite({lat,lon,height_m,name='',auto=true,horizon=null}){
  if(!validSite({lat,lon,name}))return notify('좌표가 범위를 벗어났습니다.');
  const token=++siteToken;
  Object.assign(state,{lat,lon,height_m:height_m||0,siteName:name||'사용자 관측지',horizon,silhouette:null,auto,frame:null,terrain:'pending'});
  $('location').innerHTML=icon('pin',17)+'<span>'+safe(state.siteName)+'</span>'+icon('down',14);
  update('site-pending');controls();
  try{
    const terrain=await api('horizon',{lat,lon,height_m:auto?undefined:state.height_m});
    if(token!==siteToken)return;
    if(terrain.source==='flat'&&auto&&Number.isFinite(height_m))terrain.height_m=height_m;
    Object.assign(state,{height_m:terrain.height_m,horizon:terrain.horizon||horizon,silhouette:terrain.silhouette,terrain:terrain.source});
  }catch{
    if(token!==siteToken)return;
    state.terrain='flat'; notify('지형을 읽지 못해 평탄한 지평선을 사용합니다.');
  }
  siteToken++;persist();update('site');refresh();controls();
}
function saveSite(site){
  if(!validSite(site)||!site.name.trim()||config.sites.some(x=>x.name===site.name)){notify('중복되지 않는 이름과 올바른 좌표를 입력해 주세요.');return false}
  config.sites.push({...site,custom:true});
  save('sites.v1',config.sites.filter(s=>s.custom));update('sites');return true;
}
function removeSite(name){
  const i=config.sites.findIndex(s=>s.custom&&s.name===name);
  if(i<0)return false;
  config.sites.splice(i,1);save('sites.v1',config.sites.filter(s=>s.custom));update('sites');return true;
}
let lastTick=0;
function tick(now){
  if(!state.playing)return;
  if(now-lastTick>=83){
    const t=state.t+state.speed*Math.min(now-lastTick,500)/1000;
    lastTick=now;
    state.t=clamp(t,lo,hi);controls();refresh();update('time');
    if(t<=lo||t>=hi){setPlaying(false);return}
  }
  requestAnimationFrame(tick);
}
function setPlaying(on){
  if(on===state.playing)return;
  state.playing=on;$('play').innerHTML=icon(on?'pause':'play',19);
  $('play').title=on?'일시정지':'재생';$('play').setAttribute('aria-label',$('play').title);
  lastTick=performance.now();
  if(on)requestAnimationFrame(tick);else{persist();refresh()}
  update('play');
}
function setTime(t){
  if(!Number.isFinite(t))return notify('올바른 시각을 입력해 주세요.');
  if(t<lo||t>hi)notify('궤도표 범위의 끝으로 이동했습니다.');
  state.t=clamp(t,lo,hi);setPlaying(false);
  controls();persist();refresh();update('time');
}
function setVision(value){
  if(!Object.hasOwn(config.limits,value))return;
  state.vision=value;persist();refresh();update('vision');
}
function go(page){
  if(!Object.hasOwn(pages,page))return;
  if(location.hash==='#'+page)route();else location.hash=page;
}
function focus(name){state.focus=name;go('sky')}
const app={state,config,api,yearLabel,formatDate,toSeconds,date,clock,icon,notify,go,focus,setTime,setPlaying,setSite,siteParams,saveSite,removeSite,setVision,label:n=>config.names[n]||n,safe,save,load};
const nav=document.querySelector('nav');
nav.innerHTML=Object.entries(pages).map(([k,v])=>`<button data-view="${k}">${icon(k,19)}${v}</button>`).join('');
nav.onclick=e=>{const b=e.target.closest('button');if(b)go(b.dataset.view)};
async function route(){
  const token=++transitioning;
  const k=location.hash.slice(1).split('/')[0];
  section=Object.hasOwn(pages,k)?k:'sky';
  for(const b of nav.children){b.classList.toggle('current',b.dataset.view===section);if(b.dataset.view===section)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')}
  document.title=pages[section]+' · 카르틀란 천문대';
  controller?.destroy?.();controller=null;
  const root=document.createElement('div');root.className='view';root.id=section+'-view';
  $('workspace').replaceChildren(root);
  const style=['trends','orbits'].includes(section)?'orbits':['chart','sky'].includes(section)?'sky':section;
  if(!$('css-'+style)){
    const link=document.createElement('link');link.id='css-'+style;link.rel='stylesheet';link.href=style+'.css';
    document.head.append(link);
  }
  try{
    const view=await import('./'+section+'.js');
    if(token!==transitioning)return;
    controller=view.mount(root,app);update('init');refresh();
  }catch(e){console.error(e);root.innerHTML='<div class="loader">화면을 불러오지 못했습니다. 다시 열어 주세요.</div>'}
}
function controls(){
  const d=date(),text=yearLabel(d.year)+' · 기준 '+d.day+'일';
  $('date').querySelector('span').textContent=text;$('date').querySelector('b').textContent=stamp(d);
  $('clock').textContent=clock(state.t,state.lon);
  const range=$('scrubber'), start=toSeconds(d.year,d.day);
  range.min=Math.max(lo,start);range.max=Math.min(start+D-.001,toSeconds(d.year+1)-.001,hi);
  range.value=state.t;
  for(const [i,span] of [...document.querySelectorAll('.ticks span')].entries()){
    span.textContent=pad(Math.round((range.max-start)/D*6*i));
  }
  $('back').disabled=state.t<=lo;$('forward').disabled=state.t>=hi;
}
$('date').innerHTML=icon('calendar',21)+'<span></span><b></b>'+icon('down',14);
for(const [id,i] of Object.entries({back:'prev',forward:'next',play:'play',settings:'settings',reverse:'reverse'})){
  $(id).innerHTML=icon(i);$(id).setAttribute('aria-label',$(id).getAttribute('aria-label')||$(id).title||'재생');
}
$('play').title='재생';
$('back').onclick=()=>setTime(state.t-D);$('forward').onclick=()=>setTime(state.t+D);
$('play').onclick=()=>setPlaying(!state.playing);
$('reverse').onclick=()=>{state.speed*=-1;$('reverse').classList.toggle('active',state.speed<0);notify(state.speed<0?'역방향 재생':'정방향 재생');update('play')};
$('speed').innerHTML=[[1,'실시간'],[60,'60배'],[1800,'1,800배'],[D/24,'1시간/초'],[D/4,'6시간/초'],[D,'1일/초'],[D*10,'10일/초'],[Y,'1년/초'],[Y*100,'100년/초']].map(([v,n])=>`<option value="${v}">${n}</option>`).join('');
$('speed').value=state.speed;
$('speed').onchange=e=>{state.speed=Math.sign(state.speed)*Number(e.target.value);update('play')};
$('scrubber').oninput=e=>setTime(+e.target.value);
window.addEventListener('hashchange',route);
window.addEventListener('pagehide',persist);
document.addEventListener('keydown',e=>{
  if($('modal').open||e.target.closest('input,textarea,select,button,[contenteditable]'))return;
  if(e.code==='Space'){e.preventDefault();setPlaying(!state.playing)}
});
function modal(title,html,onSubmit){
  setPlaying(false);
  const el=$('modal');
  el.querySelector('.inside').innerHTML=`<div class="dialog-title"><h2>${title}</h2><button class="icon-btn ghost" aria-label="닫기">${icon('close')}</button></div><form class="stack">${html}<p class="form-error" role="alert"></p></form>`;
  const form=el.querySelector('form');
  el.querySelector('button').onclick=()=>el.close();
  form.onsubmit=e=>{e.preventDefault();const error=onSubmit(new FormData(form));if(error)form.querySelector('.form-error').textContent=error;else el.close()};
  el.showModal();return form;
}
$('date').onclick=()=>{
  const d=date();
  const f=modal('기준 시각 이동',`<p>제전은 음수, 제국 원년은 0으로 입력하세요. 기준일은 연초부터 0일로 시작합니다. 달력의 연월일로 이동하려면 역법 화면의 ‘날짜 이동’을 사용하세요.</p>
  <div class="row"><label>기준 연도<input type="number" name="year" required min="${E}" max="${date(hi).year}" value="${d.year}"></label>
  <label>기준일<input type="number" required name="day" min="0" max="400" value="${d.day}"></label></div>
  <div class="row">${['시','분','초'].map((x,i)=>`<label>${x}<input name="${i}" type="number" min="0" max="${i===0?23:59}" required value="${Math.floor([d.hour,d.minute,d.second][i])}"></label>`).join('')}</div>
  <p>${yearLabel(E)}부터 ${yearLabel(date(hi).year)} 초까지</p>
  <div class="modal-actions"><button type="button" id="civil">역법으로 변환</button><button class="primary">시간 이동</button></div>`,data=>{
    const year=+data.get('year'),t=toSeconds(year,+data.get('day'),...['0','1','2'].map(k=>+data.get(k)));
    if(t<lo||t>hi||date(t).year!==year)return '마지막 기준일의 길이와 자료 범위를 확인해 주세요.';
    setTime(t);if(f.dataset.calendar)go('calendar');
  });
  $('civil').onclick=()=>{f.dataset.calendar='1';f.requestSubmit();delete f.dataset.calendar};
};
$('location').onclick=()=>{
  const f=modal('관측 지점',`<label>기본 관측지와 저장한 장소<select id="sitePick"><option value="">직접 지정</option>${config.sites.map((s,i)=>`<option value="${i}">${safe(s.name)}</option>`).join('')}</select></label>
  <div class="row"><label>위도 · 북위 +<input type="number" name="lat" required step="any" min="-90" max="90" value="${state.lat}"></label>
  <label>경도 · 동경 +<input type="number" name="lon" required step="any" min="-180" max="180" value="${state.lon}"></label></div>
  <label class="row"><input type="checkbox" name="auto" ${state.auto?'checked':''}>기본 관측 고도 사용</label>
  <label>관측 고도 (m)<input type="number" name="height" step="any" required min="-1000" max="50000" value="${state.height_m}"></label>
  <label>장소 이름<input type="text" name="locationName" maxlength="36" value="${safe(state.siteName)}"></label>
  <label class="row"><input type="checkbox" name="keep">이 브라우저에 관측지 저장</label>
  <p>기본 여섯 곳은 500m 지형의 산 능선을 반영합니다. 그 밖의 관측지는 해발 0m와 평탄한 지평선을 기본으로 사용합니다.</p>
  <div class="modal-actions"><button type="button" id="viewMap">행성에서 선택</button><button class="primary">관측지 적용</button></div>`,data=>{
    const site={lat:+data.get('lat'),lon:+data.get('lon'),auto:!!data.get('auto'),name:data.get('locationName').trim(),height_m:+data.get('height')};
    if(data.get('keep')&&!saveSite(site))return '새 이름을 입력해 주세요.';
    setSite(site);
  });
  const fields=f.elements;
  fields.auto.onchange=()=>{fields.height.disabled=fields.auto.checked};fields.auto.onchange();
  const match=config.sites.findIndex(s=>s.lat===state.lat&&s.lon===state.lon);
  $('sitePick').value=match<0?'':match;
  $('sitePick').onchange=e=>{
    if(e.target.value==='')return;
    const site=config.sites[+e.target.value];fields.lat.value=site.lat;fields.lon.value=site.lon;
    fields.locationName.value=site.name;fields.height.value=site.height_m||0;fields.auto.checked=site.auto!==false;fields.auto.onchange();
  };
  fields.lat.oninput=fields.lon.oninput=()=>{$('sitePick').value='';fields.locationName.value=''};
  $('viewMap').onclick=()=>{$('modal').close();go('globe')};
};
$('settings').onclick=()=>{
  const url = new URL(location.pathname,location.origin);
  url.search = new URLSearchParams({lat:state.lat,lon:state.lon,height:state.height_m,t:state.t,vision:state.vision});
  url.hash = 'sky';
  const form = modal('카르틀란 천문대',`<p>${config.method==='daily-lagrange'?'일별 궤도표':'웹용 축약 궤도표'} · ${yearLabel(E)} ~ ${yearLabel(date(hi).year)} 초</p>
    <p>카르틀란의 1기준년은 평균 태양일 ${(Y/D).toFixed(6)}일입니다. 아래 시간은 기준 연초부터 세고, 지역 평균 태양시는 관측지의 경도를 반영합니다. 달력의 날짜는 역법 화면에서 확인하세요.</p>
    <p>천체의 상대 위치와 크기는 기하학적 계산입니다. 대기와 천체 표면은 시각화용 표현이며 구름과 대기 굴절은 반영하지 않습니다. 스페이스바로 재생을 제어합니다.</p>
    <p>${state.terrain==='flat'?'수평선':'500m 지형'} · 관측 고도 ${state.height_m.toLocaleString('ko-KR')}m</p>
    <p>혜성의 근접 시점과 일식의 초 단위 시각은 정밀 궤도표와 차이가 날 수 있습니다. 저장한 관측지와 개인 역법, 별자리는 이 브라우저에만 남습니다.</p>
    <p><a href="/astronomy/">천문·역법 읽기</a> · <a href="/observatory/about.txt" target="_blank" rel="noopener">계산 자료와 소프트웨어</a></p>
    <label>이 시각과 장소의 하늘 공유<input readonly name="share" value="${safe(url.href)}"></label>
    <div class="modal-actions"><button type="button" id="copy-link">링크 복사</button><button>첫 관측 시각과 장소로</button></div>`,()=>{
    setTime(initialTime);setSite(config.sites[0]);setVision('몰로볼그');go('sky');
  });
  $('copy-link').onclick=async e=>{
    const field=form.elements.share;
    field.select();
    try {await navigator.clipboard.writeText(field.value);$('copy-link').textContent='복사했습니다';}
    catch {form.querySelector('.form-error').textContent='선택한 주소를 복사해 주세요.';}
  };
};
controls();
await setSite(linkedSite??(validSite(old.site)?old.site:config.sites[0]));
route();
