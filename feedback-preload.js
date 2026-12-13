const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fbApi', {
  meta: () => ipcRenderer.invoke('feedback:meta'),
  send: (p) => ipcRenderer.invoke('feedback:send', p),
  openMail: () => ipcRenderer.invoke('feedback:openmail'),
  close: () => ipcRenderer.invoke('feedback:close'),
});