import {LARDARATH_RULES,LARDARATH_EXAMPLES as examples,normalizeIPA,parseRules,toIPA} from './orthography.js'
import {defaults,voices,button,sliders,sound,rhythm,local,mix,weights,synthesis} from './controls.js'
import {library} from './library.js'
import {makePlayer} from './player.js'

const $=id=>document.getElementById(id)
const write=(id,text)=>{ $(id).textContent=text }
const ld='고대 라르다라쓰어'
const ownOption=new Option('내 언어','own')
function start(engine) {
  if (!engine) {
    write('status','편집실을 열 수 없습니다. 인터넷 연결을 확인하고 새로고침해 주세요.')
    return
  }
  const player=makePlayer(engine,JSON.stringify(synthesis(examples[0].ipa,defaults(),{})))
  const {cfg,tokens}=engine
  const drafts=new Map()
  let mode='ld', own, settings=defaults(), edits={}, selected=0, parsed, auto='', exampleIndex=0
  let toastTimer, creating=false
  function notify(text){
    clearTimeout(toastTimer)
    $('notice').hidden=false
    write('notice',text)
    toastTimer=setTimeout(()=>{ $('notice').hidden=true },2500)
  }
  const rules=()=>mode==='own'?own.rules:LARDARATH_RULES
  const langName=()=>mode==='own'?own.name:ld
  const ipa=()=>normalizeIPA($('ipa').value)
  function refresh() {
    player(parsed?synthesis(ipa(),settings,edits):null)
    const blankRules=mode==='own' && !$('text').value.trim() && !$('ipa').value.trim()
    $('store').disabled=!parsed && !blankRules
    write('edited',Object.keys(edits).length?Object.keys(edits).length+'곳 조정':'')
  }
  function mark(){
    for(const [i,b] of [...$('phones').children].entries()) {
      b.classList.toggle('changed',!!edits[i])
      b.setAttribute('aria-pressed',String(i===selected))
    }
  }
  function edit(field,value,base) {
    const row=edits[selected]??={}
    if(value===base) delete row[field]
    else row[field]=value
    if(!Object.keys(row).length) delete edits[selected]
    mark()
    refresh()
  }
  function unit(i) {
    if(!parsed)return
    selected=i
    mark()
    write('selected',(i+1)+' · /'+parsed.seq[i]+'/')
    $('target').value=edits[i]?.target||''
    $('mix').hidden=!$('target').value
    sliders($('mix'),mix,edits[i]||{},edit)
    sliders($('local'),i===parsed.seq.length-1?local.filter(([k])=>k!=='gap'):local,edits[i]||{},edit)
  }
  $('target').add(new Option('섞지 않음',''))
  for(const p of [...tokens].sort()) $('target').add(new Option(p,p))
  $('target').onchange=()=>{
    const next=$('target').value
    edit('target',next,'')
    edit('blend',next?(edits[selected]?.blend||.5):0,0)
    unit(selected)
  }
  $('undoPhone').onclick=()=>{delete edits[selected];unit(selected);refresh()}
  $('undoAll').onclick=()=>{edits={};unit(selected);refresh()}

  function evaluate(reset=false,error='') {
    const last=parsed
    parsed=null
    const value=ipa()
    if (value && !error) {
      try {
        if ($('ipa').value.length>800 || value.length>800) throw Error('IPA는 800자 이내로 입력해 주세요.')
        parsed=engine.parse(value)
      } catch (e) { error=e.message }
    }
    if (reset || (last && JSON.stringify(last.seq)!==JSON.stringify(parsed?.seq))) {
      edits={}
      selected=0
    }
    write('inputError',error)
    $('ipa').setAttribute('aria-invalid',String(!!error))
    const manual=mode!=='ipa' && value!==normalizeIPA(auto)
    $('restore').hidden=!manual
    write('inputHint',mode==='ipa'?'ˈ 강세　·　음절 구분　? 끝올림':manual?'IPA를 직접 수정했습니다. 원문을 바꾸면 다시 변환됩니다.':'자동 변환된 IPA를 직접 고칠 수 있습니다.')
    write('count',(parsed?.seq.length||0)+' / 260음소')
    $('phones').replaceChildren()
    $('unitBox').hidden=!parsed
    if (parsed) {
      for(const [i,p] of parsed.seq.entries()) {
        const b=button(p,()=>unit(i))
        b.setAttribute('aria-label',(i+1)+'번째 음소 '+p)
        if(i && parsed.flags[i][0]) b.className='new-word'
        $('phones').append(b)
      }
      unit(Math.min(selected,parsed.seq.length-1))
    }
    refresh()
  }
  function convert(reset=false) {
    let error=''
    auto=''
    if ($('text').value.trim()) {
      try {auto=toIPA($('text').value,rules())}
      catch(e){error=e.message}
    }
    $('ipa').value=auto
    evaluate(reset,error)
  }
  function layout() {
    $('original').hidden=mode==='ipa'
    $('rules').hidden=mode==='ipa'
    $('next').hidden=mode!=='ld'
    $('language').value=mode
  }
  $('text').oninput=()=>convert()
  $('ipa').oninput=()=>evaluate()
  $('restore').onclick=()=>convert()
  $('next').onclick=()=>{
    exampleIndex=(exampleIndex+1)%examples.length
    $('text').value=examples[exampleIndex].text
    convert(true)
  }
  function openRules(create){
    creating=create
    $('langName').value=create?'':mode==='own'?own.name:'라르다라쓰어 사본'
    $('table').value=create?'':rules()
    $('table').placeholder='sh = ʃ\na = a'
    write('tableError','')
    $('languageDialog').showModal()
    $('langName').select()
  }
  function setOwn(name,table) {
    own={name,rules:table}
    ownOption.textContent=name
    $('language').insertBefore(ownOption,$('language').lastElementChild)
  }
  // Keep a draft for each input method in memory. Only explicit saves persist.
  function saveDraft(){
    drafts.set(mode,{text:$('text').value,ipa:$('ipa').value,auto,edits:structuredClone(edits),selected,error:$('inputError').textContent})
  }
  $('language').onchange=()=>{
    const next=$('language').value
    if (next==='new') {
      $('language').value=mode
      openRules(true)
      return
    }
    saveDraft()
    mode=next
    layout()
    const draft=drafts.get(mode)
    if (draft) {
      $('text').value=draft.text
      $('ipa').value=draft.ipa
      auto=draft.auto
      selected=draft.selected
      edits=draft.edits
      parsed=null
      evaluate(false,draft.error)
    } else if(mode==='ipa') evaluate()
    else {
      $('text').value=mode==='ld'?examples[exampleIndex].text:''
      convert(true)
    }
  }
  $('rules').onclick=()=>openRules(false)
  $('languageDialog').onclose=()=>{ if(mode==='own') $('text').focus() }
  $('copyLD').onclick=()=>{ $('table').value=LARDARATH_RULES }
  $('editor').onsubmit=event=>{
    event.preventDefault()
    try {
      const name=$('langName').value.trim()
      if(!name) throw Error('언어 이름을 입력해 주세요.')
      const table=$('table').value
      parseRules(table,value=>engine.parse(value))
      const rename=!creating && rules()===table
      saveDraft()
      drafts.delete('own')
      setOwn(name,table)
      mode='own'
      layout()
      $('languageDialog').close()
      if (creating) $('text').value=''
      if(!rename)convert(creating)
    } catch(e) {write('tableError',e.message)}
  }
  document.querySelectorAll('.vs [data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close())

  const sets = {
    '자주 쓰는 기호':['ˈ','ː','·','͡','̯','ʃ','ʒ','θ','ð','ŋ','ɲ','q','ʁ','ɾ','r','ɹ','ħ','ʕ','ʔ','ɬ','ɮ','k͈','kʰ','ə','ɛ','ɯ'],
    '모음':tokens.filter(p=>engine.parse(p).flags[0][3]),
    '자음':tokens.filter(p=>!engine.parse(p).flags[0][3]),
  }
  for (const name of Object.keys(sets)) $('category').add(new Option(name,name))
  $('category').onchange=()=>{
    const items=sets[$('category').value].map(p=>button(p,()=>{
      const t=$('ipa')
      if(t.value.length-t.selectionEnd+t.selectionStart+p.length>800) return notify('IPA는 800자 이내로 입력해 주세요.')
      t.setRangeText(p,t.selectionStart,t.selectionEnd,'end')
      t.focus()
      evaluate()
    }))
    $('keys').replaceChildren(...items)
  }
  $('keyboard').onclick=()=>{
    $('symbols').hidden=!$('symbols').hidden
    $('keyboard').setAttribute('aria-expanded',String(!$('symbols').hidden))
    if(!$('symbols').hidden) $('category').onchange()
  }

  voices.forEach((label,i)=>$('actor').add(new Option((i+1)+'　'+label,'profile'+i)))
  function drawSound(){
    $('actor').value=settings.actor
    for (const [id,fields] of [['sound',sound],['rhythm',rhythm]]) {
      sliders($(id),fields,settings,(key,value)=>{settings[key]=value;refresh()})
    }
    $('split').checked=settings.splitRhythm
    $('rhythms').hidden=!settings.splitRhythm
    weights($('accents'),settings.accents,cfg,refresh)
    weights($('rhythms'),settings.rhythm,cfg,refresh)
  }
  $('actor').onchange=()=>{
    const next=$('actor').value
    if(settings.pitch===(settings.actor==='profile0'?-.8:0)) settings.pitch=next==='profile0'?-.8:0
    settings.actor=next
    drawSound()
    refresh()
  }
  $('split').onchange=()=>{
    settings.splitRhythm=$('split').checked
    $('rhythms').hidden=!settings.splitRhythm
    refresh()
  }
  $('reset').onclick=()=>{settings=defaults();drawSound();refresh()}
  function snapshot(){
    return {mode,langName:langName(),rules:mode==='own'?own.rules:'',text:mode==='ipa'?'':$('text').value,
      ipa:$('ipa').value,settings,edits}
  }
  library(engine,snapshot,data=>{
    saveDraft()
    drafts.delete(data.mode)
    if(data.mode==='own')setOwn(data.langName,data.rules)
    if(data.mode==='ld')exampleIndex=Math.max(0,examples.findIndex(row=>row.text===data.text))
    mode=data.mode
    $('text').value=data.text
    $('ipa').value=data.ipa
    auto=''
    if(mode!=='ipa') {
      try{auto=toIPA(data.text,rules())}catch{ /* a manual IPA entry can override a spelling error */ }
    }
    parsed=null
    selected=0
    edits=data.edits
    settings=data.settings
    layout()
    drawSound()
    evaluate()
  },notify)
  document.addEventListener('keydown',event=>{
    if ($('library').open||$('languageDialog').open)return
    if((event.metaKey||event.ctrlKey)&&event.key==='Enter') {
      event.preventDefault()
      $('listen').click()
    }
    if(event.key==='Escape') $('audio').pause()
  })
  drawSound()
  if(new URLSearchParams(location.search).get('input')==='ipa'){
    mode='ipa'
    layout()
    evaluate()
    $('ipa').focus()
  } else {
    $('text').value=examples[0].text
    layout()
    convert()
  }
}
// The classic engine and the module are deferred. Wait for both in either order.
if (document.readyState==='complete') start(window.ipa9)
else window.addEventListener('DOMContentLoaded',()=>start(window.ipa9),{once:true})
