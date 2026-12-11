const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petUpdate', {
  openPage: () => ipcRenderer.invoke('update:open'),
  install: () => ipcRenderer.invoke('update:install'),
  apply: () => ipcRenderer.invoke('update:apply'),
  cancel: () => ipcRenderer.invoke('update:cancel'),
  onProgress: (fn) => {
    const h = (_e, p) => { try { fn(p); } catch (_) {} };
    ipcRenderer.on('update:progress', h);
    return () => ipcRenderer.removeListener('update:progress', h);
  },
});