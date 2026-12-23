// Прокси для приложения Anime English (Cloudflare Worker).
// 1) /?url=<адрес>        — каталог и книги Project Gutenberg (только разрешённые сайты)
// 2) /yt/captions?v=<id>  — английские субтитры видео YouTube
// 3) /yt/playlist?list=<id> — название и список видео плейлиста

const ALLOWED_HOSTS = [
  'gutendex.com',
  'www.gutenberg.org',
  'gutenberg.org',
  'aleph.gutenberg.org',
  'gutenberg.pglaf.org',
  'standardebooks.org',
];

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Max-Age': '86400',
};

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (request.method !== 'GET' && request.method !== 'HEAD') return text('Only GET', 405);
    const u = new URL(request.url);
    try {
      if (u.pathname === '/yt/captions') return json(await ytCaptions(u.searchParams.get('v'), u.searchParams.get('lang') || 'en'));
      if (u.pathname === '/yt/playlist') return json(await ytPlaylist(u.searchParams.get('list')));
    } catch (e) {
      return json({ error: String(e && e.message || e) }, 502);
    }
    return proxy(u.searchParams.get('url'));
  },
};

// ===== Простой прокси для книг =====
async function proxy(target) {
  if (!target) return text('Anime English proxy is working. Pass ?url=', 200);
  let url;
  try { url = new URL(target); } catch (e) { return text('Bad url', 400); }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return text('Bad protocol', 400);
  if (!ALLOWED_HOSTS.includes(url.hostname)) return text('Host not allowed: ' + url.hostname, 403);
  const upstream = await fetch(url.toString(), {
    headers: { 'User-Agent': 'Mozilla/5.0 (AnimeEnglish personal reader)' },
    redirect: 'follow',
    cf: { cacheTtl: 86400, cacheEverything: true },
  });
  const finalHost = new URL(upstream.url || url.toString()).hostname;
  if (!ALLOWED_HOSTS.includes(finalHost)) return text('Redirected to a host that is not allowed', 403);
  const headers = new Headers(CORS);
  const type = upstream.headers.get('content-type');
  if (type) headers.set('Content-Type', type);
  headers.set('Cache-Control', 'public, max-age=86400');
  return new Response(upstream.body, { status: upstream.status, headers });
}

// ===== YouTube: субтитры =====
// Клиенты приложений YouTube: их ссылки на субтитры пока работают без «proof of origin» токена.
const CLIENTS = [
  { name: 'ANDROID', id: '3', version: '20.10.38', ua: 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip', extra: { androidSdkVersion: 34, osName: 'Android', osVersion: '14' } },
  { name: 'ANDROID_VR', id: '28', version: '1.62.27', ua: 'com.google.android.apps.youtube.vr.oculus/1.62.27 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip', extra: { androidSdkVersion: 32, osName: 'Android', osVersion: '12L' } },
  { name: 'IOS', id: '5', version: '20.10.4', ua: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)', extra: { deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.3.2.22D82' } },
];

async function ytCaptions(videoId, lang) {
  if (!/^[\w-]{11}$/.test(videoId || '')) throw new Error('Bad video id');
  const problems = [];
  for (const c of CLIENTS) {
    try {
      const r = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json', 'User-Agent': c.ua,
          'X-YouTube-Client-Name': c.id, 'X-YouTube-Client-Version': c.version,
          'Accept-Language': 'en-US,en;q=0.9',
        },
        body: JSON.stringify({ context: { client: { clientName: c.name, clientVersion: c.version, hl: 'en', gl: 'US', ...c.extra } }, videoId, contentCheckOk: true, racyCheckOk: true }),
      });
      if (!r.ok) { problems.push(`${c.name}: HTTP ${r.status}`); continue; }
      const j = await r.json();
      const st = j.playabilityStatus || {};
      const tracks = (j.captions && j.captions.playerCaptionsTracklistRenderer && j.captions.playerCaptionsTracklistRenderer.captionTracks) || [];
      if (!tracks.length) { problems.push(`${c.name}: ${st.status && st.status !== 'OK' ? (st.reason || st.status) : 'нет субтитров'}`); continue; }
      const isLang = t => (t.languageCode || '').toLowerCase().split('-')[0] === lang;
      const pick = tracks.find(t => isLang(t) && t.kind !== 'asr') || tracks.find(t => isLang(t)) || null;
      if (!pick) { problems.push(`${c.name}: нет английских субтитров`); continue; }
      const url = pick.baseUrl.replace(/&fmt=[^&]*/g, '') + '&fmt=json3';
      const cr = await fetch(url, { headers: { 'User-Agent': c.ua, 'Accept-Language': 'en-US,en;q=0.9' } });
      const body = cr.ok ? await cr.text() : '';
      if (!body) { problems.push(`${c.name}: пустые субтитры (${cr.status})`); continue; }
      const cues = parseJson3(body);
      if (!cues.length) { problems.push(`${c.name}: не разобрал субтитры`); continue; }
      const vd = j.videoDetails || {};
      return { cues, lang: pick.languageCode, kind: pick.kind === 'asr' ? 'asr' : 'manual', title: vd.title || '', duration: +vd.lengthSeconds || 0, via: c.name };
    } catch (e) {
      problems.push(`${c.name}: ${e.message}`);
    }
  }
  return { error: 'YouTube не отдал субтитры (' + problems.join('; ') + ')' };
}

