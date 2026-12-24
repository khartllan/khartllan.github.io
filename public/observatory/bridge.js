// Preserve the string parameter contract of the desktop client.
const worker = new Worker(new URL('./worker.js', import.meta.url));
const pending = new Map();
let sequence = 0, failed = false;
worker.onmessage = ({data}) => {
  if (data.status) {
    const line = document.getElementById('boot-status');
    if (line) line.textContent = data.status;
    return;
  }
  const q = pending.get(data.id);
  if (q) data.error ? q.fail(new Error(data.error)) : q.done(data.value);
};
worker.onerror = worker.onmessageerror = () => {
  failed = true;
  for (const q of pending.values()) q.fail(new Error('계산을 다시 시작하려면 새로 고침해 주세요.'));
};
export function request(name, values={}, signal) {
  return new Promise((resolve,reject) => {
    if (failed) return reject(new Error('계산을 다시 시작하려면 새로 고침해 주세요.'));
    const params = {};
    for (const [key,value] of Object.entries(values)) {
      if (value != null) params[key] = typeof value === 'object' ? JSON.stringify(value) : String(value);
    }
    const id = ++sequence;
    const finish = fn => result => {
      signal?.removeEventListener('abort',cancel);
      pending.delete(id);
      fn(result);
    };
    const done = finish(resolve), fail = finish(reject);
    function cancel() {
      worker.postMessage({cancel:id});
      fail(new DOMException('중단되었습니다.', 'AbortError'));
    }
    if (signal?.aborted) return fail(new DOMException('중단되었습니다.', 'AbortError'));
    pending.set(id,{done,fail});
    signal?.addEventListener('abort',cancel,{once:true});
    worker.postMessage({id,name,params});
  });
}
