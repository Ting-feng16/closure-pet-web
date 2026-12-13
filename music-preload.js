const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('music', {
  pick: () => ipcRenderer.invoke('music:pick'),
  close: () => ipcRenderer.invoke('music:close'),
  openPet: () => ipcRenderer.invoke('music:open'),
});