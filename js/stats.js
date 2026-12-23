// Учёт времени занятий, дневная цель и серия дней подряд.
import { db, getSetting } from './db.js';
import { today } from './text.js';

let lastInteract = 0;
const TICK = 10; // секунд

export function startActivityTracking() {
  const mark = () => { lastInteract = Date.now(); };
  for (const ev of ['pointerdown', 'keydown', 'scroll', 'touchmove']) addEventListener(ev, mark, { passive: true, capture: true });
  setInterval(async () => {
    if (document.visibilityState !== 'visible') return;
    const video = document.querySelector('video');
    const media = (video && !video.paused) || (window.speechSynthesis && speechSynthesis.speaking);
    if (!media && Date.now() - lastInteract > 60000) return;
    await addToday({ seconds: TICK });
  }, TICK * 1000);
}

export async function getDay(date = today()) {
  return (await db.get('days', date)) || { date, seconds: 0, reviews: 0, newCount: 0 };
}

export async function addToday(delta) {
  const d = await getDay();
  for (const [k, v] of Object.entries(delta)) d[k] = (d[k] || 0) + v;
  await db.put('days', d);
  return d;
}

export async function goalMinutes() { return +(await getSetting('goalMinutes', 15)); }

function shift(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return today(new Date(y, m - 1, d + days));
}

// Серия: подряд идущие дни с выполненной целью. Один пропуск в неделю прощается («заморозка»).
export async function streakInfo() {
  const goal = (await goalMinutes()) * 60;
  const days = new Map((await db.all('days')).map(d => [d.date, d]));
  const done = date => (days.get(date)?.seconds || 0) >= goal;
  const t = today();
  let streak = 0;
  let cursor = done(t) ? t : shift(t, -1);
  let lastFreeze = null;
  let freezesUsed = 0;
  for (let guard = 0; guard < 3650; guard++) {
    if (done(cursor)) { streak++; cursor = shift(cursor, -1); continue; }
    // пропуск можно простить, если день до него выполнен и за 7 дней не было другой заморозки
    const prev = shift(cursor, -1);
    const canFreeze = streak > 0 && done(prev) && (!lastFreeze || daysBetween(cursor, lastFreeze) >= 7);
    if (canFreeze) { lastFreeze = cursor; freezesUsed++; cursor = prev; continue; }
    break;
  }
  return { streak, todayDone: done(t), freezesUsed };
}

function daysBetween(a, b) {
  const pa = a.split('-').map(Number), pb = b.split('-').map(Number);
  return Math.abs((new Date(pa[0], pa[1] - 1, pa[2]) - new Date(pb[0], pb[1] - 1, pb[2])) / 864e5);
}

export async function lastDays(n = 7) {
  const out = [];
  const t = today();
  for (let i = n - 1; i >= 0; i--) {
    const date = shift(t, -i);
    out.push(await getDay(date));
  }
  return out;
}
