// Озвучка встроенными голосами iOS (Web Speech API).
import { getSetting } from './db.js';

const synth = window.speechSynthesis;
let voicesCache = [];

function loadVoices() {
  voicesCache = synth ? synth.getVoices().filter(v => /^en[-_]/i.test(v.lang)) : [];
  return voicesCache;
}
if (synth) {
  loadVoices();
  synth.onvoiceschanged = loadVoices;
}

export function englishVoices() {
  const list = voicesCache.length ? voicesCache : loadVoices();
  const rank = v => (/(premium)/i.test(v.name) ? 0 : /(enhanced|improved)/i.test(v.name) ? 1 : 2) * 10 + (/en[-_]US/i.test(v.lang) ? 0 : /en[-_]GB/i.test(v.lang) ? 1 : 2);
  return [...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

async function chosenVoice() {
  const name = await getSetting('ttsVoice', '');
  const list = englishVoices();
  return list.find(v => v.voiceURI === name || v.name === name) || list[0] || null;
}

export function ttsAvailable() { return !!synth; }

// Произнести текст. Возвращает промис, который завершается по окончании.
export async function speak(text, { rate, onstart } = {}) {
  if (!synth) throw new Error('Озвучка не поддерживается');
  const voice = await chosenVoice();
  const r = rate ?? (await getSetting('ttsRate', 1));
  return new Promise(resolve => {
    const u = new SpeechSynthesisUtterance(text);
    if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = 'en-US';
    u.rate = r;
    u.onstart = () => onstart && onstart();
    u.onend = () => resolve(true);
    u.onerror = () => resolve(false);
    synth.speak(u);
  });
}

export function stopSpeaking() { if (synth) synth.cancel(); }

// Короткое слово: аудио словаря, если есть, иначе синтез
let audioEl = null;
export function playWord(word, audioUrl) {
  stopSpeaking();
  if (audioUrl) {
    if (!audioEl) audioEl = new Audio();
    audioEl.src = audioUrl;
    audioEl.play().catch(() => speak(word, { rate: 0.9 }));
    return;
  }
  speak(word, { rate: 0.9 });
}
