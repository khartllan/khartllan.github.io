// Package a same-origin runtime once per build. No third-party requests in the browser.
import { readFile, writeFile, copyFile, readdir, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
const src = 'node_modules/pyodide/';
const out = 'public/observatory/runtime/';
await mkdir(out, {recursive:true});
const {version} = JSON.parse(await readFile(src + 'package.json', 'utf8'));
const {packages} = JSON.parse(await readFile(src + 'pyodide-lock.json', 'utf8'));
const wheel = packages.numpy;
const sha = data => createHash('sha256').update(data).digest('hex');
const target = out + wheel.file_name;
if (sha(await readFile(target).catch(() => '')) !== wheel.sha256) {
  const url = 'https://cdn.jsdelivr.net/pyodide/v' + version + '/full/' + wheel.file_name;
  for (let attempt=1; attempt<=3; attempt++) {
    try {
      const res = await fetch(url, {signal:AbortSignal.timeout(60000)});
      if (!res.ok) throw new Error('NumPy download failed: ' + res.status);
      const bytes = Buffer.from(await res.arrayBuffer());
      if (sha(bytes) !== wheel.sha256) throw new Error('NumPy does not match Pyodide lock');
      await writeFile(target, bytes);
      break;
    } catch(error) {
      if (attempt === 3) throw error;
      await delay(1000 * attempt);
    }
  }
}
for (const name of ['pyodide.js','pyodide.asm.js','pyodide.asm.wasm','python_stdlib.zip','pyodide-lock.json'])
  await copyFile(src + name, out + name);
const sources = {};
const root = 'observatory/khartlan_astro/';
for (const name of (await readdir(root)).sort()) {
  if (name.endsWith('.py')) sources[name] = await readFile(root + name, 'utf8');
}
for (let n=0; n<6; n++) {
  const name = 'assets/ridge' + n + '.json';
  sources['web/' + name] = await readFile('public/observatory/' + name, 'utf8');
}
sources['data/satellite_elements.json'] = await readFile('public/observatory/data/satellite_elements.json', 'utf8');
await writeFile(out + 'modules.json', JSON.stringify(sources));
console.log('Observatory: Pyodide ' + version + ' and NumPy ' + wheel.version + ' ready.');
