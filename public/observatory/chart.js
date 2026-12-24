import {axis,rad,turn,dot,coord,orientation,clamp,wrap,angle,starTable,starVector,fit,paintStar,canvasControls,download,constellations,degrees} from './celestial.js';

const presets=['흐루스크룽 몰로볼그','서부 카탄칼 몰로볼그','북부 카탄칼 몰로볼그','아랑상가르 몰로볼그','나이유마 몰로볼그','하위아','쓰쿠우후','아아쎄','카주빈'];
const key='constellations.v1';
const modes={sky:'관측지 전천',map:'적도 전천도',north:'북천',south:'남천',wheel:'회전 별자리판'};
function polar(v,cx,cy,r,sign,offset){
  const [dec,ra]=coord(v),rho=r*(1-sign*dec/90),theta=(sign*ra+offset)*rad;
  return [cx-Math.sin(theta)*rho,cy-Math.cos(theta)*rho];
}
function mapPoint(v,cx,cy,r,spin){
  const [dec,ra]=coord(v),a=angle(ra+spin)*rad,b=dec*rad;
  // Hammer equal-area projection with right ascension increasing to the left.
  const c=Math.sqrt(Math.max(.5,1+Math.cos(b)*Math.cos(a/2)));
  return [cx-2*r*Math.cos(b)*Math.sin(a/2)/c,cy-r*Math.sin(b)/c];
}
export function mount(root,app){
  const {state:s,config,icon,safe}=app;
  root.innerHTML=`<div class="chart-shell">
    <div class="chart-observe">
      <div class="chart-toolbar row">
        <select aria-label="투영법" data-field="mode">${Object.entries(modes).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select>
        <select aria-label="성표 한계등급" data-field="vision">${Object.entries(config.limits).map(([k,v])=>`<option value="${k}">${k} · ${v.toFixed(1)}등</option>`).join('')}</select>
        <button class="icon-btn" title="좌표선 표시" data-act="grid" aria-pressed="true">${icon('globe')}</button>
        <button class="icon-btn" title="이미지 저장" data-act="photo">${icon('download')}</button>
      </div>
      <canvas class="sky-canvas" role="img" aria-label="천구의 별과 별자리"></canvas>
      <div class="chart-floating"><span data-status></span><div>
        <button class="icon-btn ghost" data-act="minus" title="축소">${icon('minus')}</button>
        <button class="icon-btn ghost" data-act="plus" title="확대">${icon('plus')}</button>
        <button class="icon-btn ghost" data-act="reset" title="중심 복귀">${icon('reset')}</button></div></div>
    </div>
    <aside class="chart-side stack">
      <div class="row"><h2>성도 제작</h2><button class="ghost icon-btn" title="별자리 파일 불러오기" data-act="import">${icon('upload')}</button><button class="ghost icon-btn" title="별자리 파일 저장" data-act="export">${icon('download')}</button></div>
      <input hidden type="file" accept=".json" data-field="file">
      <label>문화권<input data-field="culture" maxlength="42" list="cultures" placeholder="문화권을 입력하세요"></label>
      <datalist id="cultures"></datalist>
      <div class="row"><label>방위 회전 <span data-deg></span></label><input type="range" data-field="spin" min="-180" max="180" step="1" value="0" aria-label="성도 방위 회전"></div>
      <label>표시할 별<select data-field="filter">
      <option value="all">투영 범위 전체</option><option value="above">현재 수평선 위</option><option value="circ">주극성</option><option value="never">뜨지 않는 별</option></select></label>
      <div class="chart-info"></div>
      <div class="chart-divider"></div>
      <div class="row"><h3>별자리 연결</h3><button data-act="undo" class="ghost">한 점 취소</button><button class="ghost" data-act="clear">새로</button></div>
      <p class="muted">별을 순서대로 누르거나 성표 번호를 입력하세요. 이미 연결한 별을 다시 누르면 그 별에서 이어집니다.</p>
      <form class="row"><input type="number" aria-label="성표 번호" required min="0" max="24684" placeholder="성표 번호 0~24684"><button>별 추가</button></form>
      <div class="chart-stops"></div>
      <div class="row"><input data-field="name" aria-label="별자리 이름" type="text" maxlength="42" placeholder="별자리 이름"><button data-act="save" class="primary">저장</button></div>
      <div class="chart-divider"></div>
      <h3>이 문화권의 별자리</h3><div class="chart-list stack"></div>
      <p class="muted">이 브라우저에 저장됩니다. 다른 컴퓨터로 옮길 때는 파일로 내보내세요.</p>
      <button data-act="trends">${icon('trends')}별자리의 장기 변화</button>
    </aside></div>`;
  const q=x=>root.querySelector(x),field=k=>q('[data-field='+k+']'),canvas=q('canvas');
  const saved=app.load('chart.v1',{});
  let records=constellations(app),mode=Object.hasOwn(modes,saved.mode)?saved.mode:'sky',spin=0;
  let filter='all',factor=1,dx=0,dy=0,raf=0,table,stars=[],grid=true,selected=null,edit=-1,stops=[],destroyed=false;
  field('culture').value=typeof saved.culture==='string'?saved.culture:presets[4];
  const culture=()=>field('culture').value.trim();
  field('vision').value=s.vision;field('mode').value=mode;
  function fillList(){
    q('datalist').innerHTML=[...new Set([...presets,...records.map(x=>x.culture)])].map(n=>`<option value="${safe(n)}"></option>`).join('');
    q('.chart-list').innerHTML=records.map((r,i)=>r.culture!==culture()?'':`<div class="row"><button data-edit="${i}">${safe(r.name)} · ${r.ids.length}점</button><button class="ghost" data-remove="${i}">삭제</button></div>`).join('')||'<p class="muted">저장한 별자리가 없습니다.</p>';
    app.save('chart.v1',{mode,culture:culture()});sync();
  }
  function sync(){
    q('.chart-stops').textContent=stops.map(i=>'#'+i).join(' → ');
    q('[data-act=save]').disabled=stops.length<2||!culture()||!field('name').value.trim();
    q('[data-act=save]').textContent=edit<0?'저장':'수정';
    q('[data-act=undo]').disabled=stops.length===0;draw();
  }
  function clear(){edit=-1;stops=[];selected=null;field('name').value='';sync()}
  function pick(id){
    if(!Number.isInteger(id)||id<0||id>=24685||stops.length>=256)return;
    selected=id;
    if(stops.at(-1)!==id)stops.push(id);
    sync();
  }
  function save(){
    const name=field('name').value.trim();
    if(stops.length<2||!name||!culture())return;
    if(records.some((r,i)=>r.culture===culture()&&r.name===name&&i!==edit))return app.notify('같은 문화권에 이 이름이 이미 있습니다.');
    records[edit<0?records.length:edit]={name,culture:culture(),ids:stops.slice()};
    app.save(key,records);clear();fillList();app.notify('별자리를 저장했습니다.');
  }
  async function read(file){
    try{
      if(!file||file.size>2000000)throw Error();
      const data=JSON.parse(await file.text());
      if(!Array.isArray(data)||data.length>1000||!data.every(x=>x&&['name','culture'].every(k=>typeof x[k]==='string'&&x[k].trim()&&x[k].length<=42)&&Array.isArray(x.ids)&&x.ids.length>=2&&x.ids.length<=256&&x.ids.every(i=>Number.isInteger(i)&&i>=0&&i<24685)))throw Error();
      let n=0;
      for(const record of data){
        if(records.find(x=>x.name===record.name&&x.culture===record.culture))continue;
        records.push({name:record.name,culture:record.culture,ids:record.ids});n++;
      }
      if(n)field('culture').value=records.at(-1).culture;
      app.save(key,records);clear();fillList();app.notify('별자리 '+n+'개를 추가했습니다.');
    }catch{app.notify('올바른 별자리 JSON 파일을 선택해 주세요.')}
    field('file').value='';
  }
  function reset(){dx=dy=spin=0;factor=1;field('spin').value=0;draw()}
  function zoom(ratio){factor=clamp(factor/ratio,1,16);if(factor===1)dx=dy=0;draw()}
  canvasControls(canvas,(x,y)=>{
    if(factor>1){dx=clamp(dx+x,-canvas.clientWidth*factor/2,canvas.clientWidth*factor/2);dy=clamp(dy+y,-canvas.clientHeight*factor/2,canvas.clientHeight*factor/2)}
    else{spin=Math.round(angle(spin+x*.3));field('spin').value=spin}
    draw();
  },zoom,(x,y)=>{
    let best=Infinity,id=null;
    for(const p of stars){
      const d=Math.hypot(p[0]-x,p[1]-y)-p[3];
      if(d<best&&d<12){best=d;id=p[2]}
    }
    if(id!==null)pick(id);
  });
  q('form').onsubmit=e=>{e.preventDefault();pick(Number(e.target.elements[0].value));e.target.reset()};
  field('spin').oninput=()=>{spin=+field('spin').value;draw()};
  field('name').oninput=sync;
  field('culture').oninput=()=>{edit=-1;fillList()};
  field('vision').onchange=()=>app.setVision(field('vision').value);
  field('file').onchange=()=>read(field('file').files[0]);
  field('mode').onchange=()=>{mode=field('mode').value;reset();fillList()};
  field('filter').onchange=()=>{filter=field('filter').value;draw()};
  root.onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.edit){
      edit=Number(b.dataset.edit);const entry=records[edit];
      stops=entry.ids.slice();selected=stops.at(-1);field('name').value=entry.name;sync();
    }else if(b.dataset.remove){
      const i=Number(b.dataset.remove);
      if(b.textContent==='삭제'){b.textContent='삭제 확인';setTimeout(()=>{if(b.isConnected)b.textContent='삭제'},4000);return}
      records.splice(i,1);app.save(key,records);clear();fillList();
    }else switch(b.dataset.act){
      case 'photo':canvas.toBlob(f=>download(f,'khartlan-chart.png'));break;
      case 'export':download(new Blob([JSON.stringify(records,null,2)],{type:'application/json'}),'constellations.json');break;
      case 'import':field('file').click();break;
      case 'clear':clear();break;
      case 'undo':stops.pop();selected=stops.at(-1)??null;sync();break;
      case 'save':save();break;
      case 'plus':zoom(.7);break;
      case 'minus':zoom(1.4);break;
      case 'reset':reset();break;
      case 'grid':grid=!grid;b.setAttribute('aria-pressed',String(grid));draw();break;
      case 'trends':app.go('trends');break;
    }
  };
  function draw(){if(!destroyed&&!raf)raf=requestAnimationFrame(paint)}
  function paint(){
    raf=0;
    if(!table)return;
    const {w,h,ctx}=fit(canvas);
    if(!w||!h)return;
    const cx=w/2+dx,cy=h/2+dy,r=Math.max(30,Math.min(w/(mode==='map'?4:2)-19,h/2-27))*factor;
    const basis=orientation(s,config,s.t),limit=config.limits[s.vision];
    const sign=mode==='south'||mode==='wheel'&&s.lat<0?-1:1;
    const rotating=mode==='wheel',isMap=mode==='map',isSky=mode==='sky';
    const theta=wrap((s.t%config.sidereal_s)/config.sidereal_s*360+s.lon);
    const polarRadius=rotating?r*90/(180-Math.abs(s.lat)):r;
    function project(v){
      if(isSky){
        const horiz=basis.map(a=>dot(a,v)),[alt,az]=coord(horiz),rho=(1-alt/90)*r;
        return [cx+rho*Math.sin((az+spin)*rad),cy-rho*Math.cos((az+spin)*rad)];
      }
      if(isMap)return mapPoint(v,cx,cy,r,spin);
      return polar(v,cx,cy,polarRadius,sign,spin+(rotating?-sign*theta:0));
    }
    function segment(vectors,color,line=1,dash=[]){
      ctx.beginPath();let prev=null;
      for(const v of vectors){
        const pt=v&&project(v);
        if(pt&&prev&&Math.hypot(pt[0]-prev[0],pt[1]-prev[1])<(isMap?2*r:1.5*r))ctx.lineTo(...pt);
        else if(pt)ctx.moveTo(...pt);
        prev=pt;
      }
      ctx.setLineDash(dash);ctx.lineWidth=line;ctx.strokeStyle=color;ctx.stroke();ctx.setLineDash([]);
    }
    const label=(text,x,y,color='#99aeca',size=11)=>{
      ctx.fillStyle=color;ctx.font=size+'px system-ui';ctx.textAlign='center';ctx.fillText(text,x,y);
    };
    ctx.fillStyle='#080e18';ctx.fillRect(0,0,w,h);
    const g=ctx.createRadialGradient(cx,cy,0,cx,cy,r*(isMap?2:1));g.addColorStop(0,'#142440');g.addColorStop(.8,'#0a162a');g.addColorStop(1,'#0d1a2b');
    ctx.beginPath();ctx.ellipse(cx,cy,isMap?r*2:r,r,0,0,turn);ctx.fillStyle=g;ctx.fill();ctx.strokeStyle='#637997';ctx.stroke();
    ctx.save();ctx.clip();
    if(grid){
      for(let d=-75;d<=75;d+=15)segment(Array.from({length:181},(_,j)=>axis(d,j*2)),d===0?'#cab6879e':'#57718a66',.8);
      for(let ra=0;ra<360;ra+=15)segment(Array.from({length:91},(_,i)=>axis(i*2-90,ra)),'#57718a66',.75);
    }
    const horizon=Array.from({length:361},(_,i)=>basis[0].map((x,k)=>x*Math.cos(i*rad)+basis[1][k]*Math.sin(i*rad)));
    if(!isSky)segment(horizon,'#70d4bfbd',1.1,[4,4]);
    const {table:buf,colors}=table;
    const shown=new Uint8Array(buf.length/8);
    stars=[];let count=0;
    for(let i=0,id=0;i<buf.length;i+=8,id++){
      const mag=buf[i+6];if(mag>limit)continue;
      const v=starVector(buf,id,s.t),above=dot(v,basis[2])>=0;
      const polarDist=v[2]*Math.sign(s.lat),cut=Math.cos(s.lat*rad);
      if((isSky||filter==='above')&&!above||filter==='circ'&&polarDist<=cut||filter==='never'&&polarDist>=-cut)continue;
      if(!isMap&&!isSky&&(rotating?v[2]*sign< -Math.cos(s.lat*rad):v[2]*sign<0))continue;
      const [x,y]=project(v);
      count++;shown[id]=1;
      if(x<0||y<0||x>w||y>h)continue;
      const size=clamp((.37+(7.6-mag)**1.43*.104)*factor**.2,.35,3.8);
      const opacity=clamp(.29+(7.6-mag)*.145)*(above||isSky?.98:.43);
      paintStar(ctx,x,y,size,colors[id],opacity);
      stars.push([x,y,id,size]);
    }
    ctx.globalAlpha=1;
    const idsToVectors=ids=>ids.map(id=>starVector(buf,id,s.t));
    let hidden=0;
    for(const shape of [...records.filter((r,i)=>r.culture===culture()&&i!==edit),{name:'',ids:stops}]){
      const vs=idsToVectors(shape.ids).map((v,i)=>{
        if(!shown[shape.ids[i]]){if(!shape.name)hidden++;return null}return v;
      });
      segment(vs,shape.name?'#82dace':'#f6cd82',shape.name?1.4:1.8);
      if(shape.name&&vs[0]){
        const [x,y]=project(vs[0]);label(shape.name,x,y-10,'#91eee3',13);
      }
      if(!shape.name)for(const v of vs){
        if(!v)continue;const [x,y]=project(v);ctx.beginPath();ctx.arc(x,y,5,0,turn);ctx.strokeStyle='#f3cf85';ctx.stroke();
      }
    }
    const frame=s.frame;
    if(frame){
      for(const obj of [frame.sky.hagan,...frame.sky.satellites]){
        if(obj.ra_deg==null)continue;
        const [x,y]=project(axis(obj.dec_deg,obj.ra_deg));
        ctx.beginPath();ctx.arc(x,y,4,0,turn);ctx.fillStyle=obj.color;ctx.fill();
        label(app.label(obj.name),x,y-9,obj.color);
      }
    }
    ctx.restore();
    if(!isMap)for(let i=0;i<360;i+=5){
      const a=(i+spin)*rad;
      const xy=t=>[cx+(isSky?1:-1)*Math.sin(a)*t,cy-Math.cos(a)*t];
      ctx.beginPath();ctx.moveTo(...xy(r+1));ctx.lineTo(...xy(r+(i%15===0?6:3)));ctx.strokeStyle='#59718e';ctx.stroke();
      if(i%90===0||i%30===0&&r>210){
        const [x,y]=xy(r+15);
        const title=isSky&&i%90===0?['북','동','남','서'][i/90]:isSky?i+'°':wrap(sign*i+(rotating?theta:0)).toFixed(0)+'°';
        label(title,x,y+4,i%90===0?'#f4cf87':'#9baec4',i%90===0?12:10);
      }
    }else if(grid){
      for(let i=-120;i<=120;i+=60){
        const [x,y]=mapPoint(axis(0,i-spin),cx,cy,r,spin);
        label(wrap(i-spin)+'°',x,y-6,'#e8cf9f');
      }
    }
    const panel=q('.chart-info');
    if(selected!=null){
      const v=starVector(buf,selected,s.t),[dec,ra]=coord(v),a=Math.asin(clamp(dot(v,basis[2]),-1,1))/rad;
      const pole=dec*Math.sign(s.lat),lim=90-Math.abs(s.lat);
      panel.innerHTML=`<strong>별 #${selected} · ${buf[selected*8+6].toFixed(2)}등</strong>
        <p>적경 ${degrees(ra)}　적위 ${degrees(dec)}</p><p>고도 ${degrees(a)} · ${pole>lim?'주극성':pole< -lim?'뜨지 않는 별':a>0?'수평선 위':'수평선 아래'}</p>${hidden?'<p>표시 범위 밖의 연결점 '+hidden+'개</p>':''}`;
    }else panel.innerHTML=`<strong>${modes[mode]} · ${count.toLocaleString()}개</strong><p>${isSky?'중심이 천정입니다. 바깥 원은 수평선입니다.':'청록색 점선은 관측지의 수평선입니다.'} ${rotating?'시각에 따라 성도가 회전합니다.':''}</p>`;
    q('[data-deg]').textContent=spin+'°';q('[data-status]').textContent=factor.toFixed(1)+'배 · '+(factor>1?'끌어서 이동':'끌어서 회전');
  }
  fillList();
  const ro=new ResizeObserver(draw);ro.observe(canvas);
  starTable().then(t=>{table=t;draw()}).catch(e=>app.notify(e.message));
  return {update(reason){field('vision').value=s.vision;if(reason!=='time')draw()},destroy(){ro.disconnect();cancelAnimationFrame(raf);destroyed=true}};
}
