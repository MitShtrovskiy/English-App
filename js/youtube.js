// YouTube: плеер, ссылки, плейлисты и субтитры.
import { getSetting } from './db.js';
import { geminiRaw } from './lookup.js';

// ===== Ссылки =====
export function parseYouTubeLink(text) {
  const s = (text || '').trim();
  let url;
  try { url = new URL(/^https?:\/\//.test(s) ? s : 'https://' + s); } catch (e) { return null; }
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  let videoId = null;
  if (host === 'youtu.be') videoId = url.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.searchParams.get('v')) videoId = url.searchParams.get('v');
    else {
      const m = url.pathname.match(/^\/(shorts|embed|live|v)\/([\w-]{11})/);
      if (m) videoId = m[2];
    }
  } else return null;
  const listId = url.searchParams.get('list');
  const t = parseFloat((url.searchParams.get('t') || '0').replace(/s$/, '')) || 0;
  if (videoId && !/^[\w-]{11}$/.test(videoId)) videoId = null;
  // «Mix» и «Watch later» как плейлисты не берём
  const goodList = listId && /^(PL|OL|UU|FL)[\w-]+$/.test(listId) ? listId : null;
  if (!videoId && !goodList) return null;
  return { videoId, listId: goodList, t };
}

export const thumb = id => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

// ===== IFrame API =====
let apiPromise = null;
export function loadYouTubeAPI() {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (!apiPromise) {
    apiPromise = new Promise((resolve, reject) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { if (prev) prev(); resolve(window.YT); };
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = () => { apiPromise = null; reject(new Error('YouTube не загрузился. Проверь интернет')); };
      document.head.appendChild(s);
    });
  }
  return apiPromise;
}

// Список видео плейлиста через невидимый плеер (работает прямо с телефона)
export async function playlistIdsViaPlayer(listId) {
  const YT = await loadYouTubeAPI();
  return new Promise((resolve, reject) => {
    const holder = document.createElement('div');
    holder.style.cssText = 'position:fixed;left:-9999px;top:0;width:200px;height:120px;';
    const inner = document.createElement('div');
    holder.appendChild(inner);
    document.body.appendChild(holder);
    let done = false;
    const finish = (val, err) => {
      if (done) return; done = true;
      try { p.destroy(); } catch (e) { /* */ }
      holder.remove();
      err ? reject(err) : resolve(val);
    };
    const p = new YT.Player(inner, {
      width: 200, height: 120,
      playerVars: { listType: 'playlist', list: listId, playsinline: 1 },
      events: {
        onReady: () => {
          let tries = 0;
          const poll = () => {
            const ids = p.getPlaylist && p.getPlaylist();
            if (ids && ids.length) return finish(ids);
            if (++tries > 30) return finish(null, new Error('Не удалось прочитать плейлист. Он открытый?'));
            setTimeout(poll, 300);
          };
          poll();
        },
        onError: () => finish(null, new Error('YouTube не открыл этот плейлист')),
      },
    });
    setTimeout(() => finish(null, new Error('YouTube не ответил')), 20000);
  });
}

async function proxyBase() {
  return (await getSetting('proxyUrl', '')).replace(/\/+$/, '');
}

// Название и видео плейлиста через прокси (если он настроен)
export async function playlistInfo(listId) {
  const base = await proxyBase();
  if (base) {
    try {
      const r = await fetch(`${base}/yt/playlist?list=${encodeURIComponent(listId)}`);
      if (r.ok) {
        const d = await r.json();
        if (d.videos && d.videos.length) return d;
      }
    } catch (e) { /* дальше — запасной путь */ }
  }
  const ids = await playlistIdsViaPlayer(listId);
  return { title: '', videos: ids.map(id => ({ id, title: '' })) };
}

// ===== Субтитры =====
// 1) через прокси: те же субтитры, что показывает YouTube
export async function captionsViaProxy(videoId) {
  const base = await proxyBase();
  if (!base) throw new Error('NO_PROXY');
  let r;
  try { r = await fetch(`${base}/yt/captions?v=${encodeURIComponent(videoId)}&lang=en`); }
  catch (e) { throw new Error('Прокси не отвечает'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.cues || !d.cues.length) throw new Error(d.error || 'YouTube не отдал субтитры');
  return d;
}

// 2) через Gemini: модель сама слушает видео и пишет субтитры с таймкодами
export async function captionsViaGemini(videoId, onStatus) {
  const prompt = `You are making English subtitles for a language learner.
Transcribe ALL spoken English in this video verbatim (keep the exact words actually spoken, including informal speech), from the beginning to the very end.
Split it into short subtitle lines of at most 12 words, each line a single speaker.
Return ONLY a JSON array, no other text. Each element: {"s": start time in seconds (number, relative to the video start), "text": "the line"}.
Times must be accurate to the second and increase monotonically. Do not translate, do not summarize, do not describe sounds or music.`;
  onStatus && onStatus('Gemini слушает видео…');
  const raw = await geminiRaw({
    contents: [{ role: 'user', parts: [
      { fileData: { fileUri: `https://www.youtube.com/watch?v=${videoId}`, mimeType: 'video/*' } },
      { text: prompt },
    ] }],
    generationConfig: { temperature: 0, responseMimeType: 'application/json', mediaResolution: 'MEDIA_RESOLUTION_LOW', maxOutputTokens: 60000 },
  });
  let arr;
  try { arr = JSON.parse(raw.replace(/^```(?:json)?|```$/g, '').trim()); }
  catch (e) {
    // ответ мог оборваться — берём всё до последнего целого элемента
    const cut = raw.slice(0, raw.lastIndexOf('}') + 1).replace(/^[^[]*\[/, '[') + ']';
    arr = JSON.parse(cut);
  }
  const toSec = v => {
    if (typeof v === 'number') return v;
    const p = String(v).split(':').map(Number);
    return p.reduce((a, b) => a * 60 + b, 0);
  };
  const cues = arr
    .map(x => ({ s: toSec(x.s ?? x.start ?? x.t), text: String(x.text || '').trim() }))
    .filter(x => x.text && isFinite(x.s))
    .sort((a, b) => a.s - b.s);
  for (let i = 0; i < cues.length; i++) {
    const next = cues[i + 1] ? cues[i + 1].s : cues[i].s + 4;
    cues[i].e = Math.max(cues[i].s + 0.8, Math.min(next, cues[i].s + 8));
  }
  if (!cues.length) throw new Error('Gemini не нашёл речь в видео');
  return { cues, kind: 'gemini', lang: 'en' };
}
