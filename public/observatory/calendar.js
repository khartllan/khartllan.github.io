// The reference orbit, local mean clock and civil dates are distinct.
// All calendar conversion is delegated to the same signed-year Python engine.
const key = 'khartlan.calendar.v1'
const names = {
  modern: '현대 · 기준 태양력', fixed: '고대 · 정일력', thirty: '고대 · 삼십년력',
  season: '고대 · 절기력', lunar: '고대 · 누살렌테력'
}
const titles = { month: '월력', compare: '역법 비교', design: '역법 설계' }
const moons = ['Arshalrik', 'Nussalente']
const colors = ['var(--gold)', 'var(--teal)']
const plural = n => n.toLocaleString('ko-KR')
const pad = v => String(Math.floor(v)).padStart(2, '0')
const signed = (x, digits = 3) => (x > 0 ? '+' : '') + x.toFixed(digits).replace('-', '−')
const text = v => String(v).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
const sum = list => list.reduce((a, b) => a + b, 0)
const stamp = d => `${plural(d.year)}년 ${d.month}월 ${d.day}일`
const clock = d => [d.hour, d.minute, d.second].map(pad).join(':')
const dayClock = x => pad(Math.floor(x * 24)) + ':' + pad(Math.floor(x * 1440) % 60)
const duration = h => `${Math.floor(Math.round(h * 60) / 60)}시간 ${Math.round(h * 60) % 60}분`
const longitude = x => x === 0 ? '본초 자오선' : `${x > 0 ? '동경' : '서경'} ${Math.abs(x)}°`
const calendarLimit = 25

function ruleNote(rule, label) {
  const lunar = rule.basis !== 'solar'
  const year = lunar ? `${label(rule.basis)} 삭망월 ${rule.bundles}회씩 ${rule.lunar_months}개월`
    : `${rule.months.length}개월 · ${sum(rule.months)}일`
  if (!rule.extras) return year + ' 고정'
  if (!lunar && rule.extras > rule.cycle / 2 && rule.extras < rule.cycle) {
    return `${sum(rule.months)+1}일 · ${plural(rule.cycle)}년 중 ${plural(rule.cycle-rule.extras)}년은 하루 단축`
  }
  const extra = lunar ? '윤달' : '윤일'
  return `${year} · ${plural(rule.cycle)}년마다 ${extra} ${plural(rule.extras)}회`
}

function moonGlyph(phase, index) {
  if (!phase) return ''
  const { fraction, waxing, shadow } = phase
  const color = shadow ? 'var(--red)' : colors[index]
  const outer = waxing ? 1 : 0
  const inner = fraction > .5 ? outer : 1 - outer
  const arc = `M10 1 A9 9 0 0 ${outer} 10 19 A${Math.abs(9-18*fraction)} 9 0 0 ${inner} 10 1 Z`
  return `<svg class="cal-moon" aria-hidden="true" viewBox="0 0 20 20">
    <circle cx="10" cy="10" r="9" fill="#0b1422" stroke="${color}" stroke-opacity=".5"/>
    <path d="${arc}" fill="${color}" opacity="${shadow ? .48 : .96}"/></svg>`
}

function path(points, lo, span) {
  return points.map((v, i) => `${i ? 'L' : 'M'}${100*i/(points.length-1)} ${100-100*(v-lo)/span}`).join(' ')
}

function plot(series, part, aria, yMin = 0, ySpan = 1) {
  return `<button type="button" class="cal-plot" data-graph="${part}" aria-label="${aria}">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      ${series.map((arr, i) => `<path d="${path(arr, yMin, ySpan)}" stroke="${colors[i]}" fill="none"
        vector-effect="non-scaling-stroke" stroke-width="2" ${i ? 'stroke-dasharray="5 3"' : ''}/>`).join('')}
    </svg><i class="cal-now"></i></button>`
}

function outputRule(record) {
  return { name: record.name, rule: record.rule }
}

function readLibrary() {
  try {
    const data = JSON.parse(localStorage.getItem(key))
    if (data && Array.isArray(data.custom) && data.custom.length <= calendarLimit
      && data.custom.every(c => c?.rule && typeof c.name === 'string' && typeof c.id === 'string')) return data
  } catch {}
  return { custom: [], active: 'modern' }
}

