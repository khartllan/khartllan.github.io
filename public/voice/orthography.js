// A plain text spelling table can be edited, saved and shared independently
// of the synthesizer. The starter table follows the course pronunciation page.
export const LARDARATH_RULES = `p = p
b = b
t = t
d = d
k = k
g = ɡ
q = q
’ = ʔ
f = f
v = v
s = s
z = z
th = θ
sh = ʃ
kh = x
gh = ɣ
h = h
ts = t͡s
dz = d͡z
ch = t͡ʃ
dj = d͡ʒ
m = m
n = n
gn = ɲ
ng = ŋ
r = ɾ
w = w
l = l
y = j

i = i
e = e
a = a
o = o
u = u
uh = ə
ai = ai̯
au = au̯
oi = oi̯
ou = ou̯
ei = ei̯
eu = eu̯
ia = i̯a
ua = u̯a`

export const LARDARATH_EXAMPLES = [
  { text: 'sak emesh tsa nod, eshmil nu?', ipa: 'sak emeʃ t͡sa nod, eʃmil nu?' },
  { text: 'she-khosh a’el.', ipa: 'ʃe-xoʃ aʔel.' },
  { text: 'lam nu rothalu osaling qu?', ipa: 'lam nu ɾoθalu osaliŋ qu?' },
  { text: 'tsari mughripalat chumas muaqolke.', ipa: 't͡saɾi muɣɾipalat t͡ʃumas mu̯aqolke.' },
]

const spelling = value => value.normalize('NFC').replace(/['‘ʼ]/gu, '’')
const boundary = /[\s.·,!?…|ˈˌ-]/u

function sentence(text) {
  return text
    .replace(/？/gu, '?').replace(/！/gu, '!').replace(/。/gu, '.')
    .replace(/[，、;；:：—–]/gu, ',').replace(/[“”«»"(){}]/gu, ' ')
    .replace(/\s+/gu, ' ').trim()
}

export function normalizeIPA(text) {
  return sentence(text.normalize('NFC'))
    .replace(/^\/(.*)\/$|^\[(.*)\]$/u, '$1$2')
    .replace(/g/gu, 'ɡ').trim()
}

// A caller may pass a model-specific IPA validator. Parsing the table alone
// requires no loaded model, so users can edit even before the first playback.
export function parseRules(source, verifyIPA) {
  if (typeof source !== 'string' || source.length > 32768) {
    throw new Error('표기 규칙은 32,768자 이내의 텍스트로 입력해 주세요.')
  }
  const entries = new Map()
  for (const [index, raw] of source.split(/\r\n?|\n/u).entries()) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const row = index + 1
    const [left, right, extra] = line.split('=')
    const key = spelling(left.trim())
    const ipa = normalizeIPA(right || '')
    if (!key || !ipa || extra !== undefined || /\s/u.test(ipa) ||
        boundary.test(key) || sentence(key) !== key || /[\[\]/#]/u.test(key)) {
      throw new Error(`${row}번째 줄을 ‘sh = ʃ’처럼 표기와 IPA 한 쌍으로 적어 주세요.`)
    }
    if (entries.has(key)) throw new Error(`${row}번째 줄의 ‘${key}’ 표기가 앞에서 이미 쓰였습니다.`)
    if (verifyIPA) {
      try {
        verifyIPA(ipa)
      } catch (error) {
        throw new Error(`${row}번째 줄의 ‘${key}’ 규칙을 확인해 주세요. ${error.message}`)
      }
    }
    entries.set(key, ipa)
  }
  if (!entries.size) throw new Error('표기와 IPA를 한 쌍 이상 입력해 주세요.')
  return [...entries].sort(([a], [b]) => b.length - a.length)
}

export function toIPA(text, rules = LARDARATH_RULES) {
  const entries = parseRules(rules)
  const bySpelling = new Map(entries)
  const lengths = new Set(entries.map(([key]) => key.length))
  const source = sentence(spelling(text))
  let result = ''
  let found = false
  for (let i = 0; i < source.length;) {
    const char = String.fromCodePoint(source.codePointAt(i))
    if (boundary.test(char)) {
      result += char
      i += char.length
      continue
    }
    // Prefer longer matches, and within each length prefer an explicit
    // spelling (e.g. T = tˤ) over a lowercase fallback (t = t).
    let matched = 0
    for (const length of lengths) {
      if (i + length > source.length) continue
      const candidate = source.slice(i, i + length)
      const ipa = bySpelling.get(candidate) ?? bySpelling.get(candidate.toLowerCase())
      if (!ipa) continue
      result += ipa
      matched = length
      break
    }
    if (!matched) {
      const position = [...source.slice(0, i)].length + 1
      throw new Error(`${position}번째 글자 ‘${char}’에 맞는 규칙이 없습니다. 표기나 규칙을 확인해 주세요.`)
    }
    i += matched
    found = true
  }
  if (!found) throw new Error('소리로 바꿀 문장을 입력해 주세요.')
  return result.normalize('NFC')
}
