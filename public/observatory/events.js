// Searches are anchored on a reference date, independent of the moving clock.
const kinds = {
  all:'모든 식과 엄폐', solar:'일식', lunar:'월식', mutual:'두 달의 엄폐',
  rise_set:'출몰', approach:'두 천체의 근접', cluster:'행성 집결', comet:'혜성의 최근접',
  double:'두 달의 동시 월식', sameDay:'같은 날 일식과 행성 집결'
};
const phases = {total:'개기',annular:'금환',partial:'부분',penumbral:'반영',rise:'출',set:'몰'};
const tints = {solar:'#ebc57d',lunar:'#b4b8fa',mutual:'#74d1c6',double:'#f6ab90',comet:'#84d3fb',rise_set:'#ebc57d',approach:'#aebef4',cluster:'#74d1c6',sameDay:'#ea9e87'};
const icons = {solar:'sun',lunar:'moon',mutual:'events',double:'events',comet:'star',rise_set:'sky',approach:'orbits',cluster:'chart',sameDay:'calendar'};
const pageSize = 18;
const number = n=>n.toLocaleString('ko-KR');
const angle = n=>n.toFixed(3)+'°';
const percent = f=>(f*100).toFixed(2)+'%';
const options = obj=>Object.entries(obj).map(([value,name])=>`<option value="${value}">${name}</option>`).join('');
let saved;

function intersection(a,b) {
  const left=Math.max(a[0],b[0]),right=Math.min(a[1],b[1]);
  return left<right ? [left,right] : null;
}

// Join whole eclipses first. Requiring both visible separately would misclassify
// cases where one moon sets before the other rises.
function simultaneous(rows,q,app) {
  const out=[];
  for(let i=0;i<rows.length;i++) {
    const a=rows[i];
    for (let j=i+1;j<rows.length;j++) {
      const b=rows[j];
      if (b.peak_s-a.peak_s>2*app.config.day_s) break;
      if(a.body===b.body) continue;
      const prefix=q.overlap;
      if(prefix&&[a,b].some(m=>!(prefix+'start_s' in m))) continue;
      const bounds=r=>[r[prefix+'start_s']??app.config.start_s,r[prefix+'end_s']??app.config.end_s];
      const overlap=intersection(bounds(a),bounds(b));
      if(!overlap) continue;
      const peak=(overlap[0]+overlap[1])/2;
      if (peak<q.start || peak>=q.end) continue;
      const visible=a.visible_intervals_s.flatMap(x=>b.visible_intervals_s.map(y=>intersection(x,y)))
        .filter(Boolean).map(x=>intersection(x,overlap)).filter(Boolean);
      out.push({kind:'double',members:[a,b],body:a.body,start_s:overlap[0],end_s:overlap[1],
        peak_s:peak,peak_date:app.date(peak),visible_intervals_s:visible,visible:!!visible.length,
        visible_at_peak:visible.some(([l,r])=>l<=peak&&peak<=r)});
    }
  }
  return out.sort((a,b)=>a.peak_s-b.peak_s);
}

function onSameDay(solar,clusters,q,config) {
  const day=r=>Math.floor(r.peak_s/config.day_s+q.site.lon/360);
  const groups=new Map();
  for(const row of clusters) {
    const key=day(row);
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(row);
  }
  return solar.flatMap(a=>(groups.get(day(a))||[]).map(b=>({
    kind:'sameDay',members:[a,b],peak_s:a.peak_s,peak_date:a.peak_date,
    body:a.body,target:'Hagan',visible:a.visible&&b.visible,visible_at_peak:a.visible_at_peak&&b.visible
  })));
}