export function mount(root, app) {
  const state = app.state
  const cfg = app.config
  const icon = name => app.icon(name, 16)
  const library = readLibrary()
  const container = document.createElement('section')
  container.className = 'cal-lab'
  root.replaceChildren(container)
  const at = s => container.querySelector(s)
  const tab = location.hash.split('/')[1]
  let builtins = [], base, view = Object.hasOwn(titles,tab) ? tab : 'month', data, sequence = 0
  let destroyed = false, request, designerRequest, scheduled, previewTimer
  let selectedYears = 500, lastKey = '', pending = false
  const records = () => builtins.concat(library.custom)
  const active = () => records().find(r => r.id === library.active) || builtins[0]
  const label = name => app.label(name)
  const api = (params, signal) => app.api('almanac', params, signal)
  const midnight = t => Math.floor(t / cfg.day_s + active().rule.meridian/360 + 3e-9)
  const inBounds = t => Math.min(cfg.end_s, Math.max(cfg.start_s, t))
  const keyOf = () => [view, library.active, midnight(state.t), app.date().year].join('|')
  const atTime = t => app.setTime(inBounds(t))
  function atDay(roughMidnight) {
    // Use the server's operation order. Repeated addition of fractional
    // solar days can otherwise put an exact midnight in the preceding day.
    const meridian = active().rule.meridian
    const count = Math.round(roughMidnight / cfg.day_s + meridian/360)
    const target = count * cfg.day_s - cfg.day_s * meridian/360
    const offset = Math.min(cfg.day_s-0.0005, Math.max(0, state.t-data.day.midnight_s))
    atTime(target + offset)
  }
  const status = value => { if (at('[data-status]')) at('[data-status]').textContent = value }
  const save = () => {
    try { localStorage.setItem(key, JSON.stringify(library)); return true }
    catch { app.notify('이 브라우저에서는 저장할 수 없습니다. 역법 파일을 내보내세요.'); return false }
  }

  function civilClock(t) {
    const absolute = t / cfg.day_s + active().rule.meridian / 360
    let seconds = (absolute - Math.floor(absolute)) * 86400
    if (Math.abs(seconds-Math.round(seconds))<.0005) seconds = Math.round(seconds) % 86400
    return { hour: Math.floor(seconds/3600), minute: Math.floor(seconds/60)%60, second: seconds%60 }
  }

  function layout() {
    container.innerHTML = `<div class="cal-heading">
      <div class="cal-title"><h2>카르틀란의 역법</h2><small>기본 5종</small></div>
      <div class="cal-switch" role="group" aria-label="역법 연구실 화면">
        ${Object.entries(titles).map(([id, title]) => `<button type="button" data-tab="${id}" aria-pressed="${view === id}">${title}</button>`).join('')}
      </div>
      <div class="cal-actions">
        <select data-select aria-label="기준 역법 선택">${records().map(r =>
          `<option value="${text(r.id)}" ${r.id === active().id ? 'selected' : ''}>${text(r.name)}</option>`).join('')}</select>
        <button data-action="jump">${icon('calendar')} 날짜 이동</button>
      </div>
    </div>
    <section class="cal-jump" hidden></section>
    <div data-status role="status"></div><div data-content></div>`
  }

  function jump() {
    app.setPlaying(false)
    const panel = at('.cal-jump')
    if (!panel.hidden) { panel.hidden = true; return }
    const d = {year: 0, month: 1, day: 1, ...data?.summary?.date, ...civilClock(state.t)}
    panel.innerHTML = `<form data-jump-form>
      <strong>${text(active().name)}</strong>
      ${[['year','년',-1000000000,1000000000], ['month','월',1,61], ['day','일',1,91],
          ['hour','시',0,23], ['minute','분',0,59], ['second','초',0,59]].map(([k,label,lo,hi]) =>
        `<label><input type="number" name="${k}" min="${lo}" max="${hi}" required value="${Math.floor(d[k])}">${label}</label>`).join('')}
      <button type="submit" class="primary">이동</button><button type="button" data-action="jump">닫기</button>
      <p class="cal-note">이 역법의 0년을 기준으로 전년은 −1년이며, 월과 일은 1부터 셉니다. ${longitude(active().rule.meridian)} 평균시</p>
      <span class="cal-error" role="alert"></span></form>`
    panel.hidden = false
    at('[name="year"]').focus()
  }

  function grid() {
    const rule = active().rule
    const { lengths, date, leap } = data.summary
    const { year, month, day } = date
    const solar = rule.basis === 'solar'
    const monthSelect = lengths.map((n, i) =>
      `<option value="${i+1}" ${i+1 === month ? 'selected' : ''}>${i+1}월${!solar && leap && i+1 === lengths.length ? ' · 윤달' : ''}</option>`).join('')
    const cells = data.days.map((item, i) => {
      const activeDay = i+1 === day
      const title = item.phases ? moons.map(name => {
        const p = item.phases[name]
        return `${label(name)} ${(p.fraction*100).toFixed(1)}% ${p.waxing?'차는 중':'기우는 중'}${p.shadow ? ' · 본영' : ''}`
      }).join(' / ') : '정오 자료 범위 밖'
      const leapDay = solar && leap && month === lengths.length && i === lengths[month-1]-1
      return `<button class="cal-cell" data-day="${i}" ${item.available ? '' : 'disabled'}
          title="${title}" aria-label="${i+1}일 ${title}" aria-pressed="${activeDay}">
        <span>${i+1}${leapDay ? '<small>윤일</small>' : ''}</span>
        <b>${moons.map((name, j) => moonGlyph(item.phases?.[name],j)).join('')}</b></button>`
    }).join('')
    return `<section class="cal-card cal-month">
      <div class="cal-flex">
        <div class="cal-pager">
          <button class="icon-btn" data-delta="-1" aria-label="이전 달">${icon('prev')}</button>
          <strong>${plural(year)}년</strong><select data-month aria-label="월 선택">${monthSelect}</select>
          <button class="icon-btn" data-delta="1" aria-label="다음 달">${icon('next')}</button>
        </div>
        <div class="cal-note">${leap ? '윤년' : '평년'} · 연 ${sum(lengths)}일 · 이달 ${lengths[month-1]}일</div>
      </div>
      <div class="cal-legend">
        ${moons.map((name, j) => `<span style="color:${colors[j]}">${icon('moon')}${label(name)}</span>`).join('')}
        <span class="cal-shadow">본영</span><span>${longitude(rule.meridian)} 정오</span>
      </div>
      <div class="cal-grid">${cells}</div>
      <p class="cal-note">차는 달의 오른쪽을 밝게 표시합니다. 날짜를 누르면 같은 시각으로 이동합니다. 이 달력은 자정에 1일이 시작되고, 하단 시계는 기준 연초부터 0일로 셉니다.</p>
      <button class="cal-rule-link" data-tab="compare">${ruleNote(rule,label)}${icon('arrow')}</button>
    </section>`
  }

  function details() {
    const {day, periods, summary} = data
    const {midnight_s, start_s, end_s, visible_intervals_s} = day
    const site = state.siteName || `${state.lat.toFixed(2)}°, ${state.lon.toFixed(2)}°`
    const dayFraction = t => (t-midnight_s)/cfg.day_s
    const ticks = (n, f) => `<div class="cal-ticks">${Array.from({length:n},(_, i) =>
      `<span>${f(i/(n-1))}</span>`).join('')}</div>`
    const sun = visible_intervals_s.map(([a,b]) =>
      `<i style="left:${dayFraction(a)*100}%;width:${(b-a)/cfg.day_s*100}%"></i>`).join('')
    const crossings = day.crossings.map(x =>
      `<button data-to="${x.t_s}" title="이 시각으로 이동">${x.kind==='rise' ? '일출' : '일몰'} ${dayClock(dayFraction(x.t_s))}</button>`).join('')
    const dayRows = moons.map((name,i) => `<div class="cal-curve-label" style="color:${colors[i]}">
      <span>${i ? '┄' : '━'} ${label(name)} <strong data-fraction="${name}"></strong></span>
      <small>항성월 ${periods[name].sidereal_days.toFixed(4)}일 · 삭망월 ${periods[name].synodic_days.toFixed(4)}일</small>
    </div>`).join('')
    return `<section class="cal-card cal-detail">
      <div class="cal-flex"><h3>${stamp(summary.date)}</h3><b data-time></b></div>
      <p class="cal-note">${text(site)} · ${state.horizon ? '지형 지평선' : '수평선'} · ${longitude(data.rule.meridian)} 평균시</p>
      <div class="cal-flex cal-section"><strong>${icon('sun')} 하간이 보이는 시간</strong><b>${duration(day.daylight_hours)}</b></div>
      <button type="button" aria-label="시간대를 눌러 해당 시각 보기" class="cal-sun" data-graph="day">${sun}<i class="cal-now"></i></button>
      ${ticks(5, x => x*24+'시')}
      <div class="cal-pills">${crossings || (day.daylight_hours > 0 ? '해가 지지 않습니다' : '해가 뜨지 않습니다')}
        ${day.partial ? '<span>자료 범위 내의 일부 시간</span>' : ''}</div>
      <div class="cal-flex cal-section"><strong>${icon('moon')} 두 달의 조명 비율</strong><button class="ghost" data-action="sky">하늘 보기 ${icon('arrow')}</button></div>
      ${dayRows}
      ${plot(moons.map(name => day.phases[name].fraction),'phase','0%에서 100% 사이의 달 위상 변화. 그래프 시각으로 이동')}
      ${ticks(5, f => dayClock(dayFraction(start_s+(end_s-start_s)*f)+1e-8))}
      <p class="cal-note">식으로 인한 어두워짐은 제외합니다. 아르샬릭은 하루가 지나기 전에 위상 한 주기를 마칩니다.</p>
    </section>`
  }

  function seasonal() {
    const s = data.season
    if (!s) return ''
    const high = Math.max(...s.mean_w_m2), low = Math.min(...s.mean_w_m2)
    const date = t => `${app.date(t).day}일`
    return `<section class="cal-card cal-season">
      <div class="cal-flex"><h3>${app.yearLabel(app.date(data.t_s).year)} · 일사량과 계절</h3>
        <span data-season-now></span></div>
      <div class="cal-axis"><div class="cal-range"><span>${high.toFixed(1)}</span><span>${low.toFixed(1)}</span></div>
        ${plot([s.mean_w_m2], 'season', '기준년 일평균 일사량. 그래프 시각으로 이동', low, high - low || 1)}</div>
      <div class="cal-ticks"><span>기준 연초</span><span>¼년</span><span>½년</span><span>¾년</span><span>조회 끝</span></div>
      <div class="cal-pills">${s.apsides.map(row => `<button data-to="${row.t_s}">${row.kind==='perihelion'?'근일점':'원일점'} · 기준 ${date(row.t_s)} · ${(row.distance_m/1.496e11).toFixed(4)} AU</button>`).join('')}
        <span>고정 길이 기준년 · 관측지 위도의 대기권 상단 회전 평균</span></div>
    </section>`
  }

  function updateMarkers() {
    if (!data || !at('[data-time]') || view !== 'month') return
    const t = state.t
    at('[data-time]').textContent = clock(civilClock(t))
    function set(part, a, b) {
      const target = at(`[data-graph="${part}"] .cal-now`)
      const f = Math.min(1,Math.max(0,(t-a)/(b-a || 1)))
      if (target) target.style.left = f*100 + '%'
      return f
    }
    function sample(y, x) {
      const i = x*(y.length-1), a = Math.floor(i)
      return y[a]+((y[a+1]??y[a])-y[a])*(i-a)
    }
    const d = data.day, s = data.season
    set('day', d.midnight_s, d.midnight_s+cfg.day_s)
    const f = set('phase', d.start_s, d.end_s)
    for (const name of moons) at(`[data-fraction="${name}"]`).textContent =
      (sample(d.phases[name].fraction,f)*100).toFixed(1)+'%'
    if (s) {
      const season = set('season',s.start_s,s.end_s)
      at('[data-season-now]').textContent = `${sample(s.distance_au,season).toFixed(4)} AU · ${sample(s.mean_w_m2,season).toFixed(1)} W/m²`
    }
  }

  function compare(result) {
    const maxDrift = Math.max(.000001,...result.summaries.flatMap(r=>[Math.abs(r.change_days),Math.abs(r.mean_change_days)]))
    const bar = r => {
      const w = 50 * r.change_days / maxDrift
      const tick = 50 * r.mean_change_days / maxDrift
      return `<div class="cal-drift" aria-hidden="true"><i style="width:${Math.abs(w)}%;left:${50+Math.min(w,0)}%"></i><b style="left:${50+tick}%"></b></div>`
    }
    const rows = records().map((record,i) => {
      const r = result.summaries[i]
      const selected = active().id === record.id
      return `<tr class="${selected?'cal-selected':''}">
        <th scope="row"><button data-rule="${text(record.id)}">${text(record.name)} ${icon('arrow')}</button>
        <small>${ruleNote(record.rule,label)}</small></th>
        <td data-field="대응 날짜">${stamp(r.date)}<small>${clock(r.date)} · ${longitude(record.rule.meridian)}</small></td>
        <td data-field="연평균">${r.mean_year_days.toFixed(7)}일<small>${signed(r.mean_year_days - result.year_days,8)}일/년</small></td>
        <td data-field="${plural(selectedYears)}년 차이">${bar(r)}</td>
        <td data-field="연초 차이"><b>${signed(r.change_days)}일</b><small>평균 ${signed(r.mean_change_days,6)}일</small></td>
      </tr>`
    }).join('')
    const chosen = result.summaries[records().indexOf(active())]
    const driftRows = result.summaries.map((r,i) =>
      `<tr><th scope="row">${text(records()[i].name)}</th>${r.trajectory.map(p =>
        `<td data-field="${plural(p.years)}년 뒤">${signed(p.actual)}<small>${signed(p.mean,6)}</small></td>`).join('')}</tr>`).join('')
    return `<section class="cal-card cal-compare">
      <div class="cal-flex"><h3>같은 순간, 다른 날짜</h3>
        <form data-years><label>기점에서 <input name="years" type="number" min="-100000" max="100000" value="${selectedYears}" required> 년</label>
          <button type="submit">차이 계산</button></form></div>
      <p class="cal-note">${app.formatDate(result.t_s)} · 기준 공전 ${result.year_days.toFixed(8)}일 · 역법 이름을 눌러 월력으로 이동합니다.</p>
      <div class="cal-scroll"><table><thead><tr><th>역법과 규칙</th><th>대응 날짜와 평균시</th><th>평균 연도 길이</th><th><div class="cal-flex"><span>일찍</span><span>0</span><span>늦게</span></div></th><th>${plural(selectedYears)}년 차이</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
      <p class="cal-note">같은 기점에서 시작해 정수 날짜로 센 연초 차이(금색 막대)와 평균 누적 차이(청록색 점)를 비교합니다. 양수는 기준보다 늦게, 음수는 일찍 돌아온다는 뜻입니다. 대응 날짜는 각 역법의 기점과 경도를 따릅니다.</p>
      <details class="cal-guide"><summary>고대와 현대의 계산법</summary>
        <p>정일력은 401일로 고정해 약 27년마다 하루씩 늦어집니다. 삼십년력은 30년마다 하루를 빼 조금 늦고, 절기력은 24년마다 하루를 빼 조금 이릅니다.</p>
        <p>누살렌테력의 한 달은 14일 또는 15일입니다. 8년에 윤달을 한 번 더해 8년 동안 217개월을 셉니다. 윤달 전후에는 해의 시작이 크게 달라집니다.</p>
        <p>현대 태양력은 753년 동안 401일인 해 725번과 400일인 해 28번을 둡니다. 짧은 해는 26년 또는 27년 간격입니다.</p>
        <p>같은 순간을 서로 다른 역법으로 환산합니다. 날짜가 바뀌는 시각은 각 역법의 기준 자오선을 따릅니다.</p>
      </details>
    </section>
    <section class="cal-card cal-compare" data-apsides><h3>현대 태양력과 실제 근일점</h3>
      <p class="cal-note">궤도표의 근일점을 찾고 있습니다…</p>
    </section>
    <section class="cal-card cal-compare"><h3>세월에 따른 연초 차이 · 일</h3>
      <p class="cal-note">윗줄은 실제 윤일·윤달을 넣었을 때의 차이, 아랫줄은 한 주기의 평균 연도 길이로 계산한 누적 차이입니다.</p>
      <div class="cal-scroll"><table><thead><tr><th>역법</th>${chosen.trajectory.map(p=>`<th>${plural(p.years)}년 뒤</th>`).join('')}</tr></thead>
      <tbody>${driftRows}</tbody></table></div>
      <p class="cal-note">현대안은 평균 오차가 작아도 정수 날짜의 경계에서는 하루의 일부만큼 변합니다. 이 값은 기준 공전 주기에 대한 오차입니다. 실제 계절과 근일점 시각은 장기 궤도 변화의 영향도 받습니다.</p>
    </section>`
  }

  async function perihelia(t, signal) {
    const target = at('[data-apsides]')
    if (!target) return
    const year = app.date(t).year
    const showDays = (x, n = 3) => x == null ? '—' : signed(x,n)
    const method = key => key === 'daily-lagrange' ? '일별 궤도표' : '축약 궤도표'
    try {
      const result = await api({mode:'perihelion', year},signal)
      if (!target.isConnected || signal.aborted) return
      const last = result.rows.find(row => row.year === 9000)
      const rows = result.rows.map(row => `<tr class="${row.year===year?'cal-selected':''}">
        <th scope="row">${row.perihelion_s == null ? app.yearLabel(row.year) :
          `<button data-to="${row.perihelion_s}" title="근일점 시각으로 이동">${app.yearLabel(row.year)}${icon('arrow')}</button>`}</th>
        <td data-field="현대력 평균 누적">${showDays(row.modern_mean_days,6)}</td>
        <td data-field="현대력 연초 차이">${showDays(row.modern_actual_days)}</td>
        <td data-field="근일점 위치">${showDays(row.offset_days)}</td>
        <td data-field="근일점 변화"><b>${showDays(row.change_days)}</b></td>
      </tr>`).join('')
      target.innerHTML = `<div class="cal-flex"><h3>현대 태양력과 실제 근일점 · 일</h3><span class="cal-note">${method(result.method)}</span></div>
        ${last?.change_days == null ? '' : `<p>제후 9,000년까지 현대력의 평균 누적 차이는 ${showDays(last.modern_mean_days,6)}일입니다.
          근일점은 기준 연초에 비해 원년보다 ${Math.abs(last.change_days).toFixed(2)}일 ${last.change_days < 0 ? '일찍' : '늦게'} 돌아옵니다.</p>`}
        <div class="cal-scroll"><table><thead><tr><th>기준 연도</th><th>현대력 평균 누적</th><th>현대력 연초 차이</th><th>연초 대비 근일점</th><th>원년 대비 근일점 변화</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
        <p class="cal-note">현대력의 기준은 일정한 공전 주기입니다. 궤도표에서는 각 기준 연초 전후 0.45년 안에서 가장 가까운 근일점을 찾았습니다. 음수는 기준 연초 이전이며, 마지막 열은 이 간격이 제국 원년에서 얼마나 변했는지 보여 줍니다. 해당 구간에 자료가 없으면 — 로 표시합니다. 연도를 누르면 해당 근일점으로 이동합니다.</p>`
    } catch {
      if (!signal.aborted) target.innerHTML = '<p class="cal-note">근일점 비교 자료를 가져오지 못했습니다.</p>'
    }
  }

  function designer() {
    const {rule: r, name, id} = active()
    const custom = library.custom.some(c => c.id === id)
    const num = (key, title, min, max, step = 1) => `<label>${title}<input type="number" required
       name="${key}" value="${r[key]}" min="${min}" max="${max}" step="${step}"></label>`
    return `<div class="cal-cols">
      <form class="cal-card cal-builder" data-builder>
        <h3>역법 규칙</h3>
        <label>역법 이름<input type="text" name="title" required maxlength="48" value="${text(custom ? name : name+' 사본')}"></label>
        <div class="cal-fields">
          ${num('epoch','0년의 기준 연도',-100000,100000)}
          ${num('offset','기점 이동량 (일)',-1000000,1000000)}
          ${num('meridian','기준 경도 (°)',-180,180,'any')}
        </div>
        <p class="cal-note">기준 연도의 첫 순간이 속한 날의 자정에 이동량을 더해 이 역법의 0년을 시작합니다. 동경은 양수입니다.</p>
        <label>월을 세는 방식<select name="basis">
          <option value="solar" ${r.basis==='solar'?'selected':''}>태양력 · 월별 일수 지정</option>
          ${moons.map(name => `<option value="${name}" ${r.basis===name ? 'selected':''}>태음태양력 · ${label(name)} 평균 삭망월</option>`).join('')}
        </select></label>
        <label data-solar>월별 일수 · 쉼표로 구분<input name="months" type="text" maxlength="300" value="${r.months.join(', ')}"></label>
        <div class="cal-fields" data-lunar>
          ${num('lunar_months','평년의 개월 수',1,60)}
          ${num('bundles','한 달의 삭망 주기 수',1,90)}
        </div>
        <div class="cal-fields">
          ${num('cycle','주기 (년)',1,10000)}
          ${num('extras','주기 안의 윤년 횟수',0,10000)}
        </div>
        <p class="cal-note" data-leap-note></p>
        <div class="cal-flex">
          <button type="submit" class="primary">${icon('check')}${custom?'변경 저장':'새 역법 저장'}</button>
          ${custom ? '<button type="submit" value="copy">사본 저장</button><button type="button" data-action="remove">삭제</button>' : ''}
        </div>
        <p class="cal-note">직접 설계한 역법은 이 브라우저에 최대 25개까지 보관합니다.</p>
      </form>
      <div class="cal-side">
        <section class="cal-card cal-estimate"><h3>계산 미리보기</h3><div data-output aria-live="polite"></div></section>
        <section class="cal-card cal-tools">
          <h3>역법 파일</h3>
          <div class="cal-pills">
            <button data-action="export">${icon('download')} 선택 역법 내보내기</button>
            <button data-action="import">${icon('upload')} 가져오기</button>
            <input type="file" data-file accept=".json,application/json" hidden>
          </div>
          <p class="cal-note">상단에서 선택한 저장본을 JSON 파일로 내보냅니다. 수정 중인 내용은 먼저 저장하세요.</p>
        </section>
      </div>
    </div>`
  }

  function toggleMode(reset = false) {
    const form = at('[data-builder]')
    const kind = form.elements.basis.value
    const lunar = kind !== 'solar'
    at('[data-lunar]').hidden = !lunar
    at('[data-solar]').hidden = lunar
    form.elements.bundles.disabled = form.elements.lunar_months.disabled = !lunar
    form.elements.months.disabled = lunar
    if (reset) {
      const defaults = kind === 'Arshalrik' ? {bundles: 15, lunar_months: 27, cycle:62, extras:39}
        : base.rules[lunar?'lunar':'modern']
      for (const key of ['cycle','extras','bundles','lunar_months']) form.elements[key].value = defaults[key]
      if (!lunar) form.elements.months.value = defaults.months.join(', ')
    }
    at('[data-leap-note]').textContent = lunar
      ? '평균 삭망월의 누적 길이를 하루 단위로 반올림합니다. 윤년의 끝에는 한 달을 더합니다. 초하루와 실제 합의 시각은 다를 수 있습니다.'
      : '윤년의 마지막 달에 하루를 더합니다. 일정한 간격으로 분배하며 매년 누적 횟수를 반올림합니다. 0회로 두면 해마다 길이가 같습니다.'
  }

  function draft() {
    const f = Object.fromEntries(new FormData(at('[data-builder]')))
    const rule = { ...base.rules.modern, basis: f.basis }
    for (const key of ['cycle','extras','epoch','offset','meridian','lunar_months','bundles']) {
      if (key in f) {
        if (f[key] === '') throw Error('숫자 항목을 모두 채워 주세요.')
        rule[key] = Number(f[key])
      }
    }
    if (rule.extras > rule.cycle) throw Error('윤년 횟수는 주기의 연수 이하여야 합니다.')
    if (f.basis === 'solar') {
      rule.months = f.months.trim().split(/[,\s]+/).map(Number)
      if (rule.months.length > 60 || rule.months.some(n => !Number.isInteger(n) || n<1 || n>90))
        throw Error('월 길이는 1~90일 사이의 정수로 최대 60개월까지 입력하세요.')
    } else {
      const days = rule.bundles * base.periods[rule.basis].synodic_days
      if (days < 1 || days > 90) throw Error('한 달이 1~90일이 되도록 삭망 주기 수를 바꾸세요.')
    }
    if (!f.title.trim()) throw Error('역법 이름을 입력하세요.')
    return {name: f.title.trim(), rule}
  }

  async function preview() {
    const target = at('[data-output]')
    if (!target) return
    designerRequest?.abort()
    const controller = designerRequest = new AbortController()
    try {
      const {rule} = draft()
      const t = state.t
      const response = await api({mode:'preview',rules:[rule], t},controller.signal)
      if (destroyed || !target.isConnected || controller.signal.aborted) return
      const r = response.summaries[0]
      const rows = r.trajectory.map(p => `<tr><th scope="row">${plural(p.years)}년</th>
        <td>${signed(p.actual)}</td><td>${signed(p.mean,6)}</td></tr>`).join('')
      target.innerHTML = `<p class="cal-note">${app.formatDate(t)}의 대응 날짜</p>
        <strong>${stamp(r.date)} · ${clock(r.date)}</strong>
        <p class="cal-note">${ruleNote(rule, label)} · 올해 ${sum(r.lengths)}일</p>
        <p>연평균 <b>${r.mean_year_days.toFixed(8)}일</b></p>
        <p class="cal-note">기준 공전보다 해마다 평균 ${signed(r.mean_year_days-response.year_days,8)}일</p>
        <div class="cal-scroll"><table><thead><tr><th>경과</th><th>연초 차이 (일)</th><th>평균 누적 (일)</th></tr></thead>
          <tbody>${rows}</tbody></table></div>
        <p class="cal-note">기점부터 누적한 윤년 수는 경과 연수에 윤년 비율을 곱해 반올림합니다. 정확히 절반이면 큰 정수로 정합니다.</p>`
    } catch (error) {
      if (!controller.signal.aborted) target.textContent = /[가-힣]/.test(error.message) ?
        error.message : '규칙과 입력 범위를 확인하세요.'
    }
  }

  function add(record) {
    if (library.custom.length >= calendarLimit) throw Error('최대 25개까지 저장할 수 있습니다.')
    const name = record.name
    let i = 1
    while (records().some(r => r.name === record.name)) {
      record.name = name.slice(0, 43) + ' (' + ++i + ')'
    }
    record.id = 'local-' + Date.now()
    library.custom.push(record)
    library.active = record.id
    save()
  }

  async function submitDesign(copy) {
    try {
      const record = draft(), form = at('[data-builder]')
      await api({mode:'preview',rules:[record.rule],t:state.t})
      if (destroyed || !form.isConnected) return
      if (!copy && library.custom.includes(active())) {
        if (records().some(r => r !== active() && r.name === record.name))
          throw Error('이미 있는 이름입니다. 다른 이름으로 저장하세요.')
        Object.assign(active(),record)
        save()
      } else add(record)
      show('month')
    } catch (error) {
      app.notify(/[가-힣]/.test(error.message) ? error.message : '설계한 역법 규칙을 확인하세요.')
    }
  }

  function download() {
    const payload = {format:'khartlan-calendar/1', ...outputRule(active())}
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)], { type:'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'khartlan-calendar.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function load(file) {
    if (!file) return
    try {
      if (file.size > 8192) throw Error()
      const incoming = JSON.parse(await file.text())
      if (incoming.format !== 'khartlan-calendar/1' || typeof incoming.name !== 'string'
          || !incoming.name.trim() || incoming.name.length > 48 || !incoming.rule) throw Error()
      const response = await api({mode:'month', t:state.t, rule:incoming.rule})
      if (destroyed) return
      add({name: incoming.name.trim(), rule: response.rule})
      show('month')
    } catch (error) {
      app.notify(/[가-힣]/.test(error.message) ? error.message : '올바른 카르틀란 역법 파일을 선택하세요.')
    }
  }

  function show(tab, id) {
    if (id) { library.active = id; save() }
    view = tab
    history.replaceState(null, '', tab === 'month' ? '#calendar' : '#calendar/' + tab)
    data = null
    lastKey = ''
    clearTimeout(previewTimer)
    designerRequest?.abort()
    if (tab !== 'month') app.setPlaying(false)
    layout()
    root.scrollTop = 0
    refresh()
  }

  async function refresh() {
    const t = state.t
    const now = ++sequence
    request?.abort()
    clearTimeout(scheduled)
    scheduled = null
    const controller = request = new AbortController()
    pending = true
    const latest = () => !destroyed && sequence === now
    const result = at('[data-content]')
    try {
      if (view === 'design') {
        result.innerHTML = designer()
        toggleMode()
        preview()
        return
      }
      const targetKey = keyOf()
      if (!result.childElementCount) status('천문 자료를 계산하고 있습니다…')
      if (view === 'month') {
        const {lat,lon,height_m,horizon} = state
        const args = { t, lat, lon, height_m, rule:active().rule }
        if (horizon != null) args.horizon = horizon
        const response = await api(args,controller.signal)
        if (!latest()) return
        data = response
        result.innerHTML = `<div class="cal-cols">${grid()}${details()}</div>${seasonal()}`
        updateMarkers()
      } else {
        const response = await api({mode:'preview', t, years:selectedYears, rules:records().map(r=>r.rule)},controller.signal)
        if (!latest()) return
        data = {summary:response.summaries[records().indexOf(active())]}
        result.innerHTML = compare({...response,t_s:t})
        perihelia(t,controller.signal)
      }
      status('')
      lastKey = targetKey
      if (lastKey !== keyOf()) scheduled = setTimeout(refresh, 120)
    } catch (error) {
      if (!latest()) return
      result.innerHTML = '<button data-action="reload">다시 불러오기</button>'
      status('달력 계산에 실패했습니다. 관측 시각과 지평선 설정을 확인하세요.')
      console.error(error)
    } finally {
      if (latest()) pending = false
    }
  }

  async function submitJump(form) {
    const params = Object.fromEntries(new FormData(form))
    try {
      const row = await api({mode:'convert', rule:active().rule,...params})
      if (destroyed || !form.isConnected) return
      at('.cal-jump').hidden = true
      app.setTime(row.t_s)
      if (view !== 'month') show('month')
    } catch {
      form.querySelector('[role="alert"]').textContent = '이 역법에 없는 날짜이거나 궤도 자료 범위를 벗어났습니다.'
    }
  }

  function moveMonth(index) {
    const {date,lengths} = data.summary
    const before = sum(lengths.slice(0,index))
    const start = data.days[0].midnight_s + (before-sum(lengths.slice(0,date.month-1))) * cfg.day_s
    if (start + lengths[index]*cfg.day_s <= cfg.start_s || start > cfg.end_s) {
      app.notify('이 달은 궤도 자료 범위를 벗어납니다.')
      at('[data-month]').value = String(date.month)
      return
    }
    atDay(start)
  }

  container.addEventListener('click', event => {
    const b = event.target.closest('button')
    if (!b) return
    const d = b.dataset
    if (d.tab) show(d.tab)
    if (d.rule) show('month', d.rule)
    if (d.action === 'jump') jump()
    if (d.action === 'sky') app.go('sky')
    if (d.action === 'export') download()
    if (d.action === 'import') at('[data-file]').click()
    if (d.action === 'reload') start()
    if (d.action === 'remove' && confirm('이 브라우저에서 선택한 개인 역법을 삭제할까요?')) {
      library.custom = library.custom.filter(r=>r.id !== library.active)
      show('month','modern')
    }
    if (d.day != null) atDay(data.days[+d.day].midnight_s)
    if (d.delta) {
      const t = data.days[0].midnight_s + (Number(d.delta)<0 ? -1 : data.days.length)*cfg.day_s
      if (t+cfg.day_s <= cfg.start_s || t > cfg.end_s) return app.notify('자료 범위의 끝입니다.')
      atDay(t)
    }
    if (d.to) atTime(+d.to)
    if (d.graph) {
      const rect = b.getBoundingClientRect()
      const x = event.detail ? Math.min(1,Math.max(0,(event.clientX-rect.left)/rect.width)) : .5
      const span = d.graph === 'season' ? data.season : d.graph === 'phase' ? data.day :
        {start_s:data.day.midnight_s,end_s:data.day.midnight_s+cfg.day_s}
      atTime(span.start_s+(span.end_s-span.start_s)*x)
    }
  })
  container.addEventListener('submit', event => {
    event.preventDefault()
    const f = event.target
    if (f.matches('[data-jump-form]')) submitJump(f)
    if (f.matches('[data-builder]')) submitDesign(event.submitter?.value === 'copy')
    if (f.matches('[data-years]')) { selectedYears = Number(f.elements.years.value); refresh() }
  })
  container.addEventListener('change', event => {
    const el = event.target
    if (el.matches('[data-select]')) show(view,el.value)
    if (el.matches('[data-month]')) moveMonth(Number(el.value)-1)
    if (el.matches('[data-file]')) { load(el.files[0]); el.value = '' }
    if (el.name === 'basis') { toggleMode(true); preview() }
  })
  container.addEventListener('input', event => {
    if (event.target.closest('[data-builder]')) {
      clearTimeout(previewTimer)
      previewTimer = setTimeout(preview,180)
    }
  })

  async function start() {
    try {
      container.innerHTML = '<p class="cal-note">역법을 불러오고 있습니다…</p>'
      base = await api({mode:'presets'})
      if (destroyed) return
      builtins = Object.entries(base.rules).map(([id, rule]) => ({id, name:names[id], rule}))
      show(view)
    } catch (error) {
      if (destroyed) return
      container.innerHTML = '<p class="cal-note">역법 자료를 읽을 수 없습니다.</p><button data-action="reload">다시 시도</button>'
      console.error(error)
    }
  }

  return {
    update(reason) {
      if (reason === 'init') return start()
      if (!base || destroyed || reason === 'frame' || reason === 'vision') return
      if (view === 'design') {
        if (reason === 'time' || reason === 'play') {
          clearTimeout(previewTimer)
          previewTimer = setTimeout(preview,150)
        }
        return
      }
      if (reason === 'site' && view === 'month') return refresh()
      if (view === 'month' && lastKey === keyOf() && !pending) return updateMarkers()
      if (state.playing) {
        if (!scheduled && !pending) scheduled = setTimeout(refresh,300)
      } else refresh()
    },
    destroy() {
      destroyed = true
      request?.abort()
      designerRequest?.abort()
      clearTimeout(scheduled)
      clearTimeout(previewTimer)
      container.remove()
    }
  }
}
