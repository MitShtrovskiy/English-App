// Разбор файлов субтитров: SRT, WebVTT, ASS/SSA.

function t2s(t) {
  // 00:01:02,345 | 01:02.345 | 0:01:02.34 (ASS)
  const m = t.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/);
  if (!m) return NaN;
  const h = +(m[1] || 0), mi = +m[2], s = +m[3];
  const frac = m[4] ? +('0.' + m[4]) : 0;
  return h * 3600 + mi * 60 + s + frac;
}

function cleanText(s) {
  return s
    .replace(/<[^>]+>/g, '')          // <i>, <font> ...
    .replace(/\{[^}]*\}/g, '')        // {\an8} и прочие теги ASS
    .replace(/\\[Nn]/g, ' ')
    .replace(/\\h/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/^[-–—]\s*/gm, '— ')     // реплики разных персонажей
    .replace(/\s*\n\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function parseSrtVtt(text) {
  const cues = [];
  const blocks = text.replace(/\r/g, '').split(/\n{2,}/);
  for (const b of blocks) {
    const lines = b.split('\n').filter(l => l.trim() !== '');
    const ti = lines.findIndex(l => l.includes('-->'));
    if (ti < 0) continue;
    const [a, rest] = lines[ti].split('-->');
    const s = t2s(a), e = t2s(rest.trim().split(/\s+/)[0]);
    const body = cleanText(lines.slice(ti + 1).join('\n'));
    if (!isNaN(s) && !isNaN(e) && body) cues.push({ s, e, text: body });
  }
  return cues;
}

function parseAss(text) {
  const cues = [];
  let fmt = null;
  let inEvents = false;
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    if (/^\[events\]/i.test(line)) { inEvents = true; continue; }
    if (/^\[/.test(line)) { inEvents = false; continue; }
    if (!inEvents) continue;
    if (/^format:/i.test(line)) { fmt = line.slice(7).split(',').map(x => x.trim().toLowerCase()); continue; }
    if (!/^dialogue:/i.test(line) || !fmt) continue;
    const parts = line.slice(9).split(',');
    const fields = parts.slice(0, fmt.length - 1);
    fields.push(parts.slice(fmt.length - 1).join(','));
    const get = k => (fields[fmt.indexOf(k)] || '').trim();
    const style = get('style').toLowerCase();
    if (/(sign|karaoke|song|title|^op$|^ed$|^op[\s_-]|^ed[\s_-])/.test(style) && !/(default|main|dialog)/.test(style)) continue;
    const s = t2s(get('start')), e = t2s(get('end'));
    const body = cleanText(get('text'));
    if (!isNaN(s) && !isNaN(e) && body) cues.push({ s, e, text: body });
  }
  return cues;
}

export function parseSubtitles(text, fileName = '') {
  const isAss = /\.(ass|ssa)$/i.test(fileName) || /^\s*\[script info\]/i.test(text);
  let cues = isAss ? parseAss(text) : parseSrtVtt(text.replace(/^\uFEFF?WEBVTT[^\n]*\n/, ''));
  cues.sort((a, b) => a.s - b.s);
  // склеиваем одинаковые соседние реплики (бывает в ASS)
  const out = [];
  for (const c of cues) {
    const last = out[out.length - 1];
    if (last && last.text === c.text && c.s - last.e < 0.3) { last.e = Math.max(last.e, c.e); continue; }
    out.push({ s: Math.round(c.s * 1000) / 1000, e: Math.round(c.e * 1000) / 1000, text: c.text });
  }
  return out;
}
