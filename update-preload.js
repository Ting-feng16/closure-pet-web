const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petUpdate', {
  openPage: () => ipcRenderer.invoke('update:open'),
});