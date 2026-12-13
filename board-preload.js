const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('boardApi', {
  act: (id) => ipcRenderer.invoke('board:act', id),
  close: () => ipcRenderer.invoke('board:close'),
  state: () => ipcRenderer.invoke('board:state'),

  cfg: () => ipcRenderer.invoke('cfg:get'),
  setCfg: (k, v) => ipcRenderer.invoke('cfg:set', k, v),
  setScale: (s) => ipcRenderer.invoke('win:set-scale', s),
  setMood: (v) => ipcRenderer.invoke('pet:mood', v),
  getState: () => ipcRenderer.invoke('state:get'),
  chatOpen: () => ipcRenderer.invoke('chat:open'),
  ctrlToggle: () => ipcRenderer.invoke('control:toggle'),
  weatherNow: () => ipcRenderer.invoke('weather:now'),

  aiCfg: () => ipcRenderer.invoke('ai:cfg'),
  aiSave: (p) => ipcRenderer.invoke('ai:save', p),
  aiKeySet: (id, key) => ipcRenderer.invoke('ai:key:set', id, key),
  aiTest: (p) => ipcRenderer.invoke('ai:test', p),
  aiMemoryClear: () => ipcRenderer.invoke('ai:memory:clear'),
  aiUsage: () => ipcRenderer.invoke('ai:usage'),
  aiSend: (t) => ipcRenderer.invoke('ai:send', t),
  aiCancel: () => ipcRenderer.invoke('ai:cancel'),
  onChat: (name, cb) => ipcRenderer.on('chat:' + name, (_e, v) => cb(v)),

  avatarCurrent: () => ipcRenderer.invoke('avatar:current'),
  avatarPick: () => ipcRenderer.invoke('avatar:pick'),
  avatarReset: () => ipcRenderer.invoke('avatar:reset'),

  ttsCfg: () => ipcRenderer.invoke('tts:cfg'),
  ttsSet: (p) => ipcRenderer.invoke('tts:set', p),
  ttsTest: (p) => ipcRenderer.invoke('tts:test', p),
  ttsGsvState: () => ipcRenderer.invoke('tts:gsvState'),
  ttsGsvStart: () => ipcRenderer.invoke('tts:gsvStart'),

  updateState: () => ipcRenderer.invoke('update:state'),
  updateCheck: () => ipcRenderer.invoke('update:check'),
  updateChannel: (c) => ipcRenderer.invoke('update:channel', c),
  updatePage: () => ipcRenderer.invoke('update:open'),
});