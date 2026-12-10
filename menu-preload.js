const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petMenu', {
  pick: (id) => ipcRenderer.invoke('menu:pick', id),
});