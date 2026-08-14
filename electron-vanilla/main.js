const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs/promises');

const JAMENDO_API = 'https://api.jamendo.com/v3.0/tracks/';

const paths = {};

function initPaths() {
  const root = app.getPath('userData');
  paths.root = root;
  paths.beats = path.join(root, 'beats');
  paths.library = path.join(root, 'library.json');
  paths.config = path.join(root, 'config.json');
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJson(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(data, null, 2), 'utf8');
}

function safeName(str) {
  return String(str)
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .trim()
    .slice(0, 60) || 'beat';
}

function createWindow() {
  const win = new BrowserWindow({
    width: 560,
    height: 960,
    minWidth: 460,
    minHeight: 700,
    backgroundColor: '#140c28',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  initPaths();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// --- config -----------------------------------------------------------------

ipcMain.handle('config:get', () => readJson(paths.config, { clientId: '' }));

ipcMain.handle('config:set', async (_e, patch) => {
  const cfg = { ...(await readJson(paths.config, {})), ...patch };
  await writeJson(paths.config, cfg);
  return cfg;
});

// --- beat search / download -------------------------------------------------

ipcMain.handle('beats:search', async (_e, { clientId, query, limit = 30 }) => {
  if (!clientId) throw new Error('Не задан client_id Jamendo');

  const params = new URLSearchParams({
    client_id: clientId,
    format: 'json',
    limit: String(limit),
    order: 'popularity_total',
    vocalinstrumental: 'instrumental',
    audioformat: 'mp32',
    audiodlformat: 'mp32',
    include: 'musicinfo licenses'
  });
  if (query && query.trim()) params.set('fuzzytags', query.trim().replace(/\s+/g, '+'));
  else params.set('tags', 'hiphop');

  const res = await fetch(`${JAMENDO_API}?${params}`);
  if (!res.ok) throw new Error(`Jamendo вернул ${res.status}`);
  const body = await res.json();
  if (body.headers?.status !== 'success') {
    throw new Error(body.headers?.error_message || 'Jamendo вернул ошибку');
  }

  return (body.results || [])
    .filter((t) => t.audiodownload_allowed !== false && t.audiodownload)
    .map((t) => ({
      id: String(t.id),
      name: t.name,
      artist: t.artist_name,
      duration: t.duration,
      url: t.audiodownload,
      license: t.license_ccurl || '',
      tags: [
        ...(t.musicinfo?.tags?.genres || []),
        ...(t.musicinfo?.tags?.instruments || [])
      ].slice(0, 6)
    }));
});

ipcMain.handle('beats:download', async (_e, track) => {
  const res = await fetch(track.url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Скачивание не удалось: ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());

  await fs.mkdir(paths.beats, { recursive: true });
  const file = path.join(paths.beats, `${track.id}_${safeName(track.name)}.mp3`);
  await fs.writeFile(file, bytes);

  const library = await readJson(paths.library, []);
  const entry = {
    id: track.id,
    name: track.name,
    artist: track.artist,
    license: track.license,
    file,
    bpm: 85,
    offsetMs: 0,
    addedAt: Date.now()
  };
  const next = [entry, ...library.filter((b) => b.id !== track.id)];
  await writeJson(paths.library, next);
  return entry;
});

ipcMain.handle('beats:list', () => readJson(paths.library, []));

ipcMain.handle('beats:update', async (_e, { id, patch }) => {
  const library = await readJson(paths.library, []);
  const next = library.map((b) => (b.id === id ? { ...b, ...patch } : b));
  await writeJson(paths.library, next);
  return next;
});

ipcMain.handle('beats:remove', async (_e, id) => {
  const library = await readJson(paths.library, []);
  const target = library.find((b) => b.id === id);
  if (target) await fs.rm(target.file, { force: true });
  const next = library.filter((b) => b.id !== id);
  await writeJson(paths.library, next);
  return next;
});

ipcMain.handle('beats:read', async (_e, id) => {
  const library = await readJson(paths.library, []);
  const target = library.find((b) => b.id === id);
  if (!target) throw new Error('Бит не найден в библиотеке');
  const bytes = await fs.readFile(target.file);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
});

ipcMain.handle('shell:open', (_e, url) => shell.openExternal(url));