function parseJson3(body) {
  let data;
  try { data = JSON.parse(body); } catch (e) { return []; }
  const out = [];
  for (const ev of data.events || []) {
    if (!ev.segs) continue;
    const t = ev.segs.map(s => s.utf8 || '').join('').replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
    if (!t || /^\[[^\]]*\]$/.test(t)) continue; // [Music], [Applause]
    const s = (ev.tStartMs || 0) / 1000;
    const e = s + (ev.dDurationMs || 2000) / 1000;
    out.push({ s: Math.round(s * 1000) / 1000, e: Math.round(e * 1000) / 1000, text: t });
  }
  out.sort((a, b) => a.s - b.s);
  for (let i = 0; i < out.length - 1; i++) if (out[i].e > out[i + 1].s) out[i].e = out[i + 1].s;
  return out;
}

// ===== YouTube: плейлист =====
async function ytPlaylist(listId) {
  if (!/^[\w-]{10,64}$/.test(listId || '')) throw new Error('Bad playlist id');
  try {
    const r = await fetch(`https://www.youtube.com/playlist?list=${listId}&hl=en`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        'Accept-Language': 'en-US,en;q=0.9',
        'Cookie': 'CONSENT=YES+1; SOCS=CAI',
      },
    });
    const html = await r.text();
    const m = html.match(/var ytInitialData\s*=\s*(\{.+?\});\s*<\/script>/s) || html.match(/ytInitialData"\]\s*=\s*(\{.+?\});/s);
    if (m) {
      const data = JSON.parse(m[1]);
      const videos = [];
      const seen = new Set();
      walk(data, o => {
        if (o.playlistVideoRenderer) {
          const v = o.playlistVideoRenderer;
          if (v.videoId && !seen.has(v.videoId)) { seen.add(v.videoId); videos.push({ id: v.videoId, title: runs(v.title) }); }
        }
      });
      let title = '';
      walk(data, o => { if (!title && o.playlistMetadataRenderer) title = o.playlistMetadataRenderer.title || ''; });
      if (videos.length) return { title, videos, via: 'page' };
    }
  } catch (e) { /* запасной путь ниже */ }
  // RSS: только последние 15 видео, зато надёжно
  const r = await fetch(`https://www.youtube.com/feeds/videos.xml?playlist_id=${listId}`);
  const xml = await r.text();
  const title = (xml.match(/<title>([^<]*)<\/title>/) || [])[1] || '';
  const videos = [...xml.matchAll(/<entry>[\s\S]*?<yt:videoId>([\w-]{11})<\/yt:videoId>[\s\S]*?<title>([^<]*)<\/title>/g)]
    .map(m => ({ id: m[1], title: decode(m[2]) })).reverse();
  return { title: decode(title), videos, via: 'rss' };
}

function walk(o, fn) {
  if (!o || typeof o !== 'object') return;
  fn(o);
  for (const k in o) walk(o[k], fn);
}
function runs(t) { return t ? (t.simpleText || (t.runs || []).map(r => r.text).join('')) : ''; }
function decode(s) { return s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>'); }

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': obj.error ? 'no-store' : 'public, max-age=3600' } });
}
function text(body, status) {
  return new Response(body, { status, headers: { ...CORS, 'Content-Type': 'text/plain; charset=utf-8' } });
}
