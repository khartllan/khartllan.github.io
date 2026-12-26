import vocabulary from '../../content/인공어/고대 라르다라쓰어/vocabulary.json';
import { documents, childrenOf, type Document } from './documents';

export const root = '인공어/고대-라르다라쓰어';
export const url = '/' + root + '/';
export const parts = ['사람과 사물','수량과 사건','의도와 사회적 교류','복합적인 의미와 서술'];
export interface Turn { id:string; speaker:string; gloss:string[]; say:string; translation:string }
export interface Lesson {
  unit?: number; review?: number; chapter?: number; topic?: string;
  book?: 'primer'|'grammar'|'sheet'|'words'|'sounds'|'home';
  goal: string; setting: string; question: string;
  scenes: {label:string; rule:string; guide:string; turns:Turn[]; contrast:[string,string][]}[];
  task?: {title:string; prompt:string; model:string; why:string};
  practice: [string,string][]; focus: string[]; extra: string[]; see: number[];
}
export const meta = (doc:Document) => doc.markdown.frontmatter as unknown as Lesson;
const text = documents.filter(d => d.slug.startsWith(root+'/'));
const at = (name:string) => text.find(d => d.href===url+name)!;
export const lessons = childrenOf(root+'/첫걸음');
export const units = lessons.filter(d=>meta(d).unit);
export const chapters = text.filter(d=>meta(d).chapter).sort((a,b)=>meta(a).chapter!-meta(b).chapter!);
export const primer = [at('첫걸음/'),at('발음-체계'),...lessons,at('단어장'),at('문법-요약')];
export const grammar = [at('문법/'),...chapters];
export const norm = (word:string) => word.normalize('NFC').toLowerCase().replace(/[‘’]/g,"'").replace(/[.,?!]+$/g,'').trim();
export const words = vocabulary.map((v,id)=>({
  ...v, id, forms:v.forms??[], kind:v.kind??'',
  uses: [] as {n:number; id:string; href:string; form:string; gloss:string}[],
  added: [] as number[],
}));
const lookup = new Map<string,typeof words[number]>();
for(const row of words) {
  for(const word of [row.word,...row.forms]) {
    if(lookup.has(norm(word))) throw Error('Duplicate form '+word);
    lookup.set(norm(word),row);
  }
}
export function entry(form:string) {
  const row = lookup.get(norm(form));
  if(!row) throw Error('Unknown form '+form);
  return row;
}
export function query(form:string,from?:string) {
  return url+'단어장?q='+encodeURIComponent(norm(form))+(from?'&from='+from:'')+'#w'+entry(form).id;
}
export const turns = new Map<string,Turn>();
for(const d of units) {
  const l=meta(d);
  for(const t of l.scenes.flatMap(s=>s.turns)) {
    if(turns.has(t.id)) throw Error('Duplicate turn '+t.id);
    turns.set(t.id,t);
    const tokens=t.say.split(/\s+/);
    if(tokens.length!==t.gloss.length) throw Error('Gloss mismatch '+t.id);
    for(const [i,form] of tokens.entries()) {
      const row=entry(form);
      if(!row.uses.some(u=>u.id===t.id&&norm(u.form)===norm(form)))
        row.uses.push({gloss:t.gloss[i],n:l.unit!,id:t.id,href:d.href+'#t'+t.id,form:form.replace(/[.,?!]+$/g,'')});
    }
  }
  for(const x of l.extra) {
    if(entry(x).uses.some(u=>u.n===l.unit)) throw Error('Not extra: '+x);
    entry(x).added.push(l.unit!);
  }
}
// Front matter is the single source of the interactive exercises and dialogue.
export function searchable(d:Document) {
  if(!d.slug.startsWith(root+'/'))return '';
  const l=meta(d);
  if(l.book==='words')return words.map(w=>[w.word,w.meaning,w.kind,...w.forms].join(' ')).join(' ');
  return [...Object.values(l.task??{}),l.goal,l.question,l.setting,l.topic,...(l.scenes??[]).flatMap(s=>[
    s.label,s.rule,s.guide,...s.contrast.flat(),...s.turns.flatMap(t=>[t.speaker,t.say,t.translation])
  ]),...(l.extra??[]),...(l.practice??[]).flat()].join(' ');
}
