import {el,button,voices,defaults,sound,rhythm,local,mix} from './controls.js'
import {LARDARATH_RULES,parseRules,normalizeIPA} from './orthography.js'

const format = 'khartllan-voice-1'
const $ = id => document.getElementById(id)
const check = flag => { if (!flag) throw Error('음성 편집실에서 저장한 설정 파일인지 확인해 주세요.') }
const object = value => value && typeof value === 'object' && !Array.isArray(value)
const string = (value,n) => { check(typeof value === 'string' && value.length<=n); return value }
function fields(source,spec) {
  check(object(source))
  const out = {}
  for(const [key,,min,max,step] of spec) {
    if (!Object.hasOwn(source,key)) continue
    const n=source[key]
    check(Number.isFinite(n) && n>=min && n<=max && Math.abs((n-min)/step - Math.round((n-min)/step))<1e-6)
    if (key!=='gap'||n>=0) out[key]=n
  }
  return out
}
// Rebuild imported values from the public schema. Never spread file contents into
// the engine options, and never put arbitrary markup into the page.
function decode(row,engine) {
  check(row?.format===format && ['ld','ipa','own'].includes(row.mode))
  const name=string(row.name,64), text=string(row.text,800), ipa=string(row.ipa,800)
  const {mode}=row
  const langName=string(row.langName,48)
  const rules=mode==='own'?string(row.rules,32768):LARDARATH_RULES
  if (mode==='own') parseRules(rules,p=>engine.parse(p))
  const src=row.settings
  check(object(src) && voices.some((_,i)=>src.actor==='profile'+i))
  const settings={...defaults(),...fields(src,[...sound,...rhythm]),actor:src.actor,splitRhythm:src.splitRhythm===true}
  for(const axis of ['accents','rhythm']) {
    check(object(src[axis]))
    for(const [id,weight] of Object.entries(src[axis])) {
      check(engine.cfg.languages.includes(id) && Number.isInteger(weight) && weight>0 && weight<=100)
      settings[axis][id]=weight
    }
  }
  const edits={}
  check(object(row.edits))
  const blankRules=mode==='own' && !text.trim() && !ipa.trim()
  const seq=blankRules?[]:engine.parse(normalizeIPA(ipa)).seq
  for(const [i,patch] of Object.entries(row.edits)) {
    check(/^(0|[1-9]\d*)$/.test(i) && +i<seq.length)
    edits[i]=fields(patch,[...local,...mix])
    if (patch.target!==undefined) {
      check(engine.tokens.includes(patch.target))
      edits[i].target=patch.target
    }
  }
  return {name,mode,langName,text,ipa,rules,edits,settings}
}

export function library(engine,snapshot,apply,notify) {
  const box=$('library'),err=$('libError')
  function all() {
    const saved=JSON.parse(localStorage.getItem(format) || '[]')
    check(Array.isArray(saved))
    return saved
  }
  function load(row) {
    try {
      const value = decode(row,engine)
      apply(value)
      box.close()
      notify('설정을 불러왔습니다.')
    } catch(e) { err.textContent=e.message }
  }
  function list(){
    const items=$('items')
    items.replaceChildren()
    try {
      const entries=all()
      if(!entries.length) items.append(el('p','이 브라우저에 저장된 설정이 없습니다.'))
      entries.forEach((row,index)=>{
        const line=el('div','','vs-row')
        const remove=button('삭제',()=>{
          if (!confirm('‘'+row.name+'’ 설정을 삭제할까요?')) return
          try {
            const latest=all()
            if (JSON.stringify(latest[index])===JSON.stringify(row)) {
              latest.splice(index,1)
              localStorage.setItem(format,JSON.stringify(latest))
            }
            list()
          } catch { err.textContent='저장 공간에 접근할 수 없습니다.' }
        })
        line.append(button(row.name,()=>load(row)),remove)
        items.append(line)
      })
    } catch { err.textContent='저장 공간을 읽을 수 없습니다. JSON을 사용해 주세요.' }
  }
  function menu(store) {
    $('saveForm').hidden=!store
    $('loadList').hidden=store
    $('libraryTitle').textContent=store?'설정 저장':'불러오기'
    err.textContent=''
    if (store) {
      const state=snapshot()
      const title=state.mode==='ipa'?'IPA':state.langName
      $('name').value=title+' · '+((state.text||state.ipa).slice(0,12)||'표기 규칙')
    } else list()
    box.showModal()
    if(store) $('name').select()
  }
  function record() {
    return {format,name:$('name').value.trim()||'내 설정',...snapshot()}
  }
  $('store').onclick=()=>menu(true)
  $('files').onclick=()=>menu(false)
  $('saveForm').onsubmit=event=>{
    event.preventDefault()
    try {
      const entries=all()
      entries.unshift(record())
      localStorage.setItem(format,JSON.stringify(entries))
      box.close()
      notify('이 브라우저에 저장했습니다.')
    } catch { err.textContent='저장 공간을 사용할 수 없습니다. JSON으로 받아 주세요.' }
  }
  $('export').onclick=()=>{
    const a=el('a')
    a.download='khartllan-voice.json'
    a.href=URL.createObjectURL(new Blob([JSON.stringify(record(),null,2)],{type:'application/json'}))
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  }
  $('import').onclick=()=>$('upload').click()
  $('upload').onchange=async()=>{
    const file=$('upload').files[0]
    if(!file)return
    try {
      check(file.size<512*1024)
      const row=JSON.parse(await file.text())
      if(box.open) load(row)
    }catch{ err.textContent='설정 파일을 확인해 주세요. 512KB 미만의 JSON 파일을 지원합니다.' }
    finally{ $('upload').value='' }
  }
}
