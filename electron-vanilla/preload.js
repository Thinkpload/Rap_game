const { contextBridge, ipcRenderer } = require('electron');

// Единственный мост наружу. Игровая логика в renderer остаётся чистым вебом —
// если позже понадобится Android через Capacitor, заменяется только этот файл.
contextBridge.exposeInMainWorld('host', {
  config: {
    get: () => ipcRenderer.invoke('config:get'),
    set: (patch) => ipcRenderer.invoke('config:set', patch)
  },
  beats: {
    search: (args) => ipcRenderer.invoke('beats:search', args),
    download: (track) => ipcRenderer.invoke('beats:download', track),
    list: () => ipcRenderer.invoke('beats:list'),
    update: (id, patch) => ipcRenderer.invoke('beats:update', { id, patch }),
    remove: (id) => ipcRenderer.invoke('beats:remove', id),
    read: (id) => ipcRenderer.invoke('beats:read', id)
  },
  openExternal: (url) => ipcRenderer.invoke('shell:open', url)
});
