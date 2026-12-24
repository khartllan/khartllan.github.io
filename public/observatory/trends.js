import {constellations, download} from './celestial.js';

// Each point retains a reference year. Display lines do not densify samples.
const palette=['#ebc57d','#74d1c6','#92b5ef','#eba084','#c0a0df','#95ca93'];
const orbital={
  e:['이심률',''], inclination:['궤도 경사','°'], longitude:['근일점 방향','°'],
  semimajor:['궤도 장반경','AU'], period:['공전 주기','현지일'], range:['근일점과 원일점','AU'],
};
const eventTypes={solar:'일식',lunar:'월식',mutual:'두 달의 엄폐'};
const planets=['Gnundeil','Khartlan','Zurkandi','Slonggon','Harashirvu','Celethante','Pertordiang'];
const fmt=(v,n=5)=>Number.isFinite(v)?v.toLocaleString('ko-KR',{maximumFractionDigits:n}):'—';
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const eventCache=new Map();

function tickStep(minimum) {
  const exponent=10**Math.floor(Math.log10(minimum));
  return exponent*[1,2,2.5,5,10].find(f=>f*exponent>=minimum);
}

function saveTable(sheet) {
  const rows=[['연도',...sheet.series.map(s=>s.label+(sheet.unit?' ('+sheet.unit+')':''))]];
  sheet.years.forEach((year,i)=>rows.push([year,...sheet.series.map(s=>s.values[i])]));
  download(new Blob(['\uFEFF',rows.map(r=>r.join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),
    `khartlan-${sheet.topic}-${sheet.years[0]}-${sheet.years.at(-1)}.csv`);
}

function chart(canvas,sheet,index,year) {
  const c=canvas.getContext('2d');
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  const ratio=Math.min(2,window.devicePixelRatio||1);
  canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
  c.setTransform(ratio,0,0,ratio,0,0);
  const {years,series,bars}=sheet;
  const points=series.flatMap(v=>v.values.filter(Number.isFinite));
  const min=Math.min(...points),max=Math.max(...points);
  const margin=Math.max(1e-10,((max-min)||Math.max(1e-5,Math.abs(max)*.01))*.09);
  const lo=bars?0:Math.max(0,min-margin);
  const ticks=clamp(Math.floor(h/54),3,7);
  const step=bars?Math.max(1,Math.ceil(max/ticks)):tickStep((max+margin-lo)/ticks);
  const hi=bars?Math.max(1,Math.ceil(max/step))*step:max+margin;
  const precision=clamp(Math.ceil(-Math.log10(step))+1,0,9);
  const tickValues=[];
  for(let i=Math.ceil(lo/step);i<=Math.floor(hi/step);i++)tickValues.push(i*step);
  c.font='12px system-ui,sans-serif';
  const left=Math.ceil(Math.max(...tickValues.map(x=>c.measureText(fmt(x,precision)).width)))+17;
  const right=w-24, bottom=h-32, top=16;
  const year0=years[0], span=years.at(-1)-year0;
  const delta=bars?span/(years.length-1)*.5:0;
  const x=v=>left+(v-year0+delta)/(span+2*delta)*(right-left);
  const y=v=>bottom-(v-lo)/(hi-lo)*(bottom-top);
  c.lineWidth=1;
  c.textBaseline='middle';
  c.textAlign='right';
  for(const tick of tickValues) {
    const py=Math.round(y(tick))+.5;
    c.strokeStyle='#273849';c.beginPath();c.moveTo(left,py);c.lineTo(right,py);c.stroke();
    c.fillStyle='#a7b5c6';c.fillText(fmt(tick,precision),left-11,py);
  }
  const n=Math.min(span,clamp(Math.floor((right-left)/88),1,10));
  c.textAlign='center';
  const labels=[];
  if(bars){
    for(let i=0;i<=n;i++)labels.push(years[Math.round(i*(years.length-1)/n)]);
  } else {
    const step=Math.ceil(tickStep(span/n));
    for(let i=Math.ceil(year0/step);i<=Math.floor(years.at(-1)/step);i++)labels.push(i*step);
    if(labels.length<2)labels.splice(0,labels.length,year0,years.at(-1));
  }
  for(const label of labels){
    c.fillStyle='#a7b5c6';
    c.fillText(fmt(label,0),x(label),bottom+19);
  }
  if(year>=years[0]&&year<=years.at(-1)){
    c.strokeStyle='#7198af';c.setLineDash([3,5]);c.beginPath();
    c.moveTo(x(year),top);c.lineTo(x(year),bottom);c.stroke();c.setLineDash([]);
  }
  const width=clamp((right-left)/years.length*.54/series.length,1,30);
  series.forEach((s,j)=>{
    const color=palette[j];
    c.lineWidth=1.7;
    if(bars){
      c.fillStyle=color;
      s.values.forEach((v,i)=>{
        const px=x(years[i])+(j-series.length*.5)*width;
        c.globalAlpha=i===index?1:.77;
        c.fillRect(px,y(v),width,bottom-y(v));
      });
      c.globalAlpha=1;
      return;
    }
    const path=new Path2D();
    let prev=null;
    s.values.forEach((v,i)=>{
      if(!Number.isFinite(v)){prev=null;return;}
      const px=x(years[i]),py=y(v);
      if(prev===null || (sheet.cyclic && Math.abs(v-prev)>180))path.moveTo(px,py);
      else path.lineTo(px,py);
      prev=v;
    });
    c.strokeStyle=color;
    c.lineJoin='round';c.stroke(path);
    if(series.length===1&&!sheet.cyclic){
      path.lineTo(x(years.at(-1)),bottom);path.lineTo(x(years[0]),bottom);path.closePath();
      const fill=c.createLinearGradient(0,top,0,bottom);
      fill.addColorStop(0,color+'3e');fill.addColorStop(1,color+'03');
      c.fillStyle=fill;c.fill(path);
    }
    if(years.length<42){
      c.fillStyle=color;
      s.values.forEach((v,i)=>{
        if(!Number.isFinite(v))return;
        c.beginPath();c.arc(x(years[i]),y(v),2.6,0,2*Math.PI);c.fill();
      });
    }
  });
  const focus=x(years[index]);
  if(!bars){
    c.strokeStyle='#c7d3e27a';c.lineWidth=1;c.beginPath();
    c.moveTo(focus,top);c.lineTo(focus,bottom);c.stroke();
    series.forEach((s,j)=>{
      const v=s.values[index];
      if(!Number.isFinite(v))return;
      c.strokeStyle='#101a28';c.lineWidth=1.5;c.fillStyle=palette[j];
      c.beginPath();c.arc(focus,y(v),4.6,0,Math.PI*2);c.fill();c.stroke();
    });
  }
  return years.map(x);
}

export function mount(root,app) {
  const {icon,config}=app;
  const first=app.date(config.start_s).year,last=app.date(config.end_s).year;
  root.innerHTML=`<section class="dyn-lab">
    <div class="dyn-head">
      <h2>장기 변화</h2>
      <div class="dyn-tabs">
        <button data-topic="orbit">궤도 요소</button>
        <button data-topic="sun">일사량</button>
        <button data-topic="star">별의 이동</button>
        <button data-topic="events">천문 사건</button>
      </div>
    </div>
    <form class="dyn-filters">
      <div class="dyn-picker" data-options="orbit">
        <select name="body" aria-label="대상 천체"></select>
        <select name="metric" aria-label="궤도 요소"></select>
      </div>
      <div class="dyn-picker" data-options="sun">
        <span data-observer></span>
        <select name="flux" aria-label="일사량 통계">
          <option value="mean">연평균</option><option value="range">연간 범위</option>
        </select>
      </div>
      <div class="dyn-picker" data-options="star">
        <label>성표 번호 <input type="text" name="stars" aria-label="쉼표로 나눈 별 번호" value="24684,24683,6627" maxlength="65"></label>
        <select name="group" aria-label="저장한 별자리" hidden><option value="">별자리 불러오기</option></select>
        <select name="measure" aria-label="항성 측정값"><option value="motion">시작 연도부터 이동각</option><option value="separation">첫 별과 각거리</option></select>
      </div>
      <div class="dyn-picker" data-options="events">
        <select name="type" aria-label="사건 종류"><option value="solar">일식</option><option value="lunar">월식</option><option value="mutual">두 달의 엄폐</option></select>
        <select name="samples" aria-label="사건 표본 해 수"><option value="5">5개 연도</option><option value="9">9개 연도</option><option value="17">17개 연도</option></select>
      </div>
      <div class="dyn-presets">
        <button type="button" data-span="100">100년</button>
        <button type="button" data-span="1000">천 년</button>
        <button type="button" data-span="10000">만 년</button>
        <button type="button" data-span="all">전체</button>
      </div>
      <div class="dyn-period">
        <input aria-label="시작 연도" name="start" type="number" value="${first}" min="${first}" max="${last-1}" required>
        <span>–</span>
        <input aria-label="끝 연도" name="end" type="number" value="${last}" min="${first+1}" max="${last}" required>
        <button type="submit" class="primary">조회</button>
      </div>
    </form>
    <div class="dyn-grid">
      <section class="dyn-main">
        <div class="dyn-chart-head">
          <div>
            <h3 data-title>연도별 자료</h3>
            <p data-span-label></p>
          </div>
          <button class="ghost" data-save disabled>${icon('download',15)} CSV</button>
        </div>
        <div class="dyn-plot">
          <canvas tabindex="0" aria-label="연도별 자료. 좌우 방향키로 연도를 선택하고 Enter로 이동합니다"></canvas>
          <div role="status" class="dyn-busy">표본 계산 중</div>
        </div>
        <div class="dyn-legend"></div>
        <div data-note class="dyn-note"></div>
      </section>
      <aside class="dyn-inspect">
        <div class="eyebrow">선택한 표본</div>
        <div class="dyn-sample">
          <button data-dir="-1" aria-label="이전 표본">${icon('prev',16)}</button>
          <strong data-year></strong>
          <button data-dir="1" aria-label="다음 표본">${icon('next',16)}</button>
        </div>
        <div class="dyn-values"></div>
        <div class="dyn-extrema"></div>
        <button data-jump disabled>이 연도로 이동 ${icon('arrow',16)}</button>
      </aside>
    </div>
  </section>`;
  const $=s=>root.querySelector(s);
  const form=$('form'), f=form.elements, canvas=$('canvas'), status=$('.dyn-busy');
  const bodySelect=f.namedItem('body'), metric=f.namedItem('metric');
  planets.forEach(b=>bodySelect.add(new Option(app.label(b),b)));
  bodySelect.value='Khartlan';
  Object.entries(orbital).forEach(([k,[name]])=>metric.add(new Option(name,k)));
  let topic='orbit', data=null, index=0, coords=[], ac=null, disposed=false;
  let siteKey='', lastYear=null;
  const endYear=()=>last-Number(topic==='sun'||topic==='events');
  const year=()=>app.date().year;
  const toYear=i=>app.setTime(app.toSeconds(data.years[i]));
  const findNearest=(a,p)=>a.reduce((i,x,j)=>Math.abs(x-p)<Math.abs(a[i]-p)?j:i,0);
  const buttons=()=>root.querySelectorAll('[data-dir],[data-save],[data-jump]');
  const number=v=>fmt(v,data.unit==='W/m²'?5:7)+(['°','','건'].includes(data.unit)?'':' ')+data.unit;
  function readGroups(){
    const groups=constellations(app);
    f.group.length=1;
    for(const group of groups){
      const ids=[...new Set(group.ids)];
      if(ids.length<2)continue;
      const prefix=group.culture?group.culture+' · ':'';
      f.group.add(new Option(prefix+group.name+(ids.length>6?' · 첫 6개':''),ids.slice(0,6).join(',')));
    }
    f.group.hidden=f.group.length<2;
  }
  function sample(i) {
    if(!data)return;
    index=clamp(i,0,data.years.length-1);
    $('[data-year]').textContent=app.yearLabel(data.years[index]);
    for(const btn of root.querySelectorAll('[data-dir]'))btn.disabled=!(index+Number(btn.dataset.dir) in data.years);
    $('.dyn-values').innerHTML=data.series.map((s,j)=>
      `<div><span><i style="background:${palette[j]}"></i>${s.label}</span>
      <strong>${number(s.values[index])}</strong></div>`).join('');
    draw();
  }
  function present(result) {
    const {series,years}=result;
    data=result;
    $('[data-title]').textContent=result.title+(result.unit?' · '+result.unit:'');
    $('[data-span-label]').textContent=`${app.yearLabel(years[0])} – ${app.yearLabel(years.at(-1))}　·　${years.length}개 연도`;
    $('.dyn-legend').innerHTML=series.map((s,i)=>`<span><i style="background:${palette[i]}"></i>${s.label}</span>`).join('')+
      '<span class="dyn-now">현재 연도</span>';
    $('[data-note]').textContent=result.note;
    const values=series[0].values;
    const panel=$('.dyn-extrema');
    panel.innerHTML=`<p>${series[0].label} · 표본 범위</p>`;
    const valid=values.filter(Number.isFinite);
    if(valid.length && !result.cyclic) {
      for(const [label,fn] of [['최소',Math.min],['최대',Math.max]]){
        const value=fn(...valid);
        const i=values.indexOf(value);
        const b=document.createElement('button');
        b.type='button';
        b.innerHTML=`<span>${label} · ${app.yearLabel(years[i])}</span><strong>${number(value)}</strong>`;
        b.onclick=()=>sample(i);
        panel.append(b);
      }
    }else panel.textContent='방향이 360°를 지나면 0°로 이어집니다.';
    buttons().forEach(btn=>btn.disabled=false);
    status.hidden=true;
    sample(findNearest(years,year()));
  }
  function draw() {
    if(!data)return;
    const when=year();
    lastYear=when;
    coords=chart(canvas,data,index,when)||[];
  }
  function hide(error) {
    data=null;coords=[];
    canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
    status.hidden=false;
    status.textContent=error;
    for (const el of root.querySelectorAll('[data-note],.dyn-legend,.dyn-values,.dyn-extrema,[data-year],[data-span-label]'))el.replaceChildren();
    $('[data-title]').textContent='연도별 자료';
    buttons().forEach(btn=>btn.disabled=true);
  }
  async function frequencies(start,end,signal) {
    const count=Math.min(+f.samples.value,end-start+1);
    const years=Array.from({length:count},(_,i)=>start+Math.round(i*(end-start)/(count-1)));
    const kind=f.type.value;
    const {lat,lon,height_m,horizon}=app.state;
    const options={kind,lat,lon,height_m,...(horizon?{horizon}:{})};
    const visible=[],total=[];
    for(const y of years) {
      if(signal.aborted)return;
      status.textContent=`연간 ${eventTypes[kind]} 계산 중　${total.length+1} / ${years.length}`;
      const params={...options,start_year:y,end_year:y+1};
      const key=JSON.stringify(params);
      if(!eventCache.has(key)){
        const result=await app.api('events',params,signal);
        const rows=result.events;
        if(eventCache.size>100)eventCache.delete(eventCache.keys().next().value);
        eventCache.set(key,[rows.length,rows.filter(r=>r.visible).length]);
      }
      const [n,m]=eventCache.get(key);
      visible.push(m);total.push(n);
    }
    const place=app.state.siteName||`${fmt(lat,3)}°, ${fmt(lon,3)}°`;
    return {years,topic,title:place+' · '+eventTypes[kind],bars:true,unit:'건',
      series:[{label:'전체',values:total},{label:'지평선 위',values:visible}],
      note:'선택한 해마다 1년 전체를 검색했습니다. 사건 중 한 번이라도 대상 중심이 '+
        (horizon?'지형 능선':'수평선')+' 위에 있으면 가시 건수에 포함합니다. 표본 사이의 해는 집계하지 않았습니다.'};
  }
  async function load() {
    if(disposed)return;
    ac?.abort();
    ac=new AbortController();
    const {signal}=ac;
    const start=f.start.valueAsNumber,end=f.end.valueAsNumber;
    if(!(Number.isInteger(start)&&Number.isInteger(end)&&start<end&&start>=first&&end<=endYear())){
      hide(`${first}년부터 ${endYear()}년 사이에서 시작과 끝 연도를 확인해 주세요.`);return;
    }
    hide('표본 계산 중');
    try{
      if(topic==='events'){
        const result=await frequencies(start,end,signal);
        if(!signal.aborted)present(result);
        return;
      }
      const p={topic,start,end,count:topic==='sun'?201:401};
      const body=bodySelect.value;
      if(topic==='orbit')p.body=body;
      if(topic==='sun')p.lat=app.state.lat;
      if(topic==='star'){
        const tokens=f.stars.value.trim().split(/[,\s]+/);
        const ids=[...new Set(tokens.map(Number))];
        if(tokens.some(tok=>!/^\d+$/.test(tok)||Number(tok)>24684)||ids.length>6||ids.length<1){
          hide('성표 번호 0–24684 중 여섯 개까지 쉼표로 구분해 주세요.'); return;
        }
        if(f.measure.value==='separation'&&ids.length<2){hide('각거리 비교에는 별이 두 개 이상 필요합니다.');return;}
        p.stars=ids.join(',');
      }
      const {years,values}=await app.api('trends',p,signal);
      if(signal.aborted)return;
      const result={years,topic};
      if(topic==='orbit'){
        const key=metric.value;
        const [label,unit]=orbital[key];
        Object.assign(result,{title:app.label(body)+' · '+label,unit,cyclic:key==='longitude',
          series:key==='range'?[{label:'근일점',values:values.near},{label:'원일점',values:values.far}]:
            [{label,values:values[key]}],
          note:'각 기준 연초의 위치와 속도에서 구한 순간 궤도입니다. 선은 선택한 표본만 이으며 그 사이의 변동은 생략됩니다.'+
              (key==='longitude'?' 근일점 방향은 기준면에 투영한 각도이며 원에 가까울수록 불안정합니다.':'')});
      } else if(topic==='sun'){
        result.title=(p.lat<0?'남위 ':'북위 ')+fmt(Math.abs(p.lat),3)+'° · 대기권 상단 일사량';
        result.unit='W/m²';
        result.series=[{label:'연평균',values:values.mean}];
        if(f.flux.value==='range')result.series.push({label:'표본 최소',values:values.low},{label:'표본 최대',values:values.high});
        result.note='한 기준년을 36등분하고 각 구간 중간 시각의 자전 평균을 계산했습니다. 대기·기상·지형·식에 따른 감광은 제외했습니다.';
      } else {
        const key=f.measure.value;
        const stars=values.stars;
        result.title=key==='motion'?'시작 연도 기준 이동각':`별 #${stars[0].id}와 각거리`;
        result.unit='°';
        result.series=(key==='motion'?stars:stars.slice(1)).map(star=>({label:'#'+star.id,values:star[key]}));
        result.note='저장 성표의 위치와 속도로 계산한 하간 중심의 천구 각거리입니다. 성도에서 조회한 별 번호를 쉼표로 나누어 여섯 개까지 비교할 수 있습니다.';
      }
      present(result);
    }catch(error){
      if(!signal.aborted)hide('자료를 불러오지 못했습니다. 연도 범위와 인터넷 연결을 확인해 주세요.');
    }
  }
  function activate(next) {
    const atEnd=Number(f.end.value)===endYear();
    topic=next;
    if(topic==='star')readGroups();
    for(const button of root.querySelectorAll('[data-topic]'))button.setAttribute('aria-pressed',button.dataset.topic===topic);
    for(const block of root.querySelectorAll('[data-options]'))block.hidden=block.dataset.options!==topic;
    f.end.max=endYear();
    if(atEnd || +f.end.value>endYear())f.end.value=endYear();
    if(+f.start.value>=endYear())f.start.value=endYear()-1;
    load();
  }
  form.onsubmit=e=>{e.preventDefault();load();};
  form.onchange=e=>{
    if(e.target===f.group&&f.group.value)f.stars.value=f.group.value;
    if(e.target===f.stars)f.group.value='';
    if(e.target.tagName==='SELECT')load();
  };
  for(const b of root.querySelectorAll('[data-topic]'))b.onclick=()=>activate(b.dataset.topic);
  for(const b of root.querySelectorAll('[data-dir]'))b.onclick=()=>sample(index+Number(b.dataset.dir));
  for(const b of root.querySelectorAll('[data-span]'))b.onclick=()=>{
    const size=Math.min(endYear()-first,+b.dataset.span||Infinity);
    const start=clamp(year()-Math.floor(size/2),first,endYear()-size);
    f.start.value=start;
    f.end.value=start+size;
    load();
  };
  $('[data-jump]').onclick=()=>{if(data)toYear(index);};
  $('[data-save]').onclick=()=>{if(data)saveTable(data);};
  canvas.onclick=e=>{if(data&&coords.length)sample(findNearest(coords,e.clientX-canvas.getBoundingClientRect().left));};
  canvas.ondblclick=()=>{if(data)toYear(index);};
  canvas.onkeydown=e=>{
    if(!data || !['ArrowLeft','ArrowRight','Enter'].includes(e.key))return;
    e.preventDefault();
    if(e.key==='Enter')toYear(index);
    else sample(index+(e.key==='ArrowRight'?1:-1));
  };
  const observer=new ResizeObserver(draw);observer.observe(canvas);
  return {
    update(reason){
      if(reason==='init'||reason==='site'){
        $('[data-observer]').textContent=(app.state.lat>=0?'북위 ':'남위 ')+fmt(Math.abs(app.state.lat),3)+'°';
        const next=JSON.stringify([app.state.lat,app.state.lon,app.state.height_m,app.state.horizon]);
        if(reason==='init')activate(topic);
        else if(siteKey!==next&&(topic==='events'||topic==='sun'))load();
        siteKey=next;
      }else if(reason==='time' && lastYear!==year())draw();
    },
    destroy(){disposed=true;ac?.abort();observer.disconnect();}
  };
}
