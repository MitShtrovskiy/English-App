// Работа с английским текстом: токены, предложения, базовые формы слов.

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const WORD_RE = /[A-Za-z]+(?:['’][A-Za-z]+)*/g;

// Разбивает текст на куски: { t: текст, w: true для слова }
export function tokenize(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(WORD_RE)) {
    if (m.index > last) out.push({ t: text.slice(last, m.index), w: false });
    out.push({ t: m[0], w: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ t: text.slice(last), w: false });
  return out;
}

export function words(text) {
  return (text.match(WORD_RE) || []);
}

// Нормализация: нижний регистр, прямой апостроф, без притяжательного 's
export function norm(word) {
  let w = word.toLowerCase().replace(/’/g, "'");
  if (/'s$/.test(w) && w.length > 3) w = w.slice(0, -2);
  if (/s'$/.test(w)) w = w.slice(0, -1);
  return w;
}

// Неправильные формы: форма -> базовая
const IRREGULAR_LIST = `
was,were,been,am,is,are:be|had,has:have|did,does,done:do|went,gone,goes:go|said,says:say|made:make|took,taken:take
came:come|saw,seen:see|knew,known:know|got,gotten:get|gave,given:give|found:find|thought:think|told:tell|became:become
left:leave|felt:feel|brought:bring|began,begun:begin|kept:keep|held:hold|wrote,written:write|stood:stand|heard:hear
let:let|meant:mean|met:meet|ran:run|paid:pay|sat:sit|spoke,spoken:speak|lay,lain:lie|led:lead|grew,grown:grow
lost:lose|fell,fallen:fall|sent:send|built:build|understood:understand|drew,drawn:draw|broke,broken:break|spent:spend
rose,risen:rise|drove,driven:drive|bought:buy|wore,worn:wear|chose,chosen:choose|sought:seek|threw,thrown:throw
caught:catch|dealt:deal|won:win|forgot,forgotten:forget|fought:fight|taught:teach|ate,eaten:eat|sold:sell|flew,flown:fly
hid,hidden:hide|slept:sleep|bit,bitten:bite|hung:hang|shot:shoot|struck:strike|swore,sworn:swear|sang,sung:sing
sank,sunk:sink|shook,shaken:shake|stole,stolen:steal|woke,woken:wake|froze,frozen:freeze|rode,ridden:ride|forgave,forgiven:forgive
fed:feed|fled:flee|bled:bleed|bent:bend|lit:light|dug:dig|swam,swum:swim|blew,blown:blow|drank,drunk:drink|hit:hit
beat,beaten:beat|bore,born,borne:bear|tore,torn:tear|stuck:stick|sprang,sprung:spring|shone:shine|slid:slide|spun:spin
men:man|women:woman|children:child|people:person|feet:foot|teeth:tooth|mice:mouse|geese:goose|lives:life|wives:wife
knives:knife|wolves:wolf|leaves:leaf|halves:half|selves:self|themselves:themselves|shelves:shelf|thieves:thief
better,best:good|worse,worst:bad|further,furthest,farther,farthest:far|less,least:little|more,most:more
shoes:shoe|toes:toe|eyes:eye|dying:die|lying:lie|tying:tie|ties:tie|dies:die|lies:lie
changed,changing,changes:change|created,creating:create|arranged,arranging:arrange|used,using:use|seeing:see
`;
const IRREGULAR = new Map();
for (const group of IRREGULAR_LIST.trim().split(/[|\n]/)) {
  const [forms, base] = group.trim().split(':');
  if (!forms || !base) continue;
  for (const f of forms.split(',')) IRREGULAR.set(f.trim(), base.trim());
}

// Слова, которые не надо обрезать по правилам
const KEEP = new Set(('this,his,its,is,was,has,does,yes,us,thus,plus,bus,gas,less,news,series,species,always,perhaps,' +
  'during,nothing,something,anything,everything,thing,king,ring,sing,bring,spring,string,morning,evening,ceiling,' +
  'need,feed,seed,speed,indeed,bed,red,shed,wed,led,fed,hundred,naked,wicked,sacred,beloved,ago,also,anyway,sometimes,' +
  'besides,unless,whereas,towards,afterwards,upstairs,downstairs,pants,glasses,clothes,thanks,ourselves,yourself,yourselves').split(','));

const VOWEL = /[aeiouy]/;
function needsE(stem) {
  // loved->love, danced->dance, realized->realize, judged->judge
  if (/(v|c|z|iz|ys)$/.test(stem)) return true;
  if (/[^n]g$/.test(stem)) return true;
  // troubled->trouble, handled->handle
  if (/(bl|pl|tl|dl|gl|kl|zl|cl)$/.test(stem)) return true;
  // translated->translate, pictured->picture
  if (/[^aeiou]at$/.test(stem) && stem.length >= 5) return true;
  if (/[^aeiou]ur$/.test(stem)) return true;
  // один слог «согласная-гласная-согласная»: hoped->hope, liked->like, making->make
  if (/^[^aeiou]*[aeiou][^aeiouwxy]$/.test(stem)) return true;
  return false;
}
function undouble(stem) {
  // stopped -> stop, running -> run (кроме ll, ss, ff, zz)
  const m = stem.match(/([b-df-hj-np-tv-z])\1$/);
  if (m && !/(ll|ss|ff|zz)$/.test(stem)) return stem.slice(0, -1);
  return null;
}

// Наиболее вероятная базовая форма
export function lemma(word) {
  const w = norm(word);
  if (IRREGULAR.has(w)) return IRREGULAR.get(w);
  if (w.length <= 3 || KEEP.has(w) || w.includes("'")) return w;
  if (/ies$/.test(w) && w.length > 4) return w.slice(0, -3) + 'y';
  if (/(ss|us|is|ous)$/.test(w)) return w;
  if (/(sses|shes|ches|xes|zes)$/.test(w)) return w.slice(0, -2);
  if (/oes$/.test(w)) return w.slice(0, -2);
  if (/s$/.test(w) && !/ss$/.test(w)) return w.slice(0, -1);
  if (/ied$/.test(w)) return w.slice(0, -3) + 'y';
  if (/eed$/.test(w)) return w;
  if (/ed$/.test(w) && w.length > 4) {
    const stem = w.slice(0, -2);
    if (!VOWEL.test(stem)) return w;
    const u = undouble(stem);
    if (u) return u;
    if (/e$/.test(stem)) return stem;
    return needsE(stem) ? stem + 'e' : stem;
  }
  if (/ing$/.test(w) && w.length > 5) {
    const stem = w.slice(0, -3);
    if (!VOWEL.test(stem)) return w;
    const u = undouble(stem);
    if (u) return u;
    return needsE(stem) ? stem + 'e' : stem;
  }
  return w;
}

// Все правдоподобные базовые формы (для подсветки и выбора в карточке)
export function candidates(word) {
  const w = norm(word);
  const set = new Set([w, lemma(w)]);
  if (IRREGULAR.has(w)) set.add(IRREGULAR.get(w));
  const add = s => { if (s && s.length >= 3) set.add(s); };
  if (!KEEP.has(w) && !w.includes("'")) {
    if (/s$/.test(w) && !/ss$/.test(w)) add(w.slice(0, -1));
    if (/es$/.test(w)) add(w.slice(0, -2));
    if (/ies$/.test(w)) add(w.slice(0, -3) + 'y');
    if (/ed$/.test(w)) { const s = w.slice(0, -2); add(s); add(s + 'e'); add(undouble(s)); }
    if (/ied$/.test(w)) add(w.slice(0, -3) + 'y');
    if (/ing$/.test(w)) { const s = w.slice(0, -3); add(s); add(s + 'e'); add(undouble(s)); }
    if (/er$/.test(w)) { const s = w.slice(0, -2); add(s); add(undouble(s)); }
    if (/est$/.test(w)) { const s = w.slice(0, -3); add(s); add(undouble(s)); }
    if (/ly$/.test(w)) add(w.slice(0, -2));
  }
  return [...set];
}

// Разбивка абзаца на предложения
const ABBR = /(\b(Mr|Mrs|Ms|Dr|St|Jr|Sr|Mt|vs|etc|No|Prof|Capt|Col|Gen|Lt|Sgt|i\.e|e\.g)\.|^(chapter|part|book|volume)\s+[IVXLC\d]+\.)$/i;
export function sentences(text) {
  const parts = text.split(/(?<=[.!?…]["”’')\]]*)\s+(?=["“‘'(\[]?[A-Z0-9])/);
  const out = [];
  for (const p of parts) {
    if (out.length && ABBR.test(out[out.length - 1])) out[out.length - 1] += ' ' + p;
    else out.push(p);
  }
  return out.filter(s => s.trim());
}

// Предложение, в котором стоит слово (для контекста из длинной реплики)
export function sentenceAround(text, wordIndexInText) {
  let pos = 0;
  for (const s of sentences(text)) {
    const start = text.indexOf(s, pos);
    const end = start + s.length;
    if (wordIndexInText >= start && wordIndexInText <= end) return s.trim();
    pos = end;
  }
  return text.trim();
}

export function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }

export function plural(n, one, few, many) {
  const n10 = n % 10, n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return one;
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
  return many;
}

export function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0'), ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function today(d = new Date()) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
