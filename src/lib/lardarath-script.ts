import chart from '../../content/인공어/고대 라르다라쓰어/script.json';

// The 2.0 chart reserves a 16-codepoint row per consonant. Index 0 on
// either axis means that half of the cell is empty. Signs have variable advances.
const symbols = [...chart.consonants, ...chart.vowels].sort((a,b) => b.length - a.length);
const marks = new Map(Object.entries(chart.marks));
const readings = new Map(Object.entries(chart.readings));
const advances = new Map(Object.values(chart.marks).map(([code,h]) => [code,h]));
const normalize = (s:string) => s.trim().toLowerCase().replace(/[‘’ʼʔ]/gu,"'");
const sign = (key:string) => {
  const mark = marks.get(key);
  if (!mark) throw Error('Unknown Lardarath sign '+key);
  return String.fromCharCode(mark[0]);
};

function soundCells(root:string) {
  let result = '';
  for (const part of root.split('-')) {
    if (part === 'ø') continue;
    let pending = 0;
    for (let i=0;i<part.length;) {
      const symbol = symbols.find(s=>part.startsWith(s,i));
      if (!symbol) throw Error('Unknown Lardarath spelling '+root);
      const consonant = chart.consonants.indexOf(symbol)+1;
      const vowel = chart.vowels.indexOf(symbol)+1;
      if (pending || vowel) result += String.fromCharCode(0xe000 + 16*pending + vowel);
      pending = consonant;
      i += symbol.length;
    }
    if (pending) result += String.fromCharCode(0xe000 + 16*pending);
  }
  return result;
}

function word(text:string) {
  const key = normalize(text);
  const form = readings.get(key);
  // No guessing from the last few letters of an unknown form.
  if (!form) return soundCells(key);
  const [root,tail] = form.split('[');
  const signs = tail.slice(0,-1).split(',');
  const head = chart.top.includes(signs[0]) ? sign(signs.shift()!) : '';
  return head + soundCells(root) + signs.map(sign).join('');
}

export function transcribe(text:string, limit=5400) {
  const columns:string[]=[];
  let line='', height=0;
  for (const token of text.trim().split(/\s+/)) {
    const end = token.match(/[.,!?]+$/)?.[0] ?? '';
    const body = token.slice(0,token.length-end.length);
    const written = word(body) + [...end].map(sign).join('');
    if (!written) throw Error('Empty Lardarath word in '+text);
    const advance = [...written].reduce((h,c)=>h+(advances.get(c.charCodeAt(0))??480),0);
    if (line && height+330+advance>limit) {
      columns.push(line);
      line=''; height=0;
    }
    if (line) { line+=' '; height+=330; }
    line+=written; height+=advance;
  }
  columns.push(line);
  return columns.join('\n');
}

// Only extract Roman examples from course fields, never URLs, IPA or Korean
// text. A detached ending (e.g. -at) has no unambiguous grammatical reading.
export function phrases(text:string) {
  const results:string[]=[];
  const token = /[‘'’]?[a-zA-Z]+(?:['’‘][a-zA-Z]+|-[‘'’]?[a-zA-ZØ]+)*[-']?[.?!,]?/.source;
  const pattern=new RegExp(`(?<![a-zA-Z’'-])${token}(?: +${token})*`,'gu');
  for (const match of text.matchAll(pattern)) {
    const phrase=match[0].replace(/,$/,'');
    if (!/[xX]|(?<!d)j|c(?!h)/i.test(phrase) && !/^[A-Z]$/.test(phrase))
      results.push(phrase);
  }
  return [...new Set(results)];
}

// The authored prose distinguishes examples with inline code. The case and
// numeral tables also have bare Roman cells. Exclude isolated affixes and Ø.
export function sectionExamples(html:string) {
  const list:string[]=[];
  for (const part of html.matchAll(/<code>([^<]+)<\/code>|<td>([A-Za-z‘’']+)<\/td>/g)) {
    const raw=(part[1]||part[2]).replace(/&#(?:39|x27);/gi,"'").trim();
    if (raw==='‘'||raw==='’') list.push(raw);
    else if (!raw.startsWith('-')) list.push(...phrases(raw.replace(/[\[\]]/g,'')));
  }
  return [...new Set(list)];
}
