import {axis,turn,rad,coord,dot,orientation,clamp,wrap,angle,fit,skyline,starTable,starVector,paintStar,glow,disc,canvasControls,direction,degrees,download,constellations} from './celestial.js';

function camera(alt,az,fov,width,height,offset){
  const front=axis(alt,az),right=axis(0,az+90),up=axis(alt+90,az);
  const x0=(width-offset)*.5,y0=height*.5;
  const f=Math.min(x0/Math.tan(fov*.5*rad), y0/Math.tan(fov*.32*rad));
  function project(v){
    const z=dot(front,v);if(z<.05)return null;
    return [x0+f*dot(right,v)/z,y0-f*dot(up,v)/z,z];
  }
  function ray(x,y){
    const v=front.map((a,i)=>a+(x-x0)*right[i]/f-(y-y0)*up[i]/f);
    const m=Math.hypot(...v);return v.map(x=>x/m);
  }
  const local=(alt,az)=>project(axis(alt,az));
  return {project,local,ray,front,right,up,x0,y0,f};
}

// A low-resolution scattering backdrop is blended under the actual stellar catalogue.
function atmosphere(ctx,w,h,cam,sun,pole,surface,dark){
  const day=dark?0:clamp((sun.alt_deg+13)/18),dusk=dark?0:clamp(1-Math.abs(sun.alt_deg+5)/17);
  const sunV=axis(sun.alt_deg,sun.az_deg??0);
  const width=Math.ceil(w/4),height=Math.ceil(h/4);
  if(surface.width!==width||surface.height!==height){surface.width=width;surface.height=height}
  const layer=surface.getContext('2d'),image=layer.createImageData(width,height),arr=image.data;
  const {front,right,up,x0,y0,f}=cam;
  for(let j=0,i=0;j<height;j++)for(let k=0;k<width;k++,i+=4){
    const a=(k*4-x0)/f,b=(y0-j*4)/f,r=1/Math.sqrt(1+a*a+b*b);
    const x=(front[0]+a*right[0]+b*up[0])*r,y=(front[1]+a*right[1]+b*up[1])*r,z=(front[2]+a*right[2]+b*up[2])*r;
    const air=Math.exp(-Math.max(0,z)*4.8),scatter=clamp(.5+.5*(x*sunV[0]+y*sunV[1]+z*sunV[2]));
    const flare=scatter**20,twilight=dusk*air*(.35+scatter*.8+flare*.6);
    const plane=Math.abs(x*pole[0]+y*pole[1]+z*pole[2]);
    const cloud=Math.exp(-45*plane*plane)*(1-day)*(.65+.23*Math.sin(30*x+37*y+z*15)+.07*Math.sin(125*x+44*y));
    arr[i]=4+air*26+day*(26+air*100+flare*52)+twilight*128+cloud*16;
    arr[i+1]=10+air*38+day*(83+air*61+flare*44)+twilight*56+cloud*20;
    arr[i+2]=23+air*56+day*(138+air*17+flare*34)+twilight*47+cloud*30;arr[i+3]=255;
  }
  layer.putImageData(image,0,0);ctx.drawImage(surface,0,0,w,h);
  return day;
}
function path(ctx,points,stroke,width=1,dash=[]){
  ctx.beginPath();let prev;
  for(const p of points){
    if(p){if(!prev||Math.abs(p[0]-prev[0])>2000)ctx.moveTo(p[0],p[1]);else ctx.lineTo(p[0],p[1])}
    prev=p;
  }
  ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.setLineDash(dash);ctx.stroke();ctx.setLineDash([]);
}
function ground(ctx,w,h,cam,state,day,az){
  const {ray,local}=cam;
  const edge=[];
  const profile=state.silhouette;
  const floor=profile?Math.sin(Math.min(...profile)*rad):0;
  const ceiling=profile?Math.sin(Math.max(...profile)*rad):0;
  // Project the measured ridgeline in both directions and clip to the camera.
  for(let x=0;x<=w+2;x+=2){
    const a=ray(x,0)[2],b=ray(x,h)[2];
    if(a<floor){edge.push([x,-2]);continue}
    if(b>ceiling){edge.push([x,h+2]);continue}
    let low=-3,high=h+3;
    for(let i=0;i<12;i++){
      const m=(low+high)*.5, [alt,br]=coord(ray(x,m));
      if(alt>skyline(state.silhouette||state.horizon,br))low=m;else high=m;
    }
    edge.push([x,low]);
  }
  const skyColor=day>.45?'#758894':'#485978';
  const y=Math.min(...edge.map(p=>p[1]));
  const g=ctx.createLinearGradient(0,y,0,Math.max(y+1,h));
  g.addColorStop(0,day>.45?'#354964':'#111e32');g.addColorStop(.42,day>.45?'#233747':'#08111e');g.addColorStop(1,'#050b13');
  path(ctx,edge,skyColor,1.4);
  ctx.lineTo(w,h);ctx.lineTo(0,h);ctx.closePath();ctx.fillStyle=g;ctx.fill();
  ctx.save();ctx.clip();
  for(let i=0;i<edge.length-2;i++){
    const [x,y]=edge[i],fall=clamp((edge[i+2][1]-y)*.5,-1,1);
    ctx.fillStyle='rgba(143,174,202,'+(.06+fall*.05)+')';ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+2,edge[i+1][1]);ctx.lineTo(x+3+fall*5,y+2+Math.abs(fall)*13);ctx.fill();
  }
  ctx.restore();
  if(Math.max(...edge.map(p=>p[1]))<15||Math.min(...edge.map(p=>p[1]))>h-15)return;
  ctx.font='12px system-ui';ctx.textAlign='center';
  for(let b=0;b<360;b+=5){
    const p=local(0,b);
    if(!p||p[0]<20||p[0]>w-20||p[1]<40||p[1]>h-20)continue;
    const major=b%45===0;
    ctx.fillStyle=major?'#f6d6a1':'#a2b7cf';ctx.fillRect(p[0],p[1]+6,1,major?9:4);
    if(major||b%15===0&&cam.f>260)ctx.fillText(major?direction(b)+' '+b+'°':b+'°',p[0],p[1]+28);
  }
}
function graticule(ctx,cam,mode,basis){
  const project=(a,b)=>{
    const v=axis(a,b);
    return cam.project(mode==='local'?v:basis.map(q=>dot(q,v)));
  };
  for(let i=-75;i<=75;i+=15)path(ctx,Array.from({length:361},(_,j)=>project(i,j)),i===0?'#d6b57db0':'#c0ddff36',.8);
  for(let i=0;i<360;i+=15)path(ctx,Array.from({length:181},(_,j)=>project(j-90,i)),'#c0ddff36',.8);
}
function pointLabel(ctx,x,y,name,tone){
  ctx.font='500 13px "Noto Sans CJK KR",sans-serif';ctx.textAlign='center';
  ctx.shadowColor='#000';ctx.shadowBlur=5;ctx.fillStyle=tone;ctx.fillText(name,x,y);ctx.shadowBlur=0;
}
export function mount(root,app){
  const {state:s,config,icon}=app;
  const settings=app.load('sky.prefs',{});
  let az=settings.az??321,alt=settings.alt??14,fov=settings.fov??69,scale=settings.scale??4;
  let mode=settings.mode||'off',names=settings.names??true,clear=settings.clear??false,lines=settings.lines??true;
  let chosen='Arshalrik',tracking=false,selectedStar=null,visible=[],raf=0,destroyed=false,table,cam,lastInfo=0;
  if(s.focus){chosen=s.focus;tracking=true;scale=1;fov=8;s.focus=null}
  const surface=document.createElement('canvas');
  root.innerHTML=`<canvas class="sky-canvas" tabindex="0" aria-label="관측지의 하늘. 방향키로 이동하고 더하기와 빼기로 확대합니다."></canvas>
  <div class="sky-heading"><span class="sky-kicker">${icon('sky',17)} 지상 관측</span><h1></h1><p></p></div>
  <div class="sky-top">
    <select aria-label="관측 시각 조건" data-key="vision">${Object.keys(config.limits).map(n=>`<option>${n}</option>`).join('')}</select>
    <button data-action="layers" class="icon-btn" title="표시 설정">${icon('settings')}</button>
    <button data-action="photo" class="icon-btn" title="관측 사진 저장">${icon('download')}</button>
    <button data-action="hide" class="icon-btn" title="관측 정보 접기">${icon('eye')}</button>
  </div>
  <div class="sky-tools glass stack" hidden>
    <label>좌표선<select data-key="grid"><option value="off">끄기</option><option value="local">지평좌표</option><option value="equatorial">적도좌표</option></select></label>
    <label>달과 하간 크기<select data-key="scale"><option value="1">실제 크기</option><option value="2">2배</option><option value="4">4배</option><option value="8">8배</option></select></label>
    <label><input type="checkbox" data-key="names"> 천체 이름</label>
    <label><input type="checkbox" data-key="lines"> 저장한 별자리</label>
    <label><input type="checkbox" data-key="clear"> 대기 색상 끄기</label>
    <button data-action="chart">${icon('chart')}성도 제작</button>
  </div>
  <aside class="sky-panel glass">
    <div class="sky-rail-h"><strong>두 달의 위상</strong><button class="ghost icon-btn" title="천체 정보 접기" data-action="hide">${icon('close',15)}</button></div>
    <div class="sky-moons"></div>
    <div class="sky-inspect"><div class="sky-rail-h"><select data-key="object" aria-label="관측할 천체">${Object.keys(config.names).filter(n=>n!=='Khartlan').map(n=>`<option value="${n}">${app.label(n)}</option>`).join('')}<option value="star" disabled hidden>선택한 별</option></select>
    <button class="icon-btn ghost" data-action="follow" title="중심에 고정하고 추적">${icon('pin',17)}</button></div>
    <div class="sky-readout"></div></div>
    <button data-action="events" class="ghost">천문 사건 찾기 ${icon('arrow',16)}</button>
  </aside>
  <div class="sky-compass glass"><b></b><span></span></div>
  <div class="sky-controls glass"><button data-action="minus" class="icon-btn ghost" title="축소">${icon('minus')}</button><span></span><button data-action="plus" class="icon-btn ghost" title="확대">${icon('plus')}</button><button data-action="reset" class="icon-btn ghost" title="처음 시야">${icon('reset',16)}</button></div>
  <div class="sky-credit"></div>`;
  const q=x=>root.querySelector(x),field=x=>q('[data-key='+x+']');
  const canvas=q('canvas'),panel=q('aside'),tools=q('.sky-tools');
  panel.hidden=root.clientWidth<760;field('vision').value=s.vision;field('object').value=chosen;
  q('.sky-moons').innerHTML=['Arshalrik','Nussalente'].map(n=>`<button class="moon-row ghost" data-target="${n}"><canvas width="112" height="112"></canvas><span><b>${app.label(n)}</b><small></small></span><strong></strong></button>`).join('');
  field('grid').value=mode;field('scale').value=scale;
  for(const [k,v] of Object.entries({names,clear,lines}))field(k).checked=v;
  function remember(){app.save('sky.prefs',{az,alt,fov,mode,scale,names,clear,lines})}
  function position(){tracking=false;az=wrap(az);alt=clamp(alt,-88,89);fov=clamp(fov,.6,135);remember();draw()}
  function choose(name,follow=true){chosen=name;tracking=follow;field('object').value=chosen;lastInfo=0;draw()}
  function zoom(f){fov=clamp(fov*f,.6,135);remember();draw()}
  canvasControls(canvas,(dx,dy)=>{if(cam){az-=dx/cam.f/rad/Math.max(.18,Math.cos(alt*rad));alt+=dy/cam.f/rad;position()}},zoom,(x,y)=>{
    tools.hidden=true;
    const item=visible.map(q=>[q,Math.hypot(q.x-x,q.y-y)-q.r]).filter(a=>a[1]<10).sort((a,b)=>a[1]-b[1])[0]?.[0];
    if(item){selectedStar=item.id;panel.hidden=false;choose(item.name,false)}
  });
  canvas.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','=','-'].includes(e.key))return;
    e.preventDefault();
    az+=({'ArrowRight':1,'ArrowLeft':-1}[e.key]||0)*fov/12;
    alt+=({'ArrowUp':1,'ArrowDown':-1}[e.key]||0)*fov/12;
    if(['+','='].includes(e.key))zoom(.8);if(e.key==='-')zoom(1.25);position();
  };
  root.onclick=e=>{
    const btn=e.target.closest('button');if(!btn)return;
    if(btn.dataset.target){choose(btn.dataset.target);return}
    switch(btn.dataset.action){
      case 'follow':tracking=!tracking;draw();break;
      case 'hide':panel.hidden=!panel.hidden;tools.hidden=true;draw();break;
      case 'minus':zoom(1.28);break;
      case 'plus':zoom(.78);break;
      case 'reset':az=321;alt=14;fov=69;position();break;
      case 'layers':tools.hidden=!tools.hidden;break;
      case 'chart':app.go('chart');break;
      case 'events':app.go('events');break;
      case 'photo':canvas.toBlob(b=>download(b,'khartlan-sky.png'));break;
    }
  };
  root.onchange=e=>{
    const v=e.target.value;
    switch(e.target.dataset.key){
      case 'vision':app.setVision(v);break;
      case 'object':choose(v);return;
      case 'grid':mode=v;break;
      case 'scale':scale=Number(v);break;
      case 'clear':clear=e.target.checked;break;
      case 'names':names=e.target.checked;break;
      case 'lines':lines=e.target.checked;break;
    }
    remember();draw();
  };
  function showInfo(sky,object,now){
    const msg={day:'낮',civil:'시민박명',nautical:'항해박명',astronomical:'천문박명',night:'밤'};
    q('h1').textContent=s.siteName;
    q('.sky-heading p').textContent=`${msg[sky.hagan.twilight]}  ·  ${Math.abs(s.lat).toFixed(2)}°${s.lat<0?'S':'N'}  ${Math.abs(s.lon).toFixed(2)}°${s.lon<0?'W':'E'}  ·  ${s.height_m.toLocaleString()} m`;
    q('.sky-credit').textContent=(scale===1?'실제 시직경':'달 · 하간 '+scale+'배')+'   /   '+(s.terrain==='flat'?'평탄한 지평선':'500m 지형');
    const pin=q('[data-action=follow]');pin.setAttribute('aria-pressed',String(tracking));
    q('.sky-compass b').textContent=direction(az)+' '+degrees(az);q('.sky-compass span').textContent='고도 '+degrees(alt);
    q('.sky-controls span').textContent=degrees(fov);
    if(panel.hidden||!object||s.playing&&now-lastInfo<120)return;
    lastInfo=now;
    for(const b of sky.satellites){
      const row=q('[data-target='+b.name+']'),ctx=row.querySelector('canvas').getContext('2d');
      ctx.clearRect(0,0,112,112);disc(ctx,56,56,48,b);
      row.querySelector('small').textContent=(b.in_shadow?'본영 안':b.waxing?'차는 달':'기우는 달')+' · '+degrees(b.alt_deg);
      row.querySelector('strong').textContent=Math.round(b.illuminated_fraction*100)+'%';
    }
    const data=[['고도',degrees(object.alt_deg)],['방위각',degrees(object.az_deg)],['적경',degrees(object.ra_deg)],['적위',degrees(object.dec_deg)]];
    if(selectedStar!=null&&chosen==='star'){
      field('object').lastElementChild.textContent='별 #'+selectedStar;
      data.push(['겉보기 등급',object.mag.toFixed(2)]);
    }else data.push(['거리',object.distance_m<1e9?Math.round(object.distance_m/1e3).toLocaleString()+' km':object.distance_au.toFixed(3)+' AU'],['시직경',object.angular_diameter_deg<.01?(object.angular_diameter_deg*3600).toFixed(1)+'″':object.angular_diameter_deg.toFixed(3)+'°']);
    q('.sky-readout').innerHTML=data.map(([k,v])=>`<div><span>${k}</span><b>${v}</b></div>`).join('')+`<p>${object.above_horizon?'지평선 위':'지평선 아래'}${object.sun_overlap?' · 일식 중':''}${object.mutual_occ?' · 상호엄폐':''}</p>`;
  }
  function draw(){
    if(!raf&&!destroyed)raf=requestAnimationFrame(render);
  }
  function render(now){
    raf=0;
    const frame=s.frame;
    if(!frame||destroyed)return;
    const {sky,t_s:t}=frame,{ctx,w,h}=fit(canvas);
    if(!w||!h)return;
    const basis=orientation(s,config,t),horizontal=v=>basis.map(q=>dot(q,v));
    const objects=[...sky.planets,...sky.comets,sky.hagan,...sky.satellites].sort((a,b)=>b.distance_m-a.distance_m);
    let object=objects.find(x=>x.name===chosen);
    if(chosen==='star'&&table){
      const v=starVector(table.table,selectedStar,t),[dec,ra]=coord(v),[a,b]=coord(horizontal(v));
      object={alt_deg:a,az_deg:b,ra_deg:ra,dec_deg:dec,mag:table.table[selectedStar*8+6],above_horizon:a>skyline(s.horizon,b)};
    }
    if(tracking&&object){az=object.az_deg??az;alt=object.alt_deg}
    cam=camera(alt,az,fov,w,h,!panel.hidden&&w>750?290:0);
    const day=atmosphere(ctx,w,h,cam,sky.hagan,horizontal(config.galactic_pole),surface,clear);
    if(mode!=='off')graticule(ctx,cam,mode,basis);
    visible=[];
    if(table&&day<.97){
      const {table:buf,colors}=table;
      const threshold=config.limits[s.vision],zero=7.6;
      for(let i=0,id=0;i<buf.length;i+=8,id++){
        const mag=buf[i+6];if(mag>threshold)continue;
        const v=horizontal(starVector(buf,id,t)),p=cam.project(v);
        if(!p||p[0]<0||p[1]<0||p[0]>w||p[1]>h)continue;
        const [x,y]=p;
        const intensity=clamp(.38+(zero-mag)*.146)*clamp(1-day*1.55);
        if(intensity<=.015)continue;
        const r=clamp(.47+(zero-mag)**1.48*.145,.48,4.2);
        paintStar(ctx,x,y,r,colors[id],intensity);
        if(v[2]>Math.sin(skyline(s.silhouette,coord(v)[1])*rad))visible.push({x,y,r,id,name:'star'});
      }
      ctx.globalAlpha=1;
      if(lines)for(const shape of constellations(app)){
        const pts=shape.ids.map(i=>buf[i*8+6]<=threshold?cam.project(horizontal(starVector(buf,i,t))):null);
        path(ctx,pts,'#74d1c6b8',1.1);
        if(pts[0])pointLabel(ctx,pts[0][0],pts[0][1]-11,shape.name,'#97e6dc');
      }
    }
    const labels=[];
    for(const b of objects){
      const p=cam.local(b.alt_deg,b.az_deg??0);if(!p)continue;
      const [x,y,z]=p,isSun=b.name==='Hagan',moon=Object.hasOwn(b,'bright_limb_deg');
      const r=Math.max(moon||isSun?1:2.1,cam.f*Math.tan(b.angular_diameter_deg*.5*rad)*(moon||isSun?scale:1)/z);
      if(x<-r-40||x>w+r+40||y<-r-40||y>h+r+40)continue;
      if(isSun||moon){
        if(isSun||b.illuminated_fraction>.01){
          ctx.save();
          if(moon)ctx.globalAlpha=Math.sqrt(b.illuminated_fraction);
          glow(ctx,x,y,r*(isSun?9:3.7),b.in_shadow?'#9b5244':b.color);
          ctx.restore();
        }
        const north=cam.local(b.alt_deg+.01,b.az_deg??0),twist=north?Math.atan2(north[0]-x,y-north[1]):0;
        disc(ctx,x,y,r,{...b,bright_limb_deg:(b.bright_limb_deg??0)+twist/rad});
      }else{paintStar(ctx,x,y,r,b.color,.95);ctx.globalAlpha=1}
      if(names)labels.push([x,y+r+19,app.label(b.name),moon||isSun?'#f7e4c1':'#ccd9ed']);
      if(b.above_horizon)visible.push({x,y,r,name:b.name});
    }
    if(tracking&&object){
      ctx.beginPath();ctx.arc(cam.x0,cam.y0,Math.max(14,(visible.find(v=>v.name===chosen)?.r||0)+7),0,turn);ctx.strokeStyle='#e2ca8a99';ctx.stroke();
    }
    for(const l of labels)pointLabel(ctx,...l);
    ground(ctx,w,h,cam,s,day,az);
    showInfo(sky,object,now);
  }
  let wide=root.clientWidth>=760;
  const resize=new ResizeObserver(()=>{
    if(wide!==(root.clientWidth>=760)){wide=!wide;panel.hidden=!wide}
    draw();
  });resize.observe(root);
  starTable().then(t=>{table=t;draw()}).catch(e=>app.notify(e.message));
  return {update(reason){if(reason==='vision')field('vision').value=s.vision;if(reason!=='time')draw()},destroy(){destroyed=true;resize.disconnect();cancelAnimationFrame(raf)}};
}
