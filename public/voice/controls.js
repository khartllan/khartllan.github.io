// The public controls use percentages, semitones, dB, and milliseconds.
const percent = v => Math.round(v*100)+'%'
const sign = v => (v>0?'+':'')+v
const pitch = v => sign(v)+' 반음'
const ms = v => v+' ms'
export const sound = [
  ['tempo','속도',.65,1.45,.01,.9,percent],
  ['pitch','음높이',-6,6,.1,-.8,pitch],
  ['melody','억양 변화 폭',.35,1.8,.05,1.3,percent],
  ['question20','물음표 끝올림',0,1.5,.05,1.5,percent],
]
export const rhythm = [
  ['gap','단어 사이 쉼',0,140,5,20,ms],
  ['syllableGap','음절 사이 쉼',0,80,1,14,ms],
  ['durationSpread','음소 길이 대비',.45,1.8,.05,1.15,percent],
  ['brightness','밝기',-1,1,.01,0,percent],
  ['body','두께',-1,1,.01,0,percent],
]
export const local = [
  ['length','길이',.4,2.5,.01,1,percent],
  ['pitch','음높이',-6,6,.1,0,pitch],
  ['gain','크기',-9,9,.5,0,v=>sign(v)+' dB'],
  ['gap','뒤에 놓을 쉼',-5,300,5,-5,v=>v<0?'자동':ms],
  ['friction','마찰',-1,1,.01,0,percent],
  ['voicing','유성 정도',-1,1,.01,0,percent],
  ['aspiration','기식',-1,1,.01,0,percent],
]
export const mix = [['blend','섞는 비율',0,1,.01,0,percent]]
export const voices = ['묵직한 저음','부드러운 저음','선명한 저음','선명한 고음','부드러운 고음','밝은 고음']
export function defaults() {
  return {actor:'profile0',...Object.fromEntries([...sound,...rhythm].map(([k,,,,,v])=>[k,v])),
    accents:{},splitRhythm:false,rhythm:{}}
}
export function synthesis(ipa,settings,edits) {
  const low = settings.actor === 'profile0'
  return {ipa,settings:{mode:'18',accent:'common',lockPitch:false,low20:low?1:0,sourceAmount19:1,toneAmount19:1,
    sh20:1,end20:1,...(low?{comma15:.36,stop15:.57}:{}),...settings},edits}
}
export function el(tag, text='', cls='') {
  const node = document.createElement(tag)
  node.textContent=text
  if (cls) node.className=cls
  return node
}
export function button(text,action) {
  const b = el('button',text)
  b.type='button'
  b.onclick=action
  return b
}
export function sliders(box, fields, state, change) {
  box.replaceChildren()
  for (const [key,title,min,max,step,base,format] of fields) {
    const row = el('div','','vs-level'), line = el('div','','vs-row')
    const range = el('input'), value=el('output'), label=el('label',title)
    range.id=box.id+'-'+key
    label.htmlFor=range.id
    Object.assign(range,{type:'range',min,max,step,value:state[key]??base})
    function paint(){
      value.textContent=format(range.valueAsNumber)
      range.setAttribute('aria-valuetext',value.textContent)
      range.style.setProperty('--pct',(range.valueAsNumber-min)*100/(max-min)+'%')
    }
    range.oninput=()=>{paint();change(key,range.valueAsNumber,base)}
    paint()
    line.append(label,value)
    row.append(line,range)
    box.append(row)
  }
}

export function weights(box, data, cfg, change) {
  const title = box.id==='rhythms'?'억양':'발음'
  function draw(focus) {
    box.replaceChildren()
    const sum = Object.values(data).reduce((a,b)=>a+b,0)
    const outputs = []
    for (const key of Object.keys(data)) {
      const row = el('div','','vs-group'), v=el('input'), out=el('output')
      const name=cfg.labels[key]
      Object.assign(v,{type:'range',min:1,max:100,value:data[key]})
      v.setAttribute('aria-label',name+' '+title+' 비중')
      outputs.push([out,key])
      out.textContent=percent(data[key]/sum)
      v.oninput=()=>{
        data[key]=v.valueAsNumber
        const total=Object.values(data).reduce((a,b)=>a+b,0)
        for (const [node,id] of outputs) node.textContent=percent(data[id]/total)
        change()
      }
      const remove=button('×',()=>{delete data[key];draw(true);change()})
      remove.setAttribute('aria-label',name+' '+title+' 빼기')
      row.append(el('span',name),v,out,remove)
      box.append(row)
    }
    const add = el('select')
    add.setAttribute('aria-label',title+' 참고 언어 추가')
    add.add(new Option('+ '+title+' 참고 언어',''))
    for (const k of cfg.languages) if (!data[k]) add.add(new Option(cfg.labels[k],k))
    add.onchange=()=>{if(add.value){data[add.value]=50;draw(true);change()}}
    const line=el('div','','vs-group')
    line.append(add)
    box.append(line)
    if (focus) add.focus()
  }
  draw()
}
