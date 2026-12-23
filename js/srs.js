// Интервальные повторения на алгоритме FSRS (библиотека ts-fsrs).
import { fsrs, generatorParameters, createEmptyCard, Rating, State } from '../vendor/ts-fsrs.mjs';

const scheduler = fsrs(generatorParameters({ enable_fuzz: true, request_retention: 0.9, maximum_interval: 365 }));

export { Rating, State };

// Карточка хранится в базе с датами в виде чисел (мс)
function toStored(card) {
  return {
    due: +card.due, stability: card.stability, difficulty: card.difficulty,
    elapsed_days: card.elapsed_days, scheduled_days: card.scheduled_days,
    reps: card.reps, lapses: card.lapses, learning_steps: card.learning_steps ?? 0,
    state: card.state, last_review: card.last_review ? +card.last_review : null,
  };
}
function fromStored(s) {
  return { ...s, due: new Date(s.due), last_review: s.last_review ? new Date(s.last_review) : undefined };
}

export function newCard() { return toStored(createEmptyCard(new Date())); }

export function review(stored, rating, now = new Date()) {
  const res = scheduler.next(fromStored(stored), now, rating);
  return toStored(res.card);
}

// Подписи кнопок: через сколько слово вернётся при каждой оценке
export function preview(stored, now = new Date()) {
  const all = scheduler.repeat(fromStored(stored), now);
  const out = {};
  for (const r of [Rating.Again, Rating.Hard, Rating.Good, Rating.Easy]) out[r] = humanInterval(+all[r].card.due - +now);
  return out;
}

export function humanInterval(ms) {
  const min = Math.round(ms / 60000);
  if (min < 60) return `${Math.max(1, min)} мин`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} ч`;
  const d = Math.round(h / 24);
  if (d < 31) return `${d} дн`;
  const mo = Math.round(d / 30);
  if (mo < 12) return `${mo} мес`;
  return `${Math.round(d / 365)} г`;
}

export function isDue(stored, now = Date.now()) { return stored.state !== State.New && stored.due <= now; }
export function isNew(stored) { return stored.state === State.New; }
// «Выучено»: интервал повторения уже больше трёх недель
export function isLearned(stored) { return stored.state === State.Review && stored.scheduled_days >= 21; }
