// Run after Astro. Chromium only reads the built articles and self-hosted fonts.
import { chromium } from 'playwright';
import { readFile, mkdir, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
const src = 'dist/인공어/고대-라르다라쓰어';
const read = path => readFile(src+'/'+path+'/index.html','utf8');
const two = n => String(n).padStart(2,'0');
const contents = Array.from({length:16},(_,i)=>i+1).flatMap(n=>
  ['첫걸음/'+two(n),...(n%4?[]:['첫걸음/복습'+n/4])]);
const sections = Array.from({length:12},(_,i)=>i===2?'명사':'문법/'+two(i+1));
const paths = {parallel:contents.filter(f=>!f.includes('복습')),sheet:['문법-요약'],grammar:sections,words:['단어장'],primer:['발음-체계',...contents,'단어장','문법-요약']};
const fonts = (await readdir('dist/_astro')).filter(x=>x.endsWith('.css'));
const fontCSS = (await Promise.all(fonts.map(f=>readFile('dist/_astro/'+f,'utf8'))))
  .flatMap(s=>s.match(/@font-face\s*{[^}]+}/g)||[]).join('\n');
const css = await readFile(new URL('./lardarath-print.css',import.meta.url),'utf8');
await mkdir('dist/lardarath',{recursive:true});
const browser = await chromium.launch();
try {
  for(const [kind,files] of Object.entries(paths)){
    const page = await browser.newPage();
    // Use the public origin for article links in the PDF, never a localhost URL.
    await page.route('**/*',async route=>{
      const {pathname}=new URL(route.request().url());
      if(pathname==='/')return route.fulfill({contentType:'text/html',body:
        '<!doctype html><html lang="ko"><meta charset="utf-8"><style>'+fontCSS+css+'</style><body></body></html>'});
      if(pathname!=='/fonts/Lardarath-Regular.ttf'&&!/^\/_astro\/[-.\w]+\.woff2?$/.test(pathname))return route.abort();
      return route.fulfill({path:resolve('dist'+pathname)});
    });
    await page.goto('https://www.khartllan.com/');
    await page.emulateMedia({media:'print'});
    const sources=await Promise.all(files.map(read));
    const stats=await page.evaluate(async ({kind,sources})=>{
      const books={parallel:'고대 문자 대화집',primer:'첫걸음',grammar:'문법',words:'어휘집',sheet:'문법 요약'};
      const title='고대 라르다라쓰어 '+books[kind];
      document.title=title;
      const articles=sources.map(s=>new DOMParser().parseFromString(s,'text/html').querySelector('article'));
      if(kind!=='parallel')for(const a of articles){
        a.querySelectorAll('.ld-parallel,.ld-script-tools,#script-key').forEach(node=>node.remove());
      }
      const el=(name,text='',style='')=>{
        const t=document.createElement(name);
        t.className=style;t.textContent=text;
        return t;
      };
      // Preload the glyph ranges before measuring a page.
      const glyphs=[...new Set(articles.map(a=>a.textContent).join('')+title+'목차 카르틀란 읽는 법 차례 쪽 인쇄본 부록 어휘 찾아보기 해답과 해설')].join('');
      await Promise.all(['Noto Sans Variable','Noto Sans KR Variable'].map(f=>document.fonts.load('16px "'+f+'"',glyphs)));
      await document.fonts.ready;
      if(kind==='parallel'){
        const faces=await document.fonts.load('36px "Ancient Lardarath"','\ue001');
        if(!faces.length) throw Error('Missing Lardarath font');
      }
      const toc=[],answers=[],terms=[];
      let n=0,box,head;
      function leaf(label,style=''){
        const paper=el('section','','paper '+style);
        head=el('header',label);
        head.prepend(el('b',title));
        const foot=el('footer','카르틀란　·　www.khartllan.com');
        foot.append(el('b',String(++n).padStart(2,'0')));
        box=el('div','','page');
        box.id='p'+n;
        paper.append(head,box,foot);document.body.append(paper);
        return box;
      }
      function fit(node){
        let pt=11.5;
        while(node.scrollHeight>node.clientHeight+1&&pt>8){
          node.style.fontSize=(pt-=0.25)+'pt';
        }
      }
      function addTitle(t){box.append(el('h1',t));toc.push([t,n])}
      let listing;
      if(kind==='primer'||kind==='grammar'){
        leaf('카르틀란의 언어','cover');
        box.append(el('h3','L A R D A R A T H'),el('h1','고대 라르다라쓰어'),el('h2',books[kind]),
          el('p',kind==='primer'?'준비학습　·　회화 16과　·　종합 복습 4회　·　부록':'구어를 중심으로 읽는 열두 장의 참고 문법'),
          el('blockquote',kind==='primer'?'sak emesh tsa nod, eshmil nu?':'sak minel tsa nod, eshmil nu?'),
          el('p',kind==='primer'?'처음 뵙겠습니다. 안녕하세요?':'저도 처음 뵙겠습니다. 안녕하세요?'),
          el('p','송준현','author'));
        listing=leaf('차례');
        listing.append(el('h1','차례'));
      }
      // Preserve tables and keep a heading with the following paragraph.
      function reading(a,label){
        leaf(label,'chapter');addTitle(label);
        const queue=[...a.querySelector('.prose').children];
        let pending=null;
        for(const item of queue){
          if(item.tagName==='H2'){pending=item;continue}
          if(pending)box.append(pending);
          box.append(item);
          if(box.scrollHeight>box.clientHeight+1) {
            item.remove();pending?.remove();
            leaf(label+'　·　계속','chapter');
            if(pending)box.append(pending);
            box.append(item);
          }
          if(pending)terms.push([pending.textContent,n]);
          pending=null;
        }
      }
      function indexLine(row,where){
        const [label,num]=row;
        const a=el('a',label,'item');a.href='#p'+num;a.append(el('b',String(num)));
        where.append(a);
      }
      for(const a of articles){
        const h=a.querySelector('h1').textContent;
        const {chapter,unit,book,review}=a.dataset;
        if(kind==='parallel'){
          for(const scene of a.querySelectorAll('.ld-spread')){
            leaf(h,'parallel');
            box.append(el('h1',scene.querySelector('h2').textContent));
            box.append(el('p','오른쪽 열부터 위에서 아래로 읽습니다.','direction'));
            const rows=el('div','','lines-of-dialogue');
            for(const turn of scene.querySelectorAll('.ld-turn')){
              const row=el('div','','ld-turn');
              const line=el('div');
              line.append(turn.querySelector('b'),turn.querySelector('.ld-original'),turn.querySelector('.ld-ko'));
              row.append(line,turn.querySelector('.ld-ink'));
              rows.append(row);
            }
            box.append(rows);
            let size=40;
            while((rows.scrollHeight>rows.clientHeight+1||rows.scrollWidth>rows.clientWidth+1)&&size>21){
              rows.style.setProperty('--size',--size+'px');
            }
            if(rows.scrollHeight>rows.clientHeight+1||rows.scrollWidth>rows.clientWidth+1)
              throw Error('Check dialogue boundaries on page '+n+' '+rows.scrollHeight+'x'+rows.scrollWidth);
          }
        }else if(book==='sheet'){
          let i=0;
          for(const item of [...a.querySelector('.prose').children]){
            if(item.tagName==='H2'){
              leaf('부록 B　·　문법 요약','summary');
              if(!i++)toc.push(['부록 B　문법 요약',n]);
            }
            if(i)box.append(item);
          }
          if(i!==4) throw Error('Expected four reference sheets');
        }else if(book==='words'){
          const entries=[...a.querySelectorAll('.ld-entry')];
          const columns=2,perColumn=31;
          for(let j=0;j<entries.length;j+=columns*perColumn){
            const chunk=entries.slice(j,j+columns*perColumn);
            const word=e=>e.querySelector('strong').textContent;
            leaf('부록 A　·　'+word(chunk[0])+' — '+word(chunk.at(-1)),'lex');
            if(!j)toc.push(['부록 A　어휘집',n]);
            const row=el('div','','cols');box.append(row);
            for(let k=0;k<columns;k++){
              const col=el('div');row.append(col);
              for(const item of chunk.slice(k*perColumn,(k+1)*perColumn)){
                const line=el('div','','term');
                const type=item.querySelector('small').textContent;
                line.append(el('b',word(item)),el('span',item.querySelector('summary span').textContent));
                if(type)line.firstChild.append(el('small',' '+type));
                col.append(line);
              }
            }
          }
        }else if(chapter||book==='sounds'){
          reading(a,chapter?'제'+chapter+'장　'+(chapter==='3'?'명사와 대명사':h):'준비학습　'+h);
        }else if(unit||review){
          a.querySelectorAll('.ld-links,.ld-next,.ld-link,.ld-download').forEach(e=>e.remove());
          if(unit){
            leaf(h,'first');
            addTitle(h);
            box.append(a.querySelector('.ld-title>p:not(.ld-kicker)'),a.querySelector('.ld-goal'));
            box.append(el('h3','먼저 읽기'),el('p','번역을 보기 전에 대화를 소리 내어 읽고 화자가 바뀔 때의 표현을 찾아보세요.'));
            for(const row of a.querySelectorAll('.ld-turn')){
              const line=el('div','','bare');
              line.append(row.querySelector('b').cloneNode(true),el('span',row.querySelector('.ld-original').textContent));
              box.append(line);
            }
            for(const [idx,s] of [...a.querySelectorAll('.ld-spread')].entries()){
              leaf(h+'　/　장면 '+(idx+1),'lesson');
              const glosses=[];
              for(const row of s.querySelectorAll('.ld-turn')){
                const details=row.querySelector('.ld-gloss');
                const group=el('div','','analysis');
                group.append(el('b',row.querySelector('b').textContent+'　'+row.querySelector('.ld-original').textContent),
                  details.querySelector('dl'));
                details.remove();glosses.push(group);
              }
              box.append(s);
              leaf(h+'　/　장면 '+(idx+1),'glossary');
              box.append(el('h2','낱말 풀이　·　'+s.querySelector('h2').textContent.replace(/^장면 \d/,'')),...glosses);
            }
            leaf(h,'study');box.append(a.querySelector('.ld-usage'),a.querySelector('.ld-vocab'));
            leaf(h,'tasks');
          }else{
            leaf(h,'tasks');addTitle(h);box.append(a.querySelector('.ld-lead'));
          }
          const key=el('div','','answer'); key.append(el('h3',h));
          for(const [j,e] of [...a.querySelectorAll('.ld-exercise')].entries()){
            key.append(el('p',(j+1)+'.　'+e.querySelector('details p').textContent));
            e.querySelector('details').remove();
          }
          answers.push(key);box.append(a.querySelector('.ld-practice'));
          if(unit){
            leaf(h,'writing');
            const task=a.querySelector('.ld-task');
            key.append(el('p','읽기와 쓰기　'+task.querySelector('.ld-model').textContent+'　'+task.querySelector('details p:last-child').textContent));
            task.querySelector('details').replaceWith(el('div','','lines'));
            box.append(task,el('h3','다시 볼 낱말'),el('p','본문 어휘에서 낱말 세 개를 골라 대사에 나온 꼴과 원형, 뜻을 적으세요.'),el('div','','lines little'));
          }
        }
      }
      if(kind==='grammar'){
        leaf('문법 색인','register');addTitle('문법 색인');
        terms.sort((a,b)=>a[0].localeCompare(b[0],'ko')).forEach(t=>indexLine(t,box));
      }
      if(answers.length){
        answers.forEach((a,i)=>{
          if(i%2===0)leaf('연습문제 해답과 해설','key');
          if(!i)toc.push(['해답과 해설',n]);
          box.append(a);
        });
      }
      if(listing){
        toc.forEach(t=>indexLine(t,listing));
        listing.append(el('p',kind==='primer'?'각 과는 세 장면으로 나뉩니다. 해석을 가리고 먼저 읽은 다음, 옆 사람과 화자를 바꾸어 읽어 보세요. 문제를 푼 뒤 권말에서 해설과 예시 답안을 확인하세요.':'각 예문에 붙은 과와 두 자리 번호는 『첫걸음』의 대사를 가리킵니다. 붙임표는 설명을 위해 형태를 나누어 표시할 때에도 씁니다.','note'));
      }
      await document.fonts.ready;
      for(const plate of document.querySelectorAll('.glossary .page')){
        if(plate.scrollHeight>plate.clientHeight+1) continue;
        const space=plate.getBoundingClientRect().bottom-plate.lastChild.getBoundingClientRect().bottom;
        if(space>210){
          const note=el('div','','memo');
          note.append(el('h3','다시 쓰기'),el('p','한 대사를 고르고 낱말 풀이만 보며 원문을 다시 써 보세요.'));
          const ruled=el('div','','lines');
          ruled.style.height=Math.floor((space-140)/42)*42+'px';
          note.append(ruled);plate.append(note);
        }
      }
      const all=[...document.querySelectorAll('.page')];
      for(const p of all)fit(p);
      await document.fonts.ready;
      const overflow=all.filter(p=>p.scrollHeight>p.clientHeight+1||p.scrollWidth>p.clientWidth+1)
        .map(p=>[p.id,p.parentElement.querySelector('header').textContent,p.scrollHeight-p.clientHeight,p.scrollWidth-p.clientWidth]);
      return {count:n,overflow,turns:document.querySelectorAll('.ld-turn').length,
        entries:document.querySelectorAll('.term').length,tasks:document.querySelectorAll('.ld-task').length,questions:document.querySelectorAll('.ld-exercise').length};
    },{kind,sources});
    console.log(kind,stats);
    if(kind==='parallel'&&(stats.turns!==209||stats.count!==48))throw Error('Incomplete dialogue book');
    if(stats.overflow.length)throw Error('Check page boundaries in '+kind);
    await page.pdf({path:'dist/lardarath/'+kind+'.pdf',preferCSSPageSize:true,printBackground:true,outline:true,tagged:true});
    await page.close();
  }
} finally {await browser.close()}
