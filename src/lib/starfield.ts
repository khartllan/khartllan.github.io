// A fixed sky in camera space. The stars are scenery, not a star catalogue.
export function drawSky(canvas: HTMLCanvasElement, pixelRatio: number) {
  const w=canvas.clientWidth, h=canvas.clientHeight;
  if (!w || !h) return;
  canvas.width=Math.round(w*pixelRatio);
  canvas.height=Math.round(h*pixelRatio);
  const g=canvas.getContext('2d')!;
  g.scale(pixelRatio,pixelRatio);
  let seed=40111;
  function rand() {
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    return seed/4294967296;
  }
  const glow=(x:number,y:number,r:number,stops:[number,string][])=>{
    const gradient=g.createRadialGradient(x,y,0,x,y,r);
    for(const [p,c] of stops)gradient.addColorStop(p,c);
    g.fillStyle=gradient;
    g.fillRect(x-r,y-r,r*2,r*2);
  };
  g.fillStyle='#030711';
  g.fillRect(0,0,w,h);
  glow(w*.7,h*.38,w*.68,[[0,'#162a40'],[.42,'#081626'],[1,'#04091600']]);
  g.globalCompositeOperation='lighter';
  // A low-contrast, inclined dust band behind the planet.
  for(let i=0;i<95;i++) {
    const x=rand()*w;
    const y=h*(.74-.58*x/w+.18*(rand()+rand()+rand()-1.5));
    const r=h*(.025+.21*rand());
    glow(x,y,r,[[0,i%4===0?'#211a1e24':'#10253d14'],[1,'#00000000']]);
  }
  for(let i=0;i<w*h/260;i++){
    const x=rand()*w,y=rand()*h;
    const q=rand()**6;
    const r=.29+q*.76;
    if(q>.82)glow(x,y,3+q*4,[[0,'#b3d7ff64'],[.32,'#80baff12'],[1,'#739dcc00']]);
    g.globalAlpha=.19+rand()*.46+.26*q;
    g.fillStyle=i%8===2?'#ffd7be':i%3===0?'#9fd0ff':'#eff7ff';
    g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill();
  }
  g.globalAlpha=1;
  const x=w*.073, y=h*.121, r=Math.min(h*.062,w*.055);
  glow(x,y,h*.77,[[0,'#ffdaa3cd'],[.15,'#ffce9770'],[.4,'#ffac5f23'],[.7,'#fd87460b'],[1,'#88402100']]);
  for(let i=0;i<360;i++){
    g.save();g.translate(x,y);g.rotate(rand()*Math.PI*2);
    g.scale(1,.004+.02*rand());g.globalAlpha=rand()*.07;
    const ray=r*(1.3+rand()**5*6.3);
    glow(0,0,ray,[[0,'#fff8d8'],[.25,'#ffdb98a0'],[1,'#ffd08100']]);g.restore();
  }
  g.save();g.translate(x,y);g.scale(1,.014);
  glow(0,0,w*.52,[[0,'#ffe2bbbe'],[.48,'#ffe5cb1d'],[1,'#ffdec300']]);g.restore();
  glow(x,y,r*3.6,[[0,'#fffcec'],[.25,'#ffde94cc'],[.29,'#ffc378a3'],[.57,'#ff903c2a'],[1,'#ff812100']]);
  glow(x,y,r*1.17,[[0,'#ffffff'],[.845,'#fff5c0'],[.86,'#ffb543b0'],[1,'#e88e2700']]);
  g.globalCompositeOperation='source-over';
  const fade=g.createLinearGradient(0,h*.57,0,h);
  fade.addColorStop(0,'#01081400');fade.addColorStop(1,'#010610c7');
  g.fillStyle=fade;g.fillRect(0,h*.57,w,h*.43);
}
