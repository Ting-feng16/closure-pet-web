const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('chat', {
  cfg: () => ipcRenderer.invoke('ai:cfg'),
  send: (t) => ipcRenderer.invoke('ai:send', t),
  cancel: () => ipcRenderer.invoke('ai:cancel'),
  close: () => ipcRenderer.invoke('chat:close'),
  minimize: () => ipcRenderer.invoke('chat:min'),
  openPanel: () => ipcRenderer.invoke('panel:open'),
  onUser: (cb) => ipcRenderer.on('chat:user', (_e, v) => cb(v)),
  onDelta: (cb) => ipcRenderer.on('chat:delta', (_e, v) => cb(v)),
  onDone: (cb) => ipcRenderer.on('chat:done', (_e, v) => cb(v)),
  onError: (cb) => ipcRenderer.on('chat:error', (_e, v) => cb(v)),
  onFocus: (cb) => ipcRenderer.on('chat:focus', () => cb()),
  onSpeak: (cb) => ipcRenderer.on('chat:speak', (_e, v) => cb(v)),
  ttsCfg: () => ipcRenderer.invoke('tts:cfg'),
  ttsSet: (patch) => ipcRenderer.invoke('tts:set', patch),
});