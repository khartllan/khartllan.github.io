import fragment from './sphere.frag?raw';
import { drawSky } from './starfield';

const maps = [
  { id:'relief', label:'지형도', unit:'해발고도 · m', min:'0', max:'6,000 이상' },
  { id:'bio', label:'생물 분포도', unit:'육지 서식 적합 종 수 · 약 8km 격자', min:'1종', max:'32종 이상' },
  { id:'temperature', label:'기온 분포도', unit:'평균 기온 · °C', min:'−20 미만', max:'25 이상' },
];
const cycle = 48;
const tau = 2*Math.PI;
const files = ['planet','mask','clouds','inner','outer','relief','richness','temperature'];
const vertex = `#version 300 es
out vec2 local;
uniform vec4 rect;
uniform float extent;
void main() {
  vec2 corner=2.*vec2(gl_VertexID & 1,gl_VertexID >> 1)-1.;
  local=corner*extent;
  gl_Position=vec4(rect.xy+local*rect.zw,0.,1.);
}`;

async function loadImage(file:string) {
  const img = new Image();
  const atlas=file==='temperature';
  img.src=(file==='relief'?'/canon-assets/v2.4.0/':atlas?'/canon-assets/v2.1.0/':'/orbit/')+file+'.webp';
  await img.decode();
  return img;
}
function scene(gl: WebGL2RenderingContext, images: HTMLImageElement[]) {
  const program=gl.createProgram()!;
  function compile(kind:number, source:string) {
    const shader=gl.createShader(kind)!;
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader)||'shader');
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  }
  compile(gl.VERTEX_SHADER,vertex);
  compile(gl.FRAGMENT_SHADER,fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program)||'program');
  gl.useProgram(program);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  const loc=(name:string)=>gl.getUniformLocation(program,name);
  const rect=loc('rect'), scale=loc('extent'), radius=loc('radius'), body=loc('body'), spin=loc('spin');
  const drift=loc('hazeOffset'), transition=loc('transition'), surface=loc('surface'), incoming=loc('incoming');
  const deviceLimit=gl.getParameter(gl.MAX_TEXTURE_SIZE);
  // Preserve the original on high-density displays. Limit VRAM for small screens.
  const maxWidth=Math.min(deviceLimit,innerWidth<=760?2048:4096);
  images.forEach((img,i)=>{
    gl.activeTexture(gl.TEXTURE0+i);
    const texture=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    const width=Math.min(maxWidth,i>=5?1536:4096);
    let source: TexImageSource=img;
    if(img.width>width) {
      const down=document.createElement('canvas');
      down.width=width; down.height=width/2;
      down.getContext('2d')!.drawImage(img,0,0,down.width,down.height);
      source=down;
    }
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
    gl.generateMipmap(gl.TEXTURE_2D);
  });
  gl.uniform1i(loc('water'),1);
  gl.uniform1i(loc('vapor'),2);
  return (layout:Layout,t:number,from:number,to:number,mix:number)=>{
    const {width:w,height:h,ratio,box,large,mini}=layout;
    gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0,0,0,0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0,Math.round((h-box.height)*ratio),Math.round(box.width*ratio),Math.round(box.height*ratio));
    const angle=t*tau/cycle+1.48;
    gl.uniform1f(drift,t*.00084);
    gl.uniform1f(transition,mix);
    gl.uniform1i(incoming,5+to);
    function draw(x:number,y:number,r:number,kind:number,tex:number,rot:number){
      gl.uniform4f(rect,2*x/w-1,1-2*y/h,2*r/w,2*r/h);
      gl.uniform1f(scale,kind===0?1.5:1.04);
      gl.uniform1f(radius,r*ratio);
      gl.uniform1f(body,kind);
      gl.uniform1f(spin,rot);
      gl.uniform1i(surface,tex);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    }
    // A tilted camera, two prograde orbits. Stage distances, radii and times are compressed.
    const bodies=[[0,large.x,large.y,large.r,0,0,angle]];
    function satellite(tex:number,omega:number,phase:number,a:number,tilt:number,size:number) {
      const theta=phase+tau*t/omega;
      const x=a*Math.sin(theta), y=-a*Math.cos(theta)*Math.sin(tilt), z=a*Math.cos(theta)*Math.cos(tilt);
      const perspective=1/(1-z/15);
      const X=(.996802*x-.079915*y)*large.r*perspective;
      const Y=(.079915*x+.996802*y)*large.r*perspective;
      bodies.push([z,large.x+X,large.y-Y,large.r*size*perspective,1,tex,theta]);
    }
    satellite(3,21,2.22,1.64,.232,.098);
    const outer=Math.max(2.18,(box.width-large.x)/large.r+.31);
    const offset=Math.min(1.55,(large.x/large.r-.41)*.87);
    satellite(4,59,-Math.asin(offset/outer),outer,.31/outer,.229);
    bodies.sort((a,b)=>a[0]-b[0]);
    for(const [,x,y,r,kind,tex,rot] of bodies) draw(x,y,r,kind,tex,rot);
    gl.disable(gl.SCISSOR_TEST);
    draw(mini.x,mini.y,mini.r,2,5+from,angle);
  };
}
type Disc = {x:number; y:number; r:number};
type Layout = {width:number; height:number; ratio:number; box:DOMRect; large:Disc; mini:Disc};