async function query(q,app,signal,progress) {
  const {year_s:Y,day_s:D,start_s:lo,end_s:hi}=app.config;
  const tasks=[],byKind={};
  function add(kind,pad=0) {
    byKind[kind]=[];
    const last=Math.min(hi,q.end+pad);
    for(let start=Math.max(lo,q.start-pad);start<last;) {
      const end=Math.min(start+Y,last);
      const params={kind,start,end,...q.site};
      const extra=['cluster','comet'].includes(kind);
      if (extra) Object.assign(params,{limit:q.limit,count:q.count});
      if (kind==='rise_set') params.body=q.body;
      if (kind==='approach') Object.assign(params,{body:q.body,other:q.other,max_sep_deg:q.limit});
      tasks.push({op:extra?'encounters':'events',params});
      start=end;
    }
  }
  if(q.kind==='double') add('lunar',D);
  else if(q.kind==='sameDay') {add('solar');add('cluster',D)}
  else add(q.kind);
  for (const [i,{op,params}] of tasks.entries()) {
    signal.throwIfAborted();
    progress(`궤도에서 사건을 찾는 중  ·  ${i+1} / ${tasks.length}`);
    const result=await app.api(op,params,signal);
    byKind[params.kind].push(...result.events);
    if(byKind[params.kind].length>100000) throw Error('사건이 10만 건을 넘었습니다. 검색 기간이나 사건 종류를 좁혀 주세요.');
  }
  if(q.kind==='double') return simultaneous(byKind.lunar,q,app);
  if(q.kind==='sameDay') return onSameDay(byKind.solar,byKind.cluster,q,app.config);
  return byKind[q.kind];
}

