import { Engine } from './audio.js';
import { Grid, buildSession } from './game.js';

const host = window.host;
const $ = (id) => document.getElementById(id);

const engine = new Engine();
const grid = new Grid($('grid'), $('rows'), $('comet'));

let currentBeatId = null; // null = метроном
let library = [];

// --- игра -------------------------------------------------------------------

function newSession() {
  grid.load(buildSession(64));
}

function setPlaying(on) {
  $('play').textContent = on ? 'Стоп' : 'Старт';
}

async function play() {
  if (engine.running) {
    engine.stop();
    setPlaying(false);
    return;
  }
  newSession();
  await engine.start();
  setPlaying(true);
}

function frame() {
  requestAnimationFrame(frame);
  if (!engine.running) return;
  if (!grid.render(engine.elapsedBeats)) {
    engine.stop();
    setPlaying(false);
    $('hint').textContent = 'Сессия закончилась. Жми «Старт» для новой.';
  }
}

// --- темп -------------------------------------------------------------------

function setBpm(value, { silent = false } = {}) {
  const bpm = engine.setBpm(value);
  $('bpm').value = bpm;
  $('bpm-out').textContent = bpm;
  if (!silent && currentBeatId) {
    host?.beats.update(currentBeatId, { bpm });
    const entry = library.find((b) => b.id === currentBeatId);
    if (entry) entry.bpm = bpm;
  }
}

let taps = [];
function tap() {
  const now = performance.now();
  if (taps.length && now - taps[taps.length - 1] > 2000) taps = [];
  taps.push(now);
  if (taps.length > 6) taps.shift();
  if (taps.length < 2) return;
  const span = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
  setBpm(60000 / span);
}

// --- биты -------------------------------------------------------------------

function status(text, isError = false) {
  const el = $('status');
  el.textContent = text;
  el.classList.toggle('error', isError);
}

async function selectMetronome() {
  const wasRunning = engine.running;
  engine.stop();
  engine.useMetronome();
  currentBeatId = null;
  $('source-label').textContent = 'метроном';
  renderLibrary();
  if (wasRunning) {
    await engine.start();
    setPlaying(true);
  }
}

async function selectBeat(entry) {
  const wasRunning = engine.running;
  engine.stop();
  setPlaying(false);
  status(`Загружаю «${entry.name}»…`);
  try {
    const bytes = await host.beats.read(entry.id);
    const buffer = await engine.decode(bytes);
    engine.useTrack(buffer, entry.offsetMs || 0);
    setBpm(entry.bpm || 85, { silent: true });
    currentBeatId = entry.id;
    $('source-label').textContent = entry.name;
    status('');
    renderLibrary();
    if (wasRunning) {
      await engine.start();
      setPlaying(true);
    }
  } catch (err) {
    status(err.message, true);
  }
}

