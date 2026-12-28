// A finished WAV belongs to one exact synthesis request. Discard stale results
// when an edit is made during a download or a long inference.
export function makePlayer(engine, initialKey) {
  const $ = id => document.getElementById(id)
  const audio = $('audio'), canvas = $('waveform'), ctx = canvas.getContext('2d')
  const status = message => { $('status').textContent = message }
  let samplePending, clip, request, key = '', busy = false, loaded = false, raf
  const assetSize = Math.round(engine.assetBytes / 1e6)
  const ready = () => loaded ? '현재 문장으로 새 음성을 만들 수 있습니다.' :
    '직접 합성할 때 모델 약 ' + assetSize + 'MB를 내려받습니다.'
  function update() {
    $('listen').disabled = busy || !request
    $('playText').textContent = busy ? '준비 중' : !clip ? '합성해 듣기' : audio.paused ? '듣기' : '일시정지'
    $('glyph').setAttribute('d', audio.paused ? 'M5 2 18 10 5 18Z' : 'M5 2h3v16H5zM12 2h3v16h-3z')
    $('wav').setAttribute('aria-disabled', String(!clip))
    $('seek').disabled = !clip
    if (!clip) $('wav').removeAttribute('href')
    draw()
  }
  function draw() {
    cancelAnimationFrame(raf)
    const at = clip ? audio.currentTime : 0
    const duration = clip?.duration || 0
    const fraction = duration ? Math.min(at / duration, 1) : 0
    $('time').textContent = at.toFixed(2) + ' / ' + duration.toFixed(2) + '초'
    $('seek').value = fraction * 1000
    $('seek').setAttribute('aria-valuetext', $('time').textContent)
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio || 1
    if (!w || !h) return
    if (canvas.width !== Math.round(w*dpr) || canvas.height !== Math.round(h*dpr)) {
      canvas.width = Math.round(w*dpr); canvas.height = Math.round(h*dpr)
    }
    ctx.setTransform(dpr,0,0,dpr,0,0)
    ctx.clearRect(0,0,w,h)
    const n = Math.floor(w/4)
    if (clip && clip.peaks.length !== n) {
      const {samples} = clip
      clip.peaks = Array.from({length:n}, (_,i) => {
        let peak = 0
        for (let j = Math.floor(i*samples.length/n); j < (i+1)*samples.length/n; j++)
          peak = Math.max(peak, Math.abs(samples[j]))
        return Math.pow(peak / 32768, .58)
      })
    }
    for (let i = 0; i < n; i++) {
      const height = Math.max(2, (clip?.peaks[i] || 0)*(h-1))
      ctx.fillStyle = !clip ? '#6282af' : i/n < fraction ? '#f8fcff' : '#92bbff'
      ctx.fillRect(i*4,(h-height)/2,2.4,height)
    }
    if (!audio.paused && !audio.ended) raf = requestAnimationFrame(draw)
  }
  new ResizeObserver(draw).observe(canvas)
  for (const event of ['play','pause','ended','seeked']) audio.addEventListener(event,update)
  $('seek').oninput = () => { if (clip) audio.currentTime = clip.duration * Number($('seek').value)/1000 }
  $('repeat').onclick = () => {
    audio.loop = !audio.loop
    $('repeat').setAttribute('aria-pressed',String(audio.loop))
  }
  function clear() {
    if (!clip) return
    audio.pause()
    audio.removeAttribute('src')
    audio.load()
    URL.revokeObjectURL(clip.url)
    clip = null
  }
  async function setClip(blob, forKey) {
    // Both the embedded example and the engine produce PCM16 mono, 24 kHz.
    const data = await blob.arrayBuffer()
    if (key !== forKey) return
    if (data.byteLength < 46 || new DataView(data).getUint32(0) !== 0x52494646) throw Error('음성 파일을 확인해 주세요.')
    clear()
    const samples = new Int16Array(data,44)
    const url = URL.createObjectURL(blob)
    clip = {url, samples, duration:samples.length/24000, peaks:[]}
    audio.src = url
    $('wav').href = url
    status(forKey === initialKey ? (loaded ? '예문을 바로 들을 수 있습니다.' : '새 문장이나 설정으로 처음 합성할 때 약 ' + assetSize + 'MB를 받습니다.') : '합성이 끝났습니다. WAV로 저장할 수 있습니다.')
    update()
  }
  window.addEventListener('voice-progress', ({detail:{loaded:bytes,total}}) => {
    const progress = $('progress')
    progress.hidden = false
    progress.value = bytes / total
    status(bytes === total ? '목소리를 만들고 있습니다.' : '모델을 불러오고 있습니다. ' + Math.floor(bytes/total*100) + '%')
  })
  $('listen').onclick = async () => {
    if (busy || !request) return
    if (!audio.paused) { audio.pause(); return }
    if (!clip && key===initialKey && samplePending) {
      await samplePending
      if (key!==initialKey || busy) return
    }
    if (!clip) {
      busy = true
      const active = key
      update()
      status('음성을 합성하고 있습니다.')
      try {
        const {ipa,settings,edits} = request
        const {blob} = await engine.generate(ipa,settings,edits)
        loaded = true
        if (active === key) await setClip(blob,active)
      } catch (error) {
        status('합성할 수 없습니다. 연결과 기기 메모리를 확인하고 다시 시도해 주세요. ' + error.message)
        return
      } finally {
        $('progress').hidden = true
        busy = false
        if (active !== key) status(clip ? '새 예문을 재생할 수 있습니다.' : ready())
        update()
      }
      if (!clip || active !== key) return
    }
    try { await audio.play() }
    catch { if (clip) status('브라우저에서 재생이 멈췄습니다. 듣기를 다시 눌러 주세요.') }
  }
  return next => {
    const newKey = JSON.stringify(next)
    if (key === newKey) return
    request = structuredClone(next)
    key = newKey
    clear()
    update()
    if (!busy) status(next ? ready() : 'IPA를 입력하면 음성을 만들 수 있습니다.')
    if (key === initialKey) {
      samplePending = fetch('/voice/greeting.wav').then(r => {
        if (!r.ok) throw Error('예문 파일을 열 수 없습니다.')
        return r.blob()
      }).then(blob => { if (!busy && !clip) return setClip(blob,initialKey) })
        .catch(() => { if (key === initialKey && !busy && !clip) status(ready()) })
    }
  }
}
