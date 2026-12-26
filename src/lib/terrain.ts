// One common geographic grid for all levels. Only load tiles in the viewport.
export const terrainRoot = '/canon-assets/v2.4.0/';
type Tile = { image: HTMLImageElement; state: 'pending' | 'failed' | 'ready' };
export function terrainTiles(redraw: () => void) {
  const cache = new Map<string, Tile>();
  function get(url: string) {
    let tile = cache.get(url);
    if (tile) cache.delete(url);
    else {
      const image = new Image();
      const entry: Tile = {image, state:'pending'};
      image.src = terrainRoot + url;
      image.decode().then(() => {
        entry.state = 'ready';
      }, () => {
        entry.state = 'failed';
      }).finally(() => { if (cache.has(url)) redraw(); });
      tile = entry;
    }
    cache.set(url, tile);
    return tile;
  }
  return function draw(ctx: CanvasRenderingContext2D, kind: string, zoom: number,
                       left: number, top: number, width: number, w: number, h: number) {
    const river = kind === 'rivers';
    if (!river && kind !== 'relief' && kind !== 'precivil') return 0;
    if (zoom < 2.5) return 0;
    const n = zoom < 7 ? 4 : river ? 16 : 8;
    const step = width / n;
    const visible = [];
    for (let j=Math.max(0, Math.floor(-top/step)); j<Math.min(n/2, (h-top)/step); j++) {
      for (let i=Math.max(0, Math.floor(-left/step)); i<Math.min(n, (w-left)/step); i++) {
        const tile = get([river ? 'rivers' : 'relief', n, i, j].join('-')+'.webp');
        visible.push({tile,i,j});
      }
    }
    while (cache.size > Math.max(10,visible.length)) cache.delete(cache.keys().next().value!);
    // Keep the complete overview until every visible tile can be drawn.
    if (visible.some(({tile}) => tile.state==='failed')) return -1;
    if (visible.some(({tile}) => tile.state==='pending')) return -2;
    const ratio=ctx.getTransform().a;
    const align=(x:number)=>Math.round(x*ratio)/ratio;
    for (const {tile,i,j} of visible) {
      const x=align(left+i*step),y=align(top+j*step);
      ctx.drawImage(tile.image,x,y,align(left+(i+1)*step)-x,align(top+(j+1)*step)-y);
    }
    return n;
  };
}

// The hydrology palette is lossless at every zoom. Highlight after compositing
// visible tiles so that a selection follows the detailed channel geometry.
export function highlightWater(ctx: CanvasRenderingContext2D, color: string) {
  const data=ctx.getImageData(0,0,ctx.canvas.width,ctx.canvas.height);
  const pixels=data.data, target=parseInt(color.slice(1),16);
  for (let i=0;i<pixels.length;i+=4) {
    const col=(pixels[i]<<16)+(pixels[i+1]<<8)+pixels[i+2];
    if(col===target) {pixels[i]=152;pixels[i+1]=29;pixels[i+2]=50;}
    else if(col!==0xbcdde4) {pixels[i]=241;pixels[i+1]=238;pixels[i+2]=224;}
  }
  ctx.putImageData(data,0,0);
}
