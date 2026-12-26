import { terrainRoot, terrainTiles, highlightWater } from './terrain';
type Layer = { name: string; label: string; key: [string, string][] };
type Habitat = [string, number, number, number, number, string];
type Group = {id:string; title:string; items: Habitat[]};
type Deposit = { name:string; group:string; items:number[] };
const atlasRoot = '/canon-assets/v2.1.0/';
type Hazard=[string,string,number,number];
const linkTo=(path:string,name:string)=>path+'#'+name.replaceAll('·','').replaceAll(' ','-');
const chostlo = [-20,28,5];
const northeastAullan = [45,-10,6.3];
const westHruskrung = [-141,17,7];
const regions = [[0,0,1],[-97,15,1.52],[103,43,2.7],[55,-40,2.12],[-26,15,3.7],[66,-64,11],[-78,1,10],[7,-24,12],chostlo,northeastAullan,westHruskrung,[-87,22,7.5],[88.125,20.625,16]];
type Overlay = HTMLCanvasElement | HTMLImageElement;
const cache = new Map<string,Promise<ArrayBuffer>>();
function bytes(path:string) {
  if (!cache.has(path)) cache.set(path,fetch((path==='layers.json'?terrainRoot:atlasRoot)+path).then(res=>{
    if (!res.ok) throw Error(path);
    return res.arrayBuffer();
  }).catch(e=>{cache.delete(path);throw e;}));
  return cache.get(path)!;
}
async function unpack(data:ArrayBuffer) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Response(stream).arrayBuffer();
}
async function json<T>(path:string):Promise<T> {
  return JSON.parse(new TextDecoder().decode(await bytes(path+'.json')));
}
async function image(url:string) {
  const img = new Image(); img.src=url;
  await img.decode();return img;
}
function options(menu:HTMLSelectElement, entries:string[], value:number) {
  menu.replaceChildren(...entries.map((s,i)=>new Option(s,String(i))));
  menu.selectedIndex=Math.max(0,value);
}
const clamp=(v:number,a:number,b:number)=>Math.min(b,Math.max(a,v));
const fmt=(x:number,y:number)=>Math.abs(y).toFixed(1)+'°'+(y<0?'S':'N')+'  '+Math.abs(x).toFixed(1)+'°'+(x<0?'W':'E');
function init(root:HTMLElement) {
  const el=<T extends HTMLElement=HTMLElement>(s:string)=>root.querySelector<T>(s)!;
  const layer=el<HTMLSelectElement>('.map-layer');
  const region=el<HTMLSelectElement>('.map-region');
  const detail=el<HTMLSelectElement>('.map-type');
  const family=el<HTMLSelectElement>('.map-family');
  const era=el<HTMLSelectElement>('.map-era');
  const people=el<HTMLSelectElement>('.map-people');
  const fit=el('.map-fit');
  const read=el<HTMLAnchorElement>('.map-read');
  const observer=el('.map-observer');
  const sky=el<HTMLAnchorElement>('.map-sky');
  const coordinates=el('.map-coordinates');
  let site:[number,number]|undefined;
  const key=el('.map-key');
  const indicator=el('.map-indicator');
  const scale=el('.map-scale');
  const canvas=el<HTMLCanvasElement>('canvas');
  const ctx=canvas.getContext('2d')!;
  const base=el<HTMLImageElement>('.map-base');
  const group=root.dataset.group;
  const stage=el('.atlas-stage');
  const intro=el('.map-info');
  layer.value=root.dataset.layer || 'relief';
  let epoch=0, zoom=1, x=0, y=0, w=0,h=0, ratio=1;
  let map:HTMLImageElement|undefined, mask:Overlay|undefined;
  let dots:number[]=[], focus:number[]=[], guide:Group[]=[];
  let ores:Deposit[]=[];
  let title='',note='', active='',selection='';
  let layers:Record<string,Layer>={}, pending=0;
  const drawTiles=terrainTiles(render);
  const detailStatus=document.createElement('span');
  const pixel=()=>Math.min(w/360,h/180)*zoom;
  function center() {
    x=clamp(x,Math.min(0,-180+w/(2*pixel())),Math.max(0,180-w/(2*pixel())));
    y=clamp(y,Math.min(0,-90+h/(2*pixel())),Math.max(0,90-h/(2*pixel())));
  }
  function paint() {
    pending=0;
    if(!map||!w||!h) return;
    center();
    const factor=pixel(),wid=360*factor,hei=180*factor;
    const L=w*.5-(180+x)*factor,T=h*.5-(90-y)*factor;
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.fillStyle='#bcdde4';ctx.fillRect(0,0,w,h);
    ctx.imageSmoothingEnabled=active==='rivers'?!selection:zoom<3||active==='relief'||active==='precivil';
    ctx.drawImage(map,L,T,wid,hei);
    const level=drawTiles(ctx,active,zoom,L,T,wid,w,h);
    canvas.dataset.level=String(level);
    const water=active==='rivers';
    if(water||active==='precivil'||active==='relief') {
      detailStatus.textContent=level===-1?' 상세 지도를 읽지 못해 전역 지도를 표시합니다.':
        level===-2?' 상세 지도 불러오는 중…':water?
        ' 현재 집수 면적 '+(level===16?'250':level===4?'2,500':'25,000')+'km² 이상을 표시합니다.':'';
    }
    if(water) {
      const rows=layers.rivers.key;
      const min=level===16?2:level===4?3:4;
      const hidden=(i:number)=>(i>=2 && i<min)||(i===7 && level!==16);
      key.querySelectorAll('button').forEach((button,i)=>{
        button.disabled=hidden(i)&&rows[i][1]!==selection;
      });
      if(selection) {
        const i=rows.findIndex(([,color])=>color===selection);
        if(hidden(i)) indicator.textContent='더 확대하면 선택한 하천이 보입니다.';
        else {
          highlightWater(ctx,selection);
          indicator.textContent='붉은색 · '+rows[i][0];
        }
      }
    }
    if(mask) {
      ctx.imageSmoothingEnabled=zoom<=2 || active==='precivil';
      ctx.drawImage(mask,L,T,wid,hei);
    }
    ctx.lineWidth=.7;ctx.strokeStyle='rgba(34,69,77,.15)';
    const step=zoom>8?5:zoom>3?10:30;
    ctx.beginPath();
    for(let i=0;i<=360;i+=step){ctx.moveTo(L+i*factor,T);ctx.lineTo(L+i*factor,T+hei)}
    for(let j=0;j<=180;j+=step){ctx.moveTo(L,T+j*factor);ctx.lineTo(L+wid,T+j*factor)}
    ctx.stroke();
    if (dots.length) {
      ctx.fillStyle='#a62339';ctx.strokeStyle='#fff9f5';ctx.lineWidth=.72;ctx.beginPath();
      for(let i=0;i<dots.length;i+=2) {
        const cx=w/2+(dots[i]/1000-x)*factor,cy=h/2+(y-dots[i+1]/1000)*factor;
        if(cx<-5||cy<-5||cx>w+5||cy>h+5)continue;
        const r=clamp(1.65+zoom*.44,2,4.5);
        ctx.moveTo(cx+r,cy);ctx.arc(cx,cy,r,0,Math.PI*2);
      }
      ctx.stroke();ctx.fill();
    }
    const spread = active==='precivil';
    const names:[string,number,number][] =zoom<3.25
      ? [['흐루스크룽',-112,16],['카탄칼',101,44],spread?['아울란',39,-42]:['아울란',44,-21]]
      : [['스킵다울강',7.517514,-23.949034+18/factor],['나이유마',66,-64.5],['탄깜',-77.79,1.28],['하즈투른',66.65,39.48],['파르샤웅',99.2,59.49],['흐루스크룽 중앙 고원',-120.7,24.8]];
    if (zoom>=3.25 || (spread && zoom>=2)) {
      // Keep the small Arangsangar lake district (16.8–20.2° S) clear at any pixel scale.
      names.push(['아랑상가르',36.96,spread ? -16.8+14/factor : -18.97]);
    }
    if (spread && zoom>=3.25) {
      names.push(['초스틀로 산맥',-14,28],['트하카트강',-67,6],['하난카탄칼섬',25.3,40.8]);
    }
    ctx.textAlign='center';ctx.lineJoin='round';ctx.textBaseline='middle';
    ctx.font='600 '+(w<530?11:zoom<2?16:14)+'px "Noto Sans KR Variable", sans-serif';
    ctx.lineWidth=3;ctx.strokeStyle='#fffdf1dc';ctx.fillStyle='#163e48';
    for(const [name,a,b] of names) {
      const tx=w/2+(a-x)*factor,ty=h/2+(y-b)*factor;
      if(tx<24||ty<14||tx>w-28||ty>h-14)continue;
      ctx.strokeText(name,tx,ty);ctx.fillText(name,tx,ty);
    }
    // Follow the map centre until a particular observing point is selected.
    if(site) {
      const sx=w/2+(site[0]-x)*factor,sy=h/2+(y-site[1])*factor;
      if(sx<0||sx>w||sy<0||sy>h) site=undefined;
      else {
        ctx.beginPath();ctx.arc(sx,sy,6,0,2*Math.PI);
        ctx.lineWidth=3;ctx.strokeStyle='#fff';ctx.fillStyle='#153455';
        ctx.fill();ctx.stroke();
      }
    }
    const [lon,lat]=site??[x,y];
    sky.href=`/observatory/?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}#sky`;
    coordinates.textContent=(site?'관측점 ':'지도 중심 ')+fmt(lon,lat);
    observer.hidden=false;
    scale.textContent=zoom.toFixed(1)+'×　'+fmt(x,y);
  }
  function render(){if(!pending)pending=requestAnimationFrame(paint)}
  function resize(){
    w=stage.clientWidth;h=stage.clientHeight;ratio=Math.min(2,devicePixelRatio||1);
    canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);render();
  }
  function jump(coords:number[]) {
    site=undefined;[x,y,zoom]=coords;render();
  }
  function magnify(f:number,dx=0,dy=0) {
    const prev=pixel();
    zoom=clamp(zoom*f,1,18);
    x+=dx*(1/prev-1/pixel());y-=dy*(1/prev-1/pixel());
    region.value='';render();
  }
  function legend(values:[string,string][],allow=false){
    key.replaceChildren();
    for(const [name,c] of values) {
      const item=document.createElement(allow?'button':'span');
      const dot=document.createElement('i');
      dot.style.backgroundColor=c;item.append(dot,document.createTextNode(name));
      if(allow) {
        item.setAttribute('aria-pressed',String(selection===c));
        item.addEventListener('click',()=>{
          selection=selection===c?'':c;
          const tmp=document.createElement('canvas');
          if(selection&&map&&active!=='rivers') {
            tmp.width=map.naturalWidth;tmp.height=map.naturalHeight;
            const g=tmp.getContext('2d')!;
            g.drawImage(map,0,0);
            const data=g.getImageData(0,0,tmp.width,tmp.height);
            const pixels=data.data,target=parseInt(c.slice(1),16);
            for(let i=0;i<pixels.length;i+=4) {
              const col=(pixels[i]<<16)+(pixels[i+1]<<8)+pixels[i+2];
              if(col===target){pixels[i]=152;pixels[i+1]=29;pixels[i+2]=50;}
              else if(col===0xbcdde4 || col===0x438aa6)pixels[i+3]=0;
              else{pixels[i]=241;pixels[i+1]=238;pixels[i+2]=224;}
            }
            g.putImageData(data,0,0);mask=tmp;
          } else mask=undefined;
          indicator.textContent=selection?'붉은색 · '+name:'';
          for(const button of key.querySelectorAll('button'))button.setAttribute('aria-pressed',String(button===item&&!!selection));
          render();
        });
      }
      key.append(item);
    }
  }
  async function refresh(mode='item', target?:string) {
    const seq=++epoch, kind=layer.value;
    const bio=kind==='bio',ore=kind==='ore',risk=kind==='hazards',spread=kind==='precivil';
    const period=era.value, who=people.value;
    const mollobolgeu=who==='mollobolgeu';
    const northeastExpansion=period==='early' && (who==='all'||mollobolgeu);
    const west=who==='hawia'||who==='sseukuuhu';
    const shortcut=mollobolgeu?'아울란 북동부':west?'흐루스크룽 서부':'초스틀로';
    indicator.textContent='지도를 불러오는 중';
    el('.map-era-wrap').hidden=el('.map-people-wrap').hidden=!spread;
    el('.map-family-wrap').hidden=!bio;
    el('.map-type-wrap').hidden=!(bio||ore||risk);
    fit.hidden=!(bio||ore||risk||spread);
    fit.textContent=spread?shortcut+' 확대':risk?'취약 지역 확대':'분포 중심 확대';
    read.hidden=true;
    let route='';
    const first=mode==='layer';
    try {
      const surface=spread?'relief':bio||ore?'neutral':kind;
      const [values,pic,range]=await Promise.all([
        json<Record<string,Layer>>('layers'),
        risk ? undefined : image((['relief','rivers','neutral'].includes(surface)?terrainRoot:atlasRoot)+surface+'.webp'),
        spread ? image(root.dataset.rangeRoot+'spread-'+period+'-'+who+'.webp') : undefined
      ]);
      if(seq!==epoch)return;
      layers=values;
      let points:number[]=[],where:number[]=[], overlay:Overlay|undefined;
      let keys:[string,string][]=[];
      let final=pic;
      if (spread) {
        overlay=range;
        where=mollobolgeu?northeastAullan:west?westHruskrung:chostlo;
        title=era.selectedOptions[0].text+' · '+people.selectedOptions[0].text;
        note='이 시기까지 확인된 생활권을 모두 합쳐 표시했습니다. 특정 시점의 인구 분포나 국경을 뜻하지 않습니다.';
        if (who==='all') note+=' 빗금은 여러 종족의 생활권이 겹친 곳입니다.';
        if (period==='pre' && ['all','aasse','kajubin'].includes(who)) {
          note+=' 초스틀로 산맥 북쪽에는 카주빈이, 남쪽에는 아아쎄가 살았습니다. 두 종족 모두 아직 트하카트강에 이르지 않았습니다.';
        } else if (who==='all'||who==='kajubin') {
          note+=period==='proto'
            ? ' 원고대에 카주빈은 초스틀로 북쪽에서 트하카트강 쪽으로 생활권을 넓혔습니다.'
            : ' 상고대 초기에는 이미 트하카트강 근처에 카주빈이 살았습니다.';
        }
        if (northeastExpansion) {
          note+=' 상고대 말에는 아랑상가르 몰로볼그의 생활권이 아울란 북동부까지 넓어졌습니다.';
        } else if (mollobolgeu) {
          note+=' 아울란의 아랑상가르 몰로볼그는 산맥 북사면에, 나이유마 계통은 저지대 호숫가에 자리 잡았습니다.';
        }
        if (who==='hawia') note+=' 아누하치신은 서부에서 동진했고, 동부 하위아는 고원 동쪽의 하천을 따라 남진했습니다.';
        if (who==='sseukuuhu') note+=' 서부 쓰쿠우후는 북상했으나 선사시대 말에는 아직 아누하치신의 생활권과 맞닿지 않았습니다.';
        if (mollobolgeu) note+=' 나이유마 계통은 역사시대에 별도로 남동쪽 고지에 올랐습니다.';
        for (const option of people.options) {
          if (option.dataset.color && (who==='all'||who===option.value)) keys.push([option.text,option.dataset.color]);
        }
        if (mollobolgeu) route=root.dataset.aullanRoutes!;
        else if (location.pathname!=='/history/expansion') route='/history/expansion';
      } else if (bio) {
        if(!guide.length)guide=await json<Group[]>('species');
        if(seq!==epoch)return;
        if(first)options(family,guide.map(g=>g.title),guide.findIndex(g=>g.id===group));
        const item=guide[family.selectedIndex];
        if(first||mode==='group')options(detail,['분류 전체',...item.items.map(i=>i[0])],0);
        if(target)detail.selectedIndex=1+item.items.findIndex(i=>i[0]===target);
        const selected=detail.selectedIndex-1;
        route='/guide/'+item.id;
        if(selected>=0)route=linkTo(route,item.items[selected][0]);
        const cells=await bytes('habitats-'+item.id+'.bin');
        if(seq!==epoch)return;
        const sets=selected<0?item.items:[item.items[selected]];
        const sequences=await Promise.all(sets.map(([,from,len])=>unpack(cells.slice(from,from+len))));
        if(seq!==epoch)return;
        const temp=document.createElement('canvas');temp.width=3600;temp.height=1800;
        const g=temp.getContext('2d')!, field=g.createImageData(3600,1800), px=new Uint32Array(field.data.buffer);
        const hist=new Uint32Array(90*45);
        for(const seq of sequences) {
          let cell=0;
          for (const delta of new Uint32Array(seq)) {
            cell+=delta;
            const col=cell%3600,row=Math.floor(cell/3600);
            hist[Math.floor(row/40)*90+Math.floor(col/40)]++;
            px[cell]=0xff595300;
            if(col>0)px[cell-1]=0xff595300;
            if(col<3599)px[cell+1]=0xff595300;
            if(row>0)px[cell-3600]=0xff595300;
            if(row<1799)px[cell+3600]=0xff595300;
          }
        }
        const idx=hist.indexOf(Math.max(...hist));
        where=[(idx%90)*4-178,88-Math.floor(idx/90)*4,8];
        g.putImageData(field,0,0); overlay=temp;
        title=selected<0?item.title+' · '+item.items.length+'종':sets[0][0]+' · '+sets[0][5];
        note='약 8km 격자에서 서식 조건에 맞는 지역입니다. 작은 서식지는 식별을 위해 넓혀 표시하며 색의 범위는 개체수를 뜻하지 않습니다.';
        keys=[['서식 적합지','#005359']];
      } else if(ore) {
        if(!ores.length)ores=JSON.parse(new TextDecoder().decode(await unpack(await bytes('sources.bin'))));
        if(seq!==epoch)return;
        if(first)options(detail,ores.map(g=>g.name),ores.findIndex(g=>g.group===group));
        if(target)detail.selectedIndex=Math.max(0,ores.findIndex(g=>g.name===target));
        const r=ores[detail.selectedIndex];
        route=linkTo('/resources/'+r.group,r.name);
        points=r.items;title=r.name+' · '+(points.length/2).toLocaleString('ko')+'곳';
        note='붉은 점은 산지의 대표 위치입니다. 점의 크기는 매장량과 무관합니다.';
        const counts=new Uint16Array(36*18);
        for(let i=0;i<points.length;i+=2)counts[Math.floor((points[i]+180000)/10000)+Math.floor((90000-points[i+1])/10000)*36]++;
        const ix=counts.indexOf(Math.max(...counts));
        where=[(ix%36)*10-175,85-Math.floor(ix/36)*10,7];
      } else if(risk) {
        const layers=await json<Hazard[]>('hazards');
        if(seq!==epoch)return;
        const riskNames=layers.map(a=>a[0]);
        if(first)options(detail,riskNames,0);
        if(target)detail.selectedIndex=Math.max(0,riskNames.indexOf(target));
        title=riskNames[detail.selectedIndex];
        route=linkTo('/climate/hazards',title);
        const [,src,lon,lat]=layers[detail.selectedIndex];
        where=[lon,lat,10];
        final=await image(atlasRoot+src);
        if(seq!==epoch)return;
        note='해당 재해의 상대적 취약성입니다. 서로 다른 재해의 색을 발생 확률로 비교할 수 없습니다.';
        keys=[['낮음','#f1ebd6'],['다소 낮음','#ecd397'],['보통','#e5a564'],['높음','#be5f3c'],['매우 높음','#7b2a34'],['범위 밖','#d5d4cc']];
      } else {
        const spec=layers[kind];title=spec.name+' · '+spec.label;note='';
        keys=spec.key.filter(([n])=>!['수역','Cwc','Ocean 바다','Lake 호수','Dsd','Dwd','Dfd'].some(z=>n.startsWith(z)));
        if(kind==='rivers')note='보라색은 지하 물길이 포함된 구간입니다. 7배부터 볼 수 있습니다.';
        else if(kind!=='relief')note='범례를 선택하면 해당 유형만 붉게 표시됩니다.';
      }
      if(seq!==epoch)return;
      map=final;mask=overlay;active=kind;selection='';focus=where;dots=points;
      canvas.hidden=false;base.hidden=true;indicator.textContent='';
      intro.replaceChildren();const heading=document.createElement('strong');heading.textContent=title;
      detailStatus.textContent='';
      intro.append(heading,document.createTextNode(note),detailStatus);legend(keys,!spread&&!bio&&!ore&&kind!=='relief');
      if(route) {
        read.href=route;
        read.textContent=spread&&mollobolgeu?'아울란의 두 확산 경로 →':'본문 보기 →';
        read.hidden=false;
      }
      resize();if(target){root.scrollIntoView({block:'start'});canvas.focus({preventScroll:true});}
    }catch(e){
      if(seq!==epoch)return;
      indicator.textContent='지도를 불러오지 못했습니다. 본문의 그림을 확인해 주세요.';
      console.error(e);
    }
  }

  const shortcuts=document.querySelectorAll<HTMLAnchorElement>('a[data-mode]');
  layer.onchange=()=>{
    for(const link of shortcuts) {
      if(link.dataset.mode===layer.value)link.setAttribute('aria-current','true');
      else link.removeAttribute('aria-current');
    }
    void refresh('layer');
  };
  for(const link of shortcuts)link.onclick=e=>{
    e.preventDefault();
    layer.value=link.dataset.mode!;
    layer.dispatchEvent(new Event('change'));
  };
  family.onchange=()=>refresh('group');
  era.onchange=people.onchange=()=>refresh();
  detail.onchange=()=>refresh();
  region.onchange=()=>jump(regions[region.selectedIndex]);
  fit.onclick=()=>{
    if (!focus.length) return;
    const index=regions.indexOf(focus);
    region.value=index<0?'':String(index);
    jump(focus);
  };
  el('.zoom-in').onclick=()=>magnify(1.65);el('.zoom-out').onclick=()=>magnify(1/1.65);
  el('.zoom-reset').onclick=()=>{region.selectedIndex=0;jump(regions[0]);};
  const expand=el('.map-expand');
  const toggle=()=>{
    const on=root.classList.toggle('large');
    document.documentElement.classList.toggle('map-open',on);
    expand.textContent=on?'닫기':'크게 보기';expand.setAttribute('aria-pressed',String(on));
    if(on)expand.focus();resize();
  };
  expand.onclick=toggle;
  read.onclick=()=>{if(root.classList.contains('large'))toggle();};
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&root.classList.contains('large')) toggle();
    if(event.key==='Tab'&&root.classList.contains('large')) {
      const nodes=Array.from(root.querySelectorAll<HTMLElement>('select,button,canvas,a[href]')).filter(v=>v.offsetWidth);
      if(!event.shiftKey&&document.activeElement===nodes.at(-1)){event.preventDefault();nodes[0].focus();}
      if(event.shiftKey&&document.activeElement===nodes[0]){event.preventDefault();nodes.at(-1)?.focus();}
    }
  });
  const drag=new Map<number,[number,number]>();
  let tap:[number,number]|undefined;
  const span=()=>{const [a,b]=Array.from(drag.values());return Math.hypot(a[0]-b[0],a[1]-b[1])||1;};
  canvas.onpointerdown=e=>{
    if(e.button!==0)return;
    tap=drag.size?undefined:[e.clientX,e.clientY];
    canvas.setPointerCapture(e.pointerId);drag.set(e.pointerId,[e.clientX,e.clientY]);
  };
  canvas.onpointermove=e=>{
    const last=drag.get(e.pointerId);
    if(!last)return;
    if(tap&&Math.hypot(tap[0]-e.clientX,tap[1]-e.clientY)<5)return;
    tap=undefined;
    const prev=drag.size===2?span():1;
    drag.set(e.pointerId,[e.clientX,e.clientY]);
    if(drag.size===2)magnify(span()/prev);
    else{x-=(e.clientX-last[0])/pixel();y+=(e.clientY-last[1])/pixel();}
    region.value='';render();
  };
  canvas.onpointerup=e=>{
    if(!tap||!drag.has(e.pointerId))return;
    const box=canvas.getBoundingClientRect();
    const lon=x+(e.clientX-box.left-w/2)/pixel(),lat=y-(e.clientY-box.top-h/2)/pixel();
    if(Math.abs(lon)<=180&&Math.abs(lat)<=90) {
      site=[lon,lat];render();
    }
  };
  canvas.onlostpointercapture=e=>{drag.delete(e.pointerId);tap=undefined;};
  canvas.ondblclick=e=>magnify(2,e.offsetX-w/2,e.offsetY-h/2);
  canvas.addEventListener('wheel',e=>{
    if(!root.classList.contains('large')&&!e.ctrlKey&&!e.shiftKey)return;
    e.preventDefault();magnify(e.deltaY<0?1.23:1/1.23,e.offsetX-w/2,e.offsetY-h/2);
  },{passive:false});
  canvas.onkeydown=e=>{
    const dir:Record<string,number[]>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowDown:[0,-1],ArrowUp:[0,1]};
    if(e.key==='+'||e.key==='=')magnify(1.6);
    else if(e.key==='-')magnify(1/1.6);
    else if(dir[e.key]){site=undefined;const [dx,dy]=dir[e.key];x+=dx*60/pixel();y+=dy*60/pixel();region.value='';render();}
    else return;e.preventDefault();
  };
  new ResizeObserver(resize).observe(stage);
  document.fonts.ready.then(render);
  const original=root.dataset.layer!;
  if(original==='rivers') {
    const place=new URLSearchParams(location.search).get('region');
    const index=place==='underground'?12:place==='skiipdaul'?7:0;
    if(index){region.value=String(index);jump(regions[index]);}
  }
  void refresh('layer');
  if(!group&&original!=='hazards')return;
  const attach=(selector:string)=>{
    for(const h of document.querySelectorAll<HTMLElement>('.prose '+selector)) {
      const name=h.innerText.trim();
      const btn=document.createElement('button');
      btn.className='show-on-map';btn.textContent=original==='bio'?'서식 적합지':'지도 확대';
      btn.setAttribute('aria-label',name+' '+btn.textContent);
      btn.onclick=async()=>{
        layer.value=original;
        region.selectedIndex=0;jump(regions[0]);
        await refresh('layer',name);
        if(focus.length){region.value='';jump(focus);}
      };
      h.insertAdjacentElement('afterend',btn);
    }
  };
  if(original==='bio')attach('h3');
  if(original==='ore')attach('h2');
  if(original==='hazards')attach('h3');
}
document.querySelectorAll<HTMLElement>('.atlas').forEach(init);
