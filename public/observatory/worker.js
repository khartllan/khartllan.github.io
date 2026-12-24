// Keep all numerical work off the UI thread. One worker owns one isolated Atlas.
const runtime = new URL('runtime/', self.location.href).href;
const dataRoot = '/home/pyodide/khartlan_astro/data/';
const status = text => postMessage({status:text});
let py, dispatch, install, catalog, haveStars = false;
async function get(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error('자료를 내려받지 못했습니다. (' + res.status + ')');
  return res;
}
async function file(name) {
  const bytes = new Uint8Array(await (await get('data/' + name)).arrayBuffer());
  py.FS.writeFile(dataRoot + name, bytes);
}
async function boot() {
  status('천문 계산 프로그램을 불러오고 있습니다.');
  importScripts(runtime + 'pyodide.js');
  const [engine, sources] = await Promise.all([
    loadPyodide({indexURL:runtime}),
    get(runtime + 'modules.json').then(r => r.json())
  ]);
  py = engine;
  for (const [name, text] of Object.entries(sources)) {
    const path = '/home/pyodide/khartlan_astro/' + name;
    py.FS.mkdirTree(path.substring(0, path.lastIndexOf('/')));
    py.FS.writeFile(path, text);
  }
  status('궤도표와 관측지 자료를 준비하고 있습니다.');
  await Promise.all([py.loadPackage('numpy'), file('nodes.npz')]);
  py.runPython('from khartlan_astro.browser import dispatch, elements, observatory');
  dispatch = py.globals.get('dispatch');
  install = py.runPython('elements.install');
  catalog = py.runPython('observatory.catalog');
  status('관측 시각과 위치를 계산하고 있습니다.');
}
async function fill(blocks) {
  const queue = [...blocks];
  await Promise.all(Array.from({length:Math.min(4, queue.length)}, async () => {
    while (queue.length) {
      const block = queue.shift();
      const name = 'orbit-' + block + '.npz';
      await file(name);
      try { install(block); } finally { py.FS.unlink(dataRoot + name); }
    }
  }));
}
async function handle({id,name,params}) {
  if (!haveStars && (name === 'catalog' || (name === 'sky' && params.stars) ||
      (name === 'trends' && params.topic === 'star'))) {
    await file('star_catalog.npz');
    haveStars = true;
  }
  if (name === 'catalog') {
    const bytes = catalog();
    try {
      const value = bytes.toJs().slice().buffer;
      postMessage({id,value}, [value]);
    } finally { bytes.destroy(); }
    return;
  }
  const raw = JSON.stringify(params);
  for (;;) {
    const result = JSON.parse(dispatch(name, raw));
    if (result.blocks) {
      await fill(result.blocks);
    } else {
      if (result.error != null) throw new Error(result.error);
      postMessage({id,value:result.value});
      return;
    }
  }
}
let ready, queue = Promise.resolve();
const cancelled = new Set();
const queued = new Set();
self.onmessage = ({data}) => {
  if (data.cancel) {
    if (queued.has(data.cancel)) cancelled.add(data.cancel);
    return;
  }
  queued.add(data.id);
  queue = queue.then(async () => {
    try {
      if (!ready) ready = boot();
      await ready;
      if (!cancelled.has(data.id)) await handle(data);
    } catch(e) {
      console.error(e);
      const message = /[가-힣]/.test(e.message) ? e.message : '계산 조건과 조회 범위를 확인해 주세요.';
      postMessage({id:data.id,error:message});
    } finally {
      queued.delete(data.id);
      cancelled.delete(data.id);
    }
  });
};