function renderLibrary() {
  const list = $('library');
  list.replaceChildren();

  const metro = document.createElement('div');
  metro.className = `item${currentBeatId === null ? ' playing' : ''}`;
  metro.innerHTML = '<div class="meta"><b>Метроном</b><span>синтез, точная синхронизация</span></div>';
  const useMetro = document.createElement('button');
  useMetro.className = 'ghost small';
  useMetro.textContent = 'Выбрать';
  useMetro.onclick = selectMetronome;
  metro.appendChild(useMetro);
  list.appendChild(metro);

  library.forEach((entry) => {
    const el = document.createElement('div');
    el.className = `item${currentBeatId === entry.id ? ' playing' : ''}`;

    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.innerHTML = `<b></b><span></span>`;
    meta.querySelector('b').textContent = entry.name;
    meta.querySelector('span').textContent = `${entry.artist} · ${entry.bpm} BPM`;
    el.appendChild(meta);

    const bpmIn = document.createElement('input');
    bpmIn.type = 'number';
    bpmIn.min = '40';
    bpmIn.max = '200';
    bpmIn.value = entry.bpm;
    bpmIn.title = 'BPM';
    bpmIn.onchange = async () => {
      entry.bpm = Number(bpmIn.value);
      await host.beats.update(entry.id, { bpm: entry.bpm });
      if (currentBeatId === entry.id) setBpm(entry.bpm, { silent: true });
      renderLibrary();
    };
    el.appendChild(bpmIn);

    const offIn = document.createElement('input');
    offIn.type = 'number';
    offIn.min = '0';
    offIn.max = '8000';
    offIn.step = '10';
    offIn.value = entry.offsetMs || 0;
    offIn.title = 'Смещение первой доли, мс';
    offIn.onchange = async () => {
      entry.offsetMs = Number(offIn.value);
      await host.beats.update(entry.id, { offsetMs: entry.offsetMs });
      if (currentBeatId === entry.id) engine.offsetMs = entry.offsetMs;
    };
    el.appendChild(offIn);

    const use = document.createElement('button');
    use.className = 'ghost small';
    use.textContent = 'Выбрать';
    use.onclick = () => selectBeat(entry);
    el.appendChild(use);

    const del = document.createElement('button');
    del.className = 'ghost small';
    del.textContent = '✕';
    del.onclick = async () => {
      library = await host.beats.remove(entry.id);
      if (currentBeatId === entry.id) await selectMetronome();
      else renderLibrary();
    };
    el.appendChild(del);

    list.appendChild(el);
  });
}

async function search() {
  const clientId = $('client-id').value.trim();
  if (!clientId) {
    status('Сначала вставь client_id.', true);
    return;
  }
  status('Ищу…');
  try {
    const found = await host.beats.search({ clientId, query: $('query').value, limit: 30 });
    status(found.length ? `Нашлось: ${found.length}` : 'Ничего не нашлось — попробуй другой тег.');
    renderResults(found);
  } catch (err) {
    status(err.message, true);
    renderResults([]);
  }
}

function renderResults(tracks) {
  const list = $('results');
  list.replaceChildren();
  tracks.forEach((track) => {
    const el = document.createElement('div');
    el.className = 'item';

    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.innerHTML = '<b></b><span></span>';
    meta.querySelector('b').textContent = track.name;
    const mins = Math.floor(track.duration / 60);
    const secs = String(track.duration % 60).padStart(2, '0');
    meta.querySelector('span').textContent =
      `${track.artist} · ${mins}:${secs}` + (track.tags.length ? ` · ${track.tags.join(', ')}` : '');
    el.appendChild(meta);

    const get = document.createElement('button');
    get.className = 'primary small';
    get.textContent = 'Скачать';
    get.onclick = async () => {
      get.disabled = true;
      get.textContent = '…';
      try {
        const entry = await host.beats.download(track);
        library = [entry, ...library.filter((b) => b.id !== entry.id)];
        renderLibrary();
        get.textContent = 'Готово';
      } catch (err) {
        status(err.message, true);
        get.disabled = false;
        get.textContent = 'Скачать';
      }
    };
    el.appendChild(get);

    list.appendChild(el);
  });
}

// --- запуск -----------------------------------------------------------------

$('play').onclick = play;
$('tap').onclick = tap;
$('bpm').oninput = (e) => setBpm(Number(e.target.value));
$('open-beats').onclick = () => ($('beats-panel').hidden = false);
$('close-beats').onclick = () => ($('beats-panel').hidden = true);
$('search').onclick = search;
$('query').onkeydown = (e) => e.key === 'Enter' && search();
$('devportal').onclick = (e) => {
  e.preventDefault();
  host?.openExternal('https://developer.jamendo.com/v3.0');
};
$('save-client').onclick = async () => {
  await host.config.set({ clientId: $('client-id').value.trim() });
  status('client_id сохранён.');
};

document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && $('beats-panel').hidden) {
    e.preventDefault();
    play();
  }
});

(async () => {
  newSession();
  requestAnimationFrame(frame);
  if (!host) {
    status('Запусти через Electron: npm start', true);
    return;
  }
  const cfg = await host.config.get();
  $('client-id').value = cfg.clientId || '';
  library = await host.beats.list();
  renderLibrary();
})();
