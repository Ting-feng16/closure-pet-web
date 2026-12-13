const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lyricApi', {
  on: (cb) => {
    ipcRenderer.on('lyric:state', (_e, s) => cb(s));
  },
  close: () => ipcRenderer.send('lyric:close'),
});