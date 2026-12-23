// Настройки: ключи сервисов, озвучка, цель дня, резервная копия.
import { getSetting, setSetting, requestPersistence } from './db.js';
import { esc } from './text.js';
import { $, icon, setHeader, toast, pickFile, confirmDialog, openSheet } from './ui.js';
import { pickGeminiModel } from './lookup.js';
import { englishVoices, speak } from './tts.js';
import { makeBackup, restoreBackup } from './backup.js';
import { loadStore } from './store.js';

export async function settingsView(root) {
  setHeader('Настройки');
  let proxyCode = '';
  fetch('worker/proxy.js').then(r => r.text()).then(t => { proxyCode = t; }).catch(() => {});
  const s = {
    geminiKey: await getSetting('geminiKey', ''),
    geminiModel: await getSetting('geminiModel', ''),
    proxyUrl: await getSetting('proxyUrl', ''),
    email: await getSetting('mymemoryEmail', ''),
    voice: await getSetting('ttsVoice', ''),
    rate: await getSetting('ttsRate', 1),
    goal: await getSetting('goalMinutes', 15),
    newPerDay: await getSetting('newPerDay', 10),
  };
  const voices = englishVoices();
  const lastBackup = +(localStorage.getItem('lastBackup') || 0);
  let persisted = false, usage = '';
  try {
    persisted = navigator.storage && await navigator.storage.persisted();
    const est = navigator.storage && await navigator.storage.estimate();
    if (est) usage = `${(est.usage / 1048576).toFixed(1)} МБ`;
  } catch (e) { /* */ }
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;

  root.innerHTML = `
    ${standalone ? '' : `<section class="card warn">
      <b>Добавь приложение на экран «Домой»</b>
      <p class="small">В Safari нажми «Поделиться» → «На экран Домой». Так оно откроется на весь экран, а данные будут храниться надёжнее.</p>
    </section>`}

    <section class="card stack">
      <h3>${icon.spark} ИИ: объяснения и субтитры</h3>
      <p class="small muted">Объяснения слов и субтитры для видео, у которых их нет. Нужен бесплатный ключ Gemini. Открой <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>, войди через Google, нажми «Create API key» и вставь ключ сюда. Ключ хранится только на этом телефоне.</p>
      <input class="input" id="s-key" type="password" placeholder="AIza…" value="${esc(s.geminiKey)}" autocomplete="off">
      <div class="row gap"><button class="btn primary" data-a="key">Сохранить и проверить</button><span class="muted small" id="s-model">${s.geminiModel ? 'модель: ' + esc(s.geminiModel) : ''}</span></div>
    </section>

    <section class="card stack">
      <h3>${icon.anime} Прокси для YouTube и книг</h3>
      <p class="small muted">Через твою бесплатную функцию на Cloudflare Workers приложение получает субтитры YouTube и каталог книг Project Gutenberg. Настраивается один раз:</p>
      <ol class="small">
        <li>Зарегистрируйся на <a href="https://dash.cloudflare.com/sign-up" target="_blank" rel="noopener">dash.cloudflare.com</a>.</li>
        <li>Открой «Workers & Pages» → «Create» → создай Worker (шаблон Hello World) → «Deploy».</li>
        <li>Нажми «Edit code», удали всё и вставь код кнопкой ниже, затем снова «Deploy».</li>
        <li>Скопируй адрес вида <code>https://…workers.dev</code> и вставь сюда.</li>
      </ol>
      <button class="btn ghost" data-a="copy-proxy">Скопировать код прокси</button>
      <input class="input" id="s-proxy" type="url" placeholder="https://english-proxy.имя.workers.dev" value="${esc(s.proxyUrl)}" autocomplete="off" autocapitalize="off">
      <button class="btn primary" data-a="proxy">Сохранить и проверить</button>
    </section>

    <section class="card stack">
      <h3>${icon.sound} Озвучка</h3>
      <p class="small muted">Лучше всего звучат улучшенные голоса. Скачай их в iOS: Настройки → Универсальный доступ → Устное содержимое → Голоса → English (например, Ava или Evan, версии «Улучшенный» / «Premium»). Потом перезапусти приложение.</p>
      <select class="input" id="s-voice">
        ${voices.length ? voices.map(v => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === s.voice || v.name === s.voice ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('') : '<option value="">Голоса загрузятся после первого запуска озвучки</option>'}
      </select>
      <div class="row gap"><span class="grow">Скорость чтения</span>
        <select class="input narrow" id="s-rate">${[0.8, 0.9, 1, 1.1, 1.25].map(r => `<option ${+s.rate === r ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
      <button class="btn ghost" data-a="test-voice">${icon.play} Проверить голос</button>
    </section>

    <section class="card stack">
      <h3>${icon.practice} Практика</h3>
      <div class="row gap"><span class="grow">Цель на день, минут</span>
        <select class="input narrow" id="s-goal">${[5, 10, 15, 20, 30, 45].map(m => `<option ${+s.goal === m ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
      <div class="row gap"><span class="grow">Новых слов в день</span>
        <select class="input narrow" id="s-new">${[5, 10, 15, 20, 30].map(m => `<option ${+s.newPerDay === m ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
    </section>

    <section class="card stack">
      <h3>${icon.file} Резервная копия</h3>
      <p class="small muted">Все слова и прогресс хранятся только на этом телефоне. Если удалить приложение с экрана «Домой», они пропадут. Сохраняй копию в «Файлы» или iCloud Drive раз в неделю.</p>
      <p class="small">${lastBackup ? 'Последняя копия: ' + new Date(lastBackup).toLocaleDateString('ru') : 'Копий ещё не было'} · данные: ${usage || '—'} · ${persisted ? 'хранилище защищено' : 'хранилище не защищено от очистки'}</p>
      <div class="row gap">
        <button class="btn primary grow" data-a="backup">Сохранить копию</button>
        <button class="btn ghost grow" data-a="restore">Восстановить</button>
      </div>
    </section>

    <section class="card stack">
      <h3>Перевод</h3>
      <p class="small muted">Переводы слов идут через бесплатный MyMemory. Если укажешь email, дневной лимит станет больше (письма не приходят).</p>
      <input class="input" id="s-email" type="email" placeholder="email (необязательно)" value="${esc(s.email)}" autocomplete="off" autocapitalize="off">
    </section>
    <p class="muted small center pad">Anime English · данные только на этом устройстве</p>`;

  const val = id => $(id, root).value.trim();

  root.addEventListener('change', async e => {
    const id = e.target.id;
    if (id === 's-voice') await setSetting('ttsVoice', e.target.value);
    if (id === 's-rate') await setSetting('ttsRate', +e.target.value);
    if (id === 's-goal') await setSetting('goalMinutes', +e.target.value);
    if (id === 's-new') await setSetting('newPerDay', +e.target.value);
    if (id === 's-email') await setSetting('mymemoryEmail', e.target.value.trim());
    if (['s-voice', 's-rate', 's-goal', 's-new', 's-email'].includes(id)) toast('Сохранено');
  });

  root.addEventListener('click', async e => {
    const a = e.target.closest('[data-a]');
    if (!a) return;
    const act = a.dataset.a;
    if (act === 'key') {
      const key = val('#s-key');
      await setSetting('geminiKey', key);
      await setSetting('geminiModel', '');
      if (!key) { $('#s-model', root).textContent = ''; toast('Ключ удалён'); return; }
      a.disabled = true; $('#s-model', root).textContent = 'проверяю…';
      try {
        const m = await pickGeminiModel(key);
        await setSetting('geminiModel', m);
        $('#s-model', root).textContent = 'работает · модель: ' + m;
        toast('Ключ работает');
      } catch (err) { $('#s-model', root).textContent = err.message; }
      a.disabled = false;
    }
    if (act === 'copy-proxy') {
      try {
        if (!proxyCode) throw new Error('код ещё загружается');
        await navigator.clipboard.writeText(proxyCode);
        toast('Код скопирован. Вставь его в редактор Cloudflare');
      } catch (err) {
        // запасной путь: показать код, чтобы скопировать вручную
        const body = openSheet(`<h3 class="sheet-title">Код прокси</h3><p class="small muted">Выдели весь текст и скопируй.</p><textarea class="input" rows="14" readonly>${esc(proxyCode)}</textarea>`, { tall: true });
        const ta = body.querySelector('textarea'); ta.focus(); ta.select();
      }
    }
    if (act === 'proxy') {
      let url = val('#s-proxy').replace(/\/+$/, '');
      if (url && !/^https?:\/\//.test(url)) url = 'https://' + url;
      await setSetting('proxyUrl', url);
      if (!url) { toast('Адрес удалён'); return; }
      a.disabled = true; a.textContent = 'Проверяю…';
      try {
        const r = await fetch(url + '/?url=' + encodeURIComponent('https://gutendex.com/books/?ids=11'));
        const d = await r.json();
        if (!d.results) throw new Error();
        toast('Прокси работает');
      } catch (err) { toast('Прокси не отвечает. Проверь адрес и что код вставлен и задеплоен'); }
      a.disabled = false; a.textContent = 'Сохранить и проверить';
    }
    if (act === 'test-voice') speak('Hi! This is how your books will sound. Ready for the next episode?');
    if (act === 'backup') {
      const r = await makeBackup();
      if (r !== 'cancelled') toast('Копия готова. Сохрани её в «Файлы»');
      await requestPersistence();
    }
    if (act === 'restore') {
      const f = await pickFile('.json,application/json');
      if (!f) return;
      if (!(await confirmDialog('Заменить текущие данные данными из копии?', { ok: 'Восстановить', danger: true }))) return;
      try {
        const res = await restoreBackup(f);
        await loadStore();
        toast(`Восстановлено: слов ${res.words}, книг ${res.books}, серий ${res.episodes}`);
        setTimeout(() => location.reload(), 1200);
      } catch (err) { toast(err.message || 'Не удалось восстановить'); }
    }
  });
}
