// Прокси для приложения Anime English (Cloudflare Worker).
// Пропускает запросы только к нужным сайтам и добавляет заголовки CORS,
// чтобы приложение на iPhone могло загрузить каталог и книги Project Gutenberg.
// Использование: https://<твой-воркер>.workers.dev/?url=<адрес>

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

    const target = new URL(request.url).searchParams.get('url');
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

    // после редиректов проверяем, что остались на разрешённом сайте
    const finalHost = new URL(upstream.url || url.toString()).hostname;
    if (!ALLOWED_HOSTS.includes(finalHost)) return text('Redirected to a host that is not allowed', 403);

    const headers = new Headers(CORS);
    const type = upstream.headers.get('content-type');
    if (type) headers.set('Content-Type', type);
    headers.set('Cache-Control', 'public, max-age=86400');
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};

function text(body, status) {
  return new Response(body, { status, headers: { ...CORS, 'Content-Type': 'text/plain; charset=utf-8' } });
}