export function startOrbit(root:HTMLElement) {
  const el=<T extends HTMLElement=HTMLElement>(selector:string)=>root.querySelector<T>(selector)!;
  const canvas=el<HTMLCanvasElement>('.orbit-render');
  const sky=el<HTMLCanvasElement>('.starfield');
  const toggle=el<HTMLButtonElement>('.orbit-toggle');
  const controls=[...root.querySelectorAll<HTMLButtonElement>('.orbit-mode')];
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:false,powerPreference:'low-power'});
  if(!gl)return;
  let render:ReturnType<typeof scene>|undefined;
  let layout:Layout;
  let clock=0,last=0,raf=0,active=true,playing=!reduced.matches;
  let selected=0,prior=0,switchedAt=-5,next=cycle/3;
  function resize() {
    const outer=root.getBoundingClientRect();
    const width=outer.width,height=outer.height;
    const ratio=Math.min(devicePixelRatio||1,1.8,Math.sqrt(2150000/(width*height)));
    const disc=(target:string)=>{
      const b=el(target).getBoundingClientRect();
      return {x:b.left-outer.left+b.width/2,y:b.top-outer.top+b.height/2,r:Math.min(b.width,b.height)/2};
    };
    canvas.width=Math.round(width*ratio);
    canvas.height=Math.round(height*ratio);
    layout={width,height,ratio,box:el('.orbit-scene').getBoundingClientRect(),large:disc('.orbit-body'),mini:disc('.orbit-disc')};
    drawSky(sky,ratio);
    paint();
  }
  function paint() {
    const x=Math.min(1,(clock-switchedAt)/1.2);
    render?.(layout,clock,prior,selected,x*x*(3-2*x));
  }
  function choose(i:number,manual=false) {
    prior=selected; selected=i;
    switchedAt=manual?clock-2:clock;
    next=clock+cycle/3;
    const m=maps[i];
    root.dataset.mode=m.id;
    el('.orbit-label').textContent=m.label;
    el('.orbit-number').textContent='0'+(i+1)+' / 03';
    el('.orbit-measure').textContent=m.unit;
    el('.orbit-limits span').textContent=m.min;
    el('.orbit-limits span:last-child').textContent=m.max;
    controls.forEach((c,n)=>c.setAttribute('aria-pressed',String(i===n)));
    if(manual)paint();
  }
  function frame(stamp:number) {
    if(!playing||!active||!render)return;
    raf=requestAnimationFrame(frame);
    if(last&&stamp-last<1000/32)return;
    if(last)clock+=Math.min(.25,(stamp-last)*.001);
    last=stamp;
    if(clock>=next)choose((selected+1)%maps.length);
    paint();
  }
  function schedule(){
    cancelAnimationFrame(raf);
    last=0;
    if(active&&playing&&render)raf=requestAnimationFrame(frame);
  }
  function update() {
    if(!render)return;
    root.dataset.state=playing?'playing':'paused';
    toggle.title=playing?'자전과 공전 일시 정지':'자전과 공전 재생';
    toggle.setAttribute('aria-label',toggle.title);
    if(!playing) { switchedAt=clock-2; paint(); }
    schedule();
  }
  toggle.onclick=()=>{playing=!playing;update();};
  reduced.onchange=e=>{playing=!e.matches;update();};
  controls.forEach((btn,i)=>btn.onclick=()=>choose(i,true));
  el('.orbit-open').onclick=()=>{
    const layer=document.querySelector<HTMLSelectElement>('#atlas .map-layer');
    if(layer&&layer.value!==maps[selected].id) {
      layer.value=maps[selected].id;
      layer.dispatchEvent(new Event('change'));
    }
  };
  let inView=true;
  const visibility=()=>{active=inView&&!document.hidden;schedule();};
  new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;visibility();}).observe(root);
  document.addEventListener('visibilitychange',visibility);
  const observer=new ResizeObserver(resize);
  canvas.addEventListener('webglcontextlost',e=>{
    e.preventDefault();render=undefined;root.dataset.state='static';schedule();observer.disconnect();
  });
  function boot(){
    Promise.all(files.map(loadImage)).then(images=>{
      if(!gl || gl.isContextLost())return;
      render=scene(gl,images);
      resize();update();observer.observe(root);
    }).catch(error=>{
      root.dataset.state='static';
      console.warn('행성 정지 화면을 표시합니다.',error);
    });
  }
  canvas.addEventListener('webglcontextrestored',boot);
  boot();
}
