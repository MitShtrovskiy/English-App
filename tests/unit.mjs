// Юнит-тесты без браузера: node tests/unit.mjs
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { lemma, sentences, tokenize } = await import(join(root, 'js/text.js'));
const { parseSubtitles } = await import(join(root, 'js/subs.js'));
const srs = await import(join(root, 'js/srs.js'));

// youtube.js и воркер тянут браузерные модули — берём их функции через временную копию
const tmp = mkdtempSync(join(tmpdir(), 'ae-'));
writeFileSync(join(tmp, 'yt.mjs'), readFileSync(join(root, 'js/youtube.js'), 'utf8').replace(/^import .*$/gm, ''));
const { parseYouTubeLink } = await import(join(tmp, 'yt.mjs'));
writeFileSync(join(tmp, 'w.mjs'), readFileSync(join(root, 'worker/proxy.js'), 'utf8') + '\nexport { parseJson3 };');
const { parseJson3 } = await import(join(tmp, 'w.mjs'));

let n = 0;
const t = (name, fn) => { fn(); n++; };

t('лемматизатор', () => {
  const cases = { running: 'run', stopped: 'stop', loved: 'love', hoped: 'hope', making: 'make', opened: 'open', cities: 'city',
    watches: 'watch', went: 'go', children: 'child', studied: 'study', played: 'play', realized: 'realize', translated: 'translate',
    smiled: 'smile', ended: 'end', heroes: 'hero', glasses: 'glasses', "Naruto's": 'naruto', swimming: 'swim', visited: 'visit', news: 'news' };
  for (const [w, l] of Object.entries(cases)) assert.equal(lemma(w), l, w);
});
t('предложения', () => {
  assert.deepEqual(sentences('Mr. Smith went home. "Really?" she asked.'), ['Mr. Smith went home.', '"Really?" she asked.']);
  assert.deepEqual(sentences('Chapter I. The Beginning'), ['Chapter I. The Beginning']);
});
t('токены', () => { assert.deepEqual(tokenize("can't stop").filter(x => x.w).map(x => x.t), ["can't", 'stop']); });
t('SRT', () => {
  const c = parseSubtitles('1\n00:00:01,000 --> 00:00:03,500\n<i>Hey!</i>\nWait up!\n', 'a.srt');
  assert.deepEqual(c, [{ s: 1, e: 3.5, text: 'Hey! Wait up!' }]);
});
t('ASS', () => {
  const ass = '[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.50,0:00:03.20,Default,,0,0,0,,{\\i1}I won\'t lose,\\Nnot to you!\nDialogue: 0,0:00:05.00,0:00:06.00,Signs,,0,0,0,,RAMEN';
  assert.deepEqual(parseSubtitles(ass, 'a.ass').map(c => c.text), ["I won't lose, not to you!"]);
});
t('ссылки YouTube', () => {
  assert.equal(parseYouTubeLink('https://youtu.be/dQw4w9WgXcQ?si=x').videoId, 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeLink('youtube.com/playlist?list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG').listId, 'PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG');
  assert.equal(parseYouTubeLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ').listId, null);
  assert.equal(parseYouTubeLink('https://youtu.be/dQw4w9WgXcQ?t=95').t, 95);
  assert.equal(parseYouTubeLink('https://example.com/x'), null);
});
t('json3 субтитры воркера', () => {
  const j = JSON.stringify({ events: [{ tStartMs: 0 }, { tStartMs: 500, dDurationMs: 3000, segs: [{ utf8: 'hey' }, { utf8: ' wait' }] }, { tStartMs: 2010, segs: [{ utf8: '[Music]' }] }, { tStartMs: 3000, dDurationMs: 4000, segs: [{ utf8: "I won't" }] }] });
  assert.deepEqual(parseJson3(j).map(c => c.text), ['hey wait', "I won't"]);
});
t('FSRS', () => {
  let c = srs.newCard();
  assert.ok(srs.isNew(c));
  c = srs.review(c, srs.Rating.Good);
  assert.ok(!srs.isNew(c) && c.due > Date.now());
});
console.log(`ok: ${n} тестов`);