export function mount(root,app) {
  const {state,config,icon,label,safe,formatDate}=app;
  const bodies=options(Object.fromEntries(Object.entries(config.names).filter(([k])=>k!=='Khartlan')));
  const span=(key,title)=>`<label>${title}<span class="evt-date">
    <input name="${key}Year" type="number" aria-label="${title} 연도" required>년
    <input name="${key}Day" type="number" aria-label="${title} 일" min="0" max="${Math.ceil(config.year_s/config.day_s)-1}" value="0" required>일
    </span></label>`;
  root.innerHTML=`<div class="evt-shell">
    <form class="evt-form panel">
      <div class="evt-controls">
        <label class="evt-kind">천문 사건<select name="kind">${options(kinds)}</select></label>
        ${span('start','시작일') + span('end','종료일 전까지')}
        <button type="button" data-current>현재 연도</button>
        <button type="submit" class="primary">${icon('search',16)}검색</button>
        <button type="button" data-cancel hidden>중단</button>
      </div>
      <div class="evt-options row">
        <label>천체<select name="body">${bodies}</select></label>
        <label>상대 천체<select name="other">${bodies}</select></label>
        <label>행성 수<select name="count">${options({3:3,4:4,5:5})}</select></label>
        <label>동시 월식의 조건<select name="overlap">${options({'':'반영 포함',umbra_:'두 달 모두 본영 진입',inner_:'두 달 모두 개기'})}</select></label>
        <label><span></span><input name="limit" type="number" min="0.000001" max="180" step="any" required></label>
        <span class="evt-hint"></span>
      </div>
    </form>
    <div class="evt-status" role="status"></div>
    <div class="evt-result" hidden>
      <section class="evt-overview panel">
        <div class="evt-head">
          <div class="row"><h2></h2><span class="evt-legend row"></span></div>
          <div class="evt-filters row">
            <select aria-label="대상 위성" data-moon>${options({all:'두 달 전체',Arshalrik:label('Arshalrik'),Nussalente:label('Nussalente')})}</select>
            <select aria-label="관측 조건" data-visible>${options({all:'모든 가시 조건',visible:'관측 가능',peak:'중심 시각에 관측 가능',hidden:'관측 불가'})}</select>
            <select aria-label="식의 종류" data-phase></select>
            <button type="button" data-export>${icon('download',15)}JSON</button>
          </div>
        </div>
        <div class="evt-track">
          <canvas aria-label="시간순 사건 분포. 클릭하면 가까운 사건을 선택합니다."></canvas>
          <div class="evt-now"></div>
        </div>
        <div class="evt-axis"></div>
      </section>
      <div class="evt-main">
        <section class="evt-list panel">
          <div class="row evt-list-head"><b>검색 결과</b><span class="evt-range"></span>
            <button class="icon-btn" data-prev aria-label="이전 쪽">${icon('prev',15)}</button>
            <button class="icon-btn" data-next aria-label="다음 쪽">${icon('next',15)}</button>
          </div>
          <div class="evt-rows"></div>
        </section>
        <section class="evt-detail panel"></section>
      </div>
    </div>
  </div>`;
  const $=sel=>root.querySelector(sel);
  const form=$('form'),fields=form.elements,chart=$('canvas');
  const kind=fields.kind,phase=$('[data-phase]'),visibility=$('[data-visible]'),moon=$('[data-moon]');
  const status=$('.evt-status'),result=$('.evt-result'),detail=$('.evt-detail');
  let run=null,record=null,rows=[],index=0,dead=false;
  const configFields=['kind','startYear','startDay','endYear','endDay','count','body','other','limit','overlap'];
  fields.other.value='Gnundeil';
  function current() {
    const year=app.date(Math.min(state.t,config.end_s-1)).year;
    fields.startYear.value=year;
    fields.endYear.value=year+1;
    fields.startDay.value=fields.endDay.value=0;
  }
  function setup() {
    const k=kind.value;
    const cluster=['sameDay','cluster'].includes(k);
    for(const [key,enabled] of Object.entries({
      count:cluster,body:['rise_set','approach'].includes(k),other:k==='approach',overlap:k==='double',
      limit:cluster||['approach','comet'].includes(k)
    })) {
      fields[key].disabled=fields[key].parentElement.hidden=!enabled;
    }
    fields.limit.previousElementSibling.textContent=k==='comet'?'거리 상한 (AU)':'각거리 상한 (°)';
    fields.limit.value=cluster?30:5;
    $('.evt-hint').textContent=({
      double:'두 월식이 겹치는 시간을 찾습니다. 기준 시각은 이 구간의 가운데입니다.',
      sameDay:'일식의 최대 시각과 행성 집결 시각을 관측지 평균태양일로 비교합니다.',
      cluster:'모든 행성 쌍 중 가장 큰 각거리가 극소가 되는 순간을 찾습니다.',
      comet:'관측지에서 페르토르디앙까지의 거리가 극소가 되는 순간을 찾습니다.',
      rise_set:'관측지 지평선을 천체 중심이 지나는 시각입니다.',
      approach:'관측지에서 본 두 천체의 중심 사이 각거리를 비교합니다.'
    })[k]||'제전은 음수, 제국 원년은 0으로 입력하세요. 기준년의 첫날은 0일입니다.';
  }
  function criteria() {
    const t=key=>app.toSeconds(+fields[key+'Year'].value,+fields[key+'Day'].value);
    const start=t('start'),end=t('end'),k=kind.value;
    if(start<config.start_s||end>config.end_s) throw Error(`검색 범위는 ${formatDate(config.start_s)}부터 ${formatDate(config.end_s)}까지입니다.`);
    if(end<=start) throw Error('종료일을 시작일보다 뒤로 지정해 주세요.');
    if(k==='approach'&&fields.body.value===fields.other.value) throw Error('서로 다른 두 천체를 선택해 주세요.');
    const q={kind:k,start,end,site:app.siteParams()};
    if(k==='double') q.overlap=fields.overlap.value;
    for(const key of ['body','other','limit','count']) if(!fields[key].disabled) q[key]=key==='body'||key==='other'?fields[key].value:+fields[key].value;
    return q;
  }
  function stop(message='') {
    run?.abort();
    run=null;
    form.querySelector('[type=submit]').disabled=false;
    $('[data-cancel]').hidden=true;
    status.textContent=message;
  }
  function invalidate(message='조건을 변경했습니다. 검색을 눌러 결과를 갱신하세요.') {
    stop(message);
    result.hidden=true;
    record=saved=null;
  }
  async function search() {
    stop();
    result.hidden=true;
    if(state.terrain==='pending') return stop('관측지의 지평선을 계산하고 있습니다.');
    if(!form.reportValidity()) return;
    let q;
    try {q=criteria()} catch(e) {return stop(e.message)}
    const token=new AbortController();
    run=token;
    form.querySelector('[type=submit]').disabled=true;
    $('[data-cancel]').hidden=false;
    try {
      const cacheKey=JSON.stringify(q);
      const cached=saved?.key===cacheKey;
      const sameMode=saved?.q.kind===q.kind;
      const all=cached?saved.all:await query(q,app,token.signal,s=>status.textContent=s);
      if(dead||run!==token) return;
      if(state.terrain==='pending') return invalidate('관측지의 지평선을 계산하고 있습니다.');
      stop();
      record={key:cacheKey,q,all,inputs:Object.fromEntries(configFields.map(k=>[k,fields[k].value]))};
      const filterable=['all','solar','lunar','mutual','rise_set','sameDay'].includes(q.kind);
      phase.hidden=!filterable;
      const allowed=q.kind==='rise_set'?['rise','set']:['total','partial','annular','penumbral'].filter(p=>p==='penumbral'?['all','lunar'].includes(q.kind):p!=='annular'||q.kind!=='lunar');
      phase.innerHTML=options({all:q.kind==='rise_set'?'출몰 전체':'식 전체',...Object.fromEntries(allowed.map(k=>[k,phases[k]]))});
      phase.value=filterable&&sameMode?saved.phase:'all';
      visibility.value=sameMode?saved.visibility:'all';
      visibility.hidden=q.kind==='rise_set';
      moon.hidden=!['solar','lunar','all','sameDay'].includes(q.kind);
      moon.value=sameMode?saved.moon:'all';
      result.hidden=false;
      applyFilters(sameMode?saved.selected:state.t);
    } catch(e) {
      if(run===token) stop('검색에 실패했습니다. '+e.message);
    }
  }
  function applyFilters(t) {
    const {all,q}=record;
    rows=all.filter(r=>{
      const c=r.kind==='sameDay'?r.members[0]:r;
      const visible={all:true,visible:r.visible,peak:r.visible_at_peak??r.visible,hidden:!r.visible}[visibility.value];
      return visible&&(phase.value==='all'||c.classification===phase.value)
        &&(moon.value==='all'||r.body===moon.value||r.target===moon.value);
    });
    $('.evt-head h2').textContent=number(rows.length)+'건';
    const counts={};
    for(const r of rows) counts[r.kind]=(counts[r.kind]||0)+1;
    $('.evt-legend').innerHTML=Object.entries(counts).map(([k,n])=>`<span style="--tint:${tints[k]}">${kinds[k]} ${number(n)}</span>`).join('');
    const date=t=>{const d=app.date(t);return app.yearLabel(d.year)+' '+d.day+'일'};
    $('.evt-axis').innerHTML=`<span>${date(q.start)}</span><span>${date(q.end)}</span>`;
    chart.title=rows.length?'막대는 시간대별 발생 건수입니다. 흰 선은 선택한 사건, 청록 점선은 현재 시각입니다.':'';
    $('[data-export]').disabled=!rows.length;
    choose(nearest(t));
  }
  function nearest(t) {
    let l=0,r=rows.length;
    while(l<r) {
      const m=(l+r)>>>1;
      if(rows[m].peak_s<t) l=m+1;
      else r=m;
    }
    return l&&(!rows[l]||t-rows[l-1].peak_s<=rows[l].peak_s-t)?l-1:l;
  }
  function describe(r) {
    const status=phases[r.classification]||'';
    const names=(r.bodies||[r.body,r.other]).filter(Boolean).map(label).join(' · ');
    if(r.kind==='rise_set') return [label(r.body)+(status==='출'?' 떠오름':' 지는 시각'),r.az_deg==null?'지평선 통과':'방위각 '+angle(r.az_deg)];
    if(r.kind==='mutual') return [status+' 엄폐',label(r.body)+' → '+label(r.target)];
    if(r.members) return [kinds[r.kind],r.members.map(m=>describe(m)[0]).join(' · ')];
    return [status+kinds[r.kind],names];
  }
  function visibleText(r) {
    if(r.kind==='rise_set') return '지평선 통과';
    if(!r.visible) return '관측 불가';
    return r.visible_at_peak===false?'일부 시간만':'관측 가능';
  }
  function glyph(r) {
    return `<span class="evt-glyph" style="--tint:${tints[r.kind]}">${icon(icons[r.kind],21)}</span>`;
  }
  function choose(i,scroll=false) {
    index=Math.min(Math.max(0,i),Math.max(rows.length-1,0));
    const selected=rows[index],first=Math.floor(index/pageSize)*pageSize;
    const last=Math.min(rows.length,first+pageSize);
    saved={...record,visibility:visibility.value,phase:phase.value,moon:moon.value,selected:selected?.peak_s??state.t};
    $('.evt-range').textContent=rows.length?`${number(first+1)}–${number(last)} / ${number(rows.length)}`:'0';
    $('[data-prev]').disabled=first===0;
    $('[data-next]').disabled=last===rows.length;
    const list=$('.evt-rows');
    list.innerHTML=rows.slice(first,last).map((r,j)=>{
      const [title,name]=describe(r);
      return `<button data-index="${first+j}" aria-pressed="${first+j===index}">
        ${glyph(r)}<span><b>${title}</b><small>${name}</small></span>
        <span class="evt-summary">${formatDate(r.peak_s)}<small class="${r.visible?'evt-good':''}">${visibleText(r)}</small></span>
      </button>`;
    }).join('')||'<p class="muted">해당하는 사건이 없습니다. 검색 기간이나 필터를 조정해 보세요.</p>';
    const active=list.querySelector('[aria-pressed=true]');
    if(active) {
      const offset=active.getBoundingClientRect().top-list.getBoundingClientRect().top;
      if(offset<0||offset+active.clientHeight>list.clientHeight) list.scrollTop+=offset-active.offsetHeight;
    }
    detail.innerHTML=selected?detailHTML(selected):'<p class="muted">사건을 선택하면 시각과 관측 조건이 표시됩니다.</p>';
    if(scroll&&matchMedia('(max-width:800px)').matches) detail.scrollIntoView({block:'start'});
    draw();
  }

  function detailHTML(r) {
    const [title,name]=describe(r);
    const target=r.target||r.body;
    return `<div class="evt-hero">${glyph(r)}
        <div><h2>${title}</h2><span>${name}</span></div>
        <b class="${r.visible?'evt-good':'muted'}">${visibleText(r)}</b>
      </div>
      <div class="evt-date-line">${formatDate(r.peak_s)}</div>
      <div class="evt-local">${safe(state.siteName)} · 현지 평균태양시 ${app.clock(r.peak_s,state.lon)}</div>
      <div class="row evt-jumps">
        <button class="primary" data-go="sky" data-time="${r.peak_s}" data-target="${target}">${icon('sky',17)}이 시각의 하늘</button>
        <button data-go="globe" data-time="${r.peak_s}">${icon('globe',16)}행성</button>
        <button data-go="orbits" data-time="${r.peak_s}">${icon('orbits',16)}항성계</button>
      </div>
      ${r.kind==='sameDay'?'<p>두 사건 모두 각 시각에 관측 가능한지 표시합니다. 위 시각은 일식의 최대 시각입니다.</p>':facts(r)}
      ${(r.members||[]).map(m=>`<h3>${describe(m).join(' · ')}</h3>${facts(m)}`).join('')}
      <p>표의 시각을 누르면 해당 순간의 하늘로 이동합니다. 가시 여부는 천체 중심과 ${state.horizon?'지형 지평선':'수평선'}을 기준으로 계산하며, 대기 굴절과 하늘 밝기는 반영하지 않습니다.</p>`;
  }
  function facts(r) {
    const items=[];
    const add=(k,v)=>items.push(`<div><span>${k}</span><b>${v}</b></div>`);
    if(r.alt_deg!=null) add(r.kind==='cluster'?'최저 고도':'고도',angle(r.alt_deg));
    if(r.az_deg!=null) add('방위각',angle(r.az_deg));
    if(r.other_alt_deg!=null) add('상대 천체 고도',angle(r.other_alt_deg));
    if(r.separation_deg!=null) add(r.kind==='cluster'?'최대 각거리':'중심 각거리',angle(r.separation_deg));
    if(r.distance_au!=null) add('관측지와의 거리',r.distance_au.toFixed(6)+' AU');
    if(r.obscured_fraction!=null) add('가린 면적',percent(r.obscured_fraction));
    if(r.umbra_fraction!=null) {
      add('본영 면적',percent(r.umbra_fraction));
      add('반영 포함 면적',percent(r.penumbra_fraction));
    }
    const lunar=r.kind==='lunar',both=r.kind==='double';
    const edges=lunar?'반영':both?'중첩':r.kind==='mutual'?'엄폐':'식';
    const middle=phases[r.classification];
    const peak=both?'중첩 중간':r.kind==='rise_set'?middle:r.kind==='cluster'?'집결':r.kind==='mutual'?'최대 엄폐':'start_s' in r?'최대식':'최근접';
    const jump=(title,t)=>`<button data-go="sky" data-time="${t}" data-target="${r.target||r.body}" title="이때의 하늘 보기">
      <span>${title}</span>${formatDate(t)}${icon('arrow',14)}</button>`;
    const contacts=[[edges+' 시작',r.start_s],['본영 시작',r.umbra_start_s],[middle+' 시작',r.inner_start_s],
      [peak,r.peak_s],[middle+' 종료',r.inner_end_s],['본영 종료',r.umbra_end_s],[edges+' 종료',r.end_s]];
    return `<div class="evt-facts">${items.join('')}</div>${durationBar(r)}
      <div class="evt-contacts">${contacts.filter(([,t])=>t!=null).map(([s,t])=>jump(s,t)).join('')}</div>
      ${r.visible_intervals_s?.length?`<div class="evt-contacts evt-window">
        ${r.visible_intervals_s.map(([a,b])=>jump('관측 시작',a)+jump('관측 종료',b)).join('')}</div>`:''}`;
  }
  function durationBar(r) {
    if(r.start_s==null||r.end_s==null||r.end_s<=r.start_s) return '';
    const duration=r.end_s-r.start_s;
    const start=t=>100*(t-r.start_s)/duration;
    const layer=(a,b,cls)=>a==null||b==null?'':`<span class="${cls}" style="left:${start(a)}%;width:${start(b)-start(a)}%"></span>`;
    const totalSeconds=Math.round(duration/config.day_s*86400);
    const hours=Math.floor(totalSeconds/3600);
    const minutes=Math.floor(totalSeconds%3600/60);
    return `<div class="evt-duration"><div class="evt-rail">
      ${layer(r.umbra_start_s,r.umbra_end_s,'evt-umbra')}
      ${layer(r.inner_start_s,r.inner_end_s,'evt-inner')}
      ${r.visible_intervals_s.map(([a,b])=>layer(a,b,'evt-lit')).join('')}
      <i style="left:${start(r.peak_s)}%"></i>
      </div><span>지속 시간 ${hours?hours+'시간 ':''}${minutes}분 ${totalSeconds%60}초</span>
      ${r.visible?'<span class="evt-good">관측 구간</span>':''}</div>`;
  }
  function fraction(t) {
    const {start,end}=record.q;
    return (t-start)/(end-start);
  }
  function clock() {
    if(!record||result.hidden) return;
    const pos=fraction(state.t);
    $('.evt-now').hidden=pos<0||pos>1;
    $('.evt-now').style.left=pos*100+'%';
  }
  function draw() {
    if(dead||result.hidden||!record) return;
    const w=chart.clientWidth,h=chart.clientHeight,scale=window.devicePixelRatio||1;
    chart.width=w*scale;chart.height=h*scale;
    const ctx=chart.getContext('2d');
    ctx.scale(scale,scale);
    for(let i=0;i<=20;i++){
      ctx.fillStyle='#354861';
      ctx.fillRect(Math.floor((w-1)*i/20),i%5?h-5:0,1,h);
    }
    // Stack nearby peaks at screen resolution. No binning is used for picking.
    const bins=new Map();
    for(const row of rows){
      const bin=Math.floor((w-1)*fraction(row.peak_s)/5);
      if(!bins.has(bin)) bins.set(bin,new Map());
      const counts=bins.get(bin);
      counts.set(row.kind,1+(counts.get(row.kind)||0));
    }
    let max=1;
    for(const counts of bins.values()) max=Math.max(max,[...counts.values()].reduce((a,b)=>a+b,0));
    const unit=(h-10)/max;
    for(const [bin,counts] of bins) {
      let y=h-3;
      for(const [k,n] of counts){
        ctx.fillStyle=tints[k];
        ctx.fillRect(bin*5,y-unit*n,3,unit*n);
        y-=unit*n;
      }
    }
    if(rows.length){
      const x=(w-1)*fraction(rows[index].peak_s);
      ctx.fillStyle='#ffffff';
      ctx.fillRect(x-1,0,2,h);
      ctx.beginPath();ctx.moveTo(x-5,0);ctx.lineTo(x+5,0);ctx.lineTo(x,6);ctx.fill();
    }
    clock();
  }
  function exportData() {
    const payload={model:config.model,epoch_year:config.epoch_year,year_s:config.year_s,day_s:config.day_s,
      observer_name:state.siteName,query:record.q,filters:{visibility:visibility.value,phase:phase.value,moon:moon.value},events:rows};
    const a=document.createElement('a');
    a.download=`khartlan-${record.q.kind}-${app.date(record.q.start).year}.json`;
    a.href=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  }
  const observer=new ResizeObserver(draw);
  observer.observe(chart);
  form.oninput=()=>invalidate();
  kind.onchange=()=>{setup();invalidate()};
  form.onsubmit=e=>{e.preventDefault();search()};
  $('[data-current]').onclick=()=>{current();invalidate()};
  $('[data-cancel]').onclick=()=>stop('검색을 중단했습니다.');
  $('[data-export]').onclick=exportData;
  $('[data-prev]').onclick=()=>choose(index-pageSize);
  $('[data-next]').onclick=()=>choose(index+pageSize);
  moon.onchange=phase.onchange=visibility.onchange=()=>applyFilters(rows[index]?.peak_s??state.t);
  $('.evt-rows').onclick=e=>{
    const button=e.target.closest('[data-index]');
    if(button) choose(+button.dataset.index,true);
  };
  detail.onclick=e=>{
    const button=e.target.closest('[data-time]');
    if(!button) return;
    const {time,go,target}=button.dataset;
    app.setTime(+time);
    if(go==='sky') app.focus(target);
    else app.go(go);
  };
  chart.onclick=e=>{
    const {start,end}=record.q;
    if(rows.length) choose(nearest(start+e.offsetX/chart.clientWidth*(end-start)),true);
  };
  chart.onmousemove=e=>{
    if(!rows.length) return;
    const {start,end}=record.q;
    const r=rows[nearest(start+e.offsetX/chart.clientWidth*(end-start))];
    chart.title=describe(r).join(' · ')+'\n'+formatDate(r.peak_s)+'\n'+visibleText(r);
  };
  current();
  if(saved) kind.value=saved.inputs.kind;
  setup();
  if(saved) for(const [k,v] of Object.entries(saved.inputs)) fields[k].value=v;
  return {
    update(reason) {
      if(reason==='site-pending') {
        result.hidden=true;
        stop('관측지의 지평선을 계산하고 있습니다.');
      }
      if(reason==='init'||reason==='site') search();
      if(reason==='time') clock();
    },
    destroy(){dead=true;stop();observer.disconnect()}
  };
}
